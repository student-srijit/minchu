/* Minchu service worker: shows Web Push alerts and lets a person answer "I'm safe" / "Need help" from the
 * notification itself. Dependency-free and secret-free: the one-tap answer uses a per-alert token that the
 * server put in the push message, valid for that single alert only. */
const SW_VERSION = "minchu-sw-1";
const ICON = "/icon-192.png";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

function parsePayload(event) {
  let text = "";
  try {
    text = event.data ? event.data.text() : "";
  } catch (e) {
    text = "";
  }
  try {
    const p = JSON.parse(text);
    if (p && typeof p === "object") return p;
  } catch (e) {
    /* not JSON: fall through to a plain-text message */
  }
  return { title: "Minchu", body: text || "Open Minchu for the latest lightning status.", level: "", kind: "" };
}

function buildNotification(p) {
  const title = (p.drill ? "DRILL · " : "") + (p.title || "Minchu");
  const urgent = p.level === "warning" || p.level === "danger";
  const canAnswer = p.kind === "alert" && !!p.respond_url && !!p.respond_token;
  const options = {
    body: p.body || "",
    tag: p.tag || "minchu",
    renotify: true,
    icon: ICON,
    badge: ICON,
    requireInteraction: urgent,
    vibrate: urgent ? [300, 120, 300, 120, 600] : [200, 100, 200],
    data: { url: p.url || "/", respond_url: p.respond_url || "", respond_token: p.respond_token || "", delivery_id: p.delivery_id || 0, drill: !!p.drill, version: SW_VERSION },
  };
  if (canAnswer) {
    options.actions = [
      { action: "safe", title: "I'm safe" },
      { action: "help", title: "Need help" },
    ];
  }
  return { title, options };
}

self.addEventListener("push", (event) => {
  const { title, options } = buildNotification(parsePayload(event));
  event.waitUntil(self.registration.showNotification(title, options));
});

async function answer(data, digit, tag) {
  const safe = digit === "1";
  try {
    const res = await fetch(data.respond_url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Minchu-Respond": data.respond_token },
      body: JSON.stringify({ digit, via: "webpush" }),
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return self.registration.showNotification(safe ? "Thanks, marked safe" : "Help request sent", {
      body: safe ? "Your village volunteer can see you are safe." : "Your village volunteer has been told you need help. If it is an emergency call 112 or 108.",
      tag,
      icon: ICON,
      badge: ICON,
      data: { url: data.url || "/" },
    });
  } catch (e) {
    return self.registration.showNotification("Could not send your answer", {
      body: "Open Minchu (the website or the app) and answer there. If you need help call 112 or 108.",
      tag,
      icon: ICON,
      badge: ICON,
      requireInteraction: true,
      data: { url: data.url || "/" },
    });
  }
}

async function openOrFocus(url) {
  const target = new URL(url || "/", self.location.origin).href;
  const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const c of all) {
    if ("focus" in c) {
      try {
        if ("navigate" in c && c.url !== target) await c.navigate(target);
      } catch (e) {
        /* cross-origin or blocked: just focus */
      }
      return c.focus();
    }
  }
  return self.clients.openWindow(target);
}

self.addEventListener("notificationclick", (event) => {
  const n = event.notification;
  const data = n.data || {};
  n.close();
  if ((event.action === "safe" || event.action === "help") && data.respond_url && data.respond_token) {
    event.waitUntil(answer(data, event.action === "safe" ? "1" : "2", n.tag));
    return;
  }
  event.waitUntil(openOrFocus(data.url));
});

// The browser rotated the subscription: get a new one with the same server key and tell any open page, which
// re-sends it to the server (the worker has no sign-in code, by design).
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const old = event.oldSubscription;
        const key = old && old.options && old.options.applicationServerKey;
        if (!key) return;
        await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
        const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
        for (const c of all) c.postMessage({ type: "minchu-resubscribed" });
      } catch (e) {
        /* nothing more to do: the page re-checks on its next visit */
      }
    })(),
  );
});
