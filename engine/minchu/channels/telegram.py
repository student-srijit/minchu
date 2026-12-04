"""Telegram bot (free): villagers self-register by picking their village, then
get alerts as text + a Kannada voice note with "I'm safe / Need help" buttons.
Registered people can also type a lightning-safety question and get an answer in their language
("Ask Minchu", Groq). Uses long polling, so it works on a laptop with no public URL."""

from __future__ import annotations

import asyncio
import logging
from pathlib import Path
from typing import TYPE_CHECKING, Any

import httpx

from .. import ai
from ..config import settings
from ..ratelimit import RateLimiter

if TYPE_CHECKING:
    from ..core import Core

log = logging.getLogger("minchu.telegram")

STR = {
    "welcome": {
        "en": "⚡ *Minchu* – lightning alerts for your village.\nChoose your language:",
    },
    "ask_village": {
        "kn": "ನಿಮ್ಮ ಊರಿನ ಹೆಸರನ್ನು ಟೈಪ್ ಮಾಡಿ (ಉದಾ: Manvi):",
        "hi": "अपने गाँव का नाम लिखें (जैसे: Manvi):",
        "te": "మీ ఊరి పేరు టైప్ చేయండి (ఉదా: Manvi):",
        "en": "Type the name of your village (e.g. Manvi):",
    },
    "pick_village": {
        "kn": "ನಿಮ್ಮ ಊರನ್ನು ಆಯ್ಕೆಮಾಡಿ:",
        "hi": "अपना गाँव चुनें:",
        "te": "మీ ఊరిని ఎంచుకోండి:",
        "en": "Pick your village:",
    },
    "no_match": {
        "kn": "ಆ ಹೆಸರಿನ ಊರು ಸಿಗಲಿಲ್ಲ. ಬೇರೆ ಕಾಗುಣಿತದಲ್ಲಿ ಪ್ರಯತ್ನಿಸಿ.",
        "hi": "इस नाम का गाँव नहीं मिला। दूसरी वर्तनी आज़माएँ।",
        "te": "ఆ పేరుతో ఊరు దొరకలేదు. వేరే స్పెల్లింగ్‌తో ప్రయత్నించండి.",
        "en": "No village found with that name. Try another spelling.",
    },
    "registered": {
        "kn": "✅ ನೋಂದಣಿ ಆಯಿತು: {village}\nಮಿಂಚು ಬರುವ ಮೊದಲು ನಿಮಗೆ ಸಂದೇಶ ಮತ್ತು ಧ್ವನಿ ಸಂದೇಶ ಬರುತ್ತದೆ.\nಹತ್ತಿರದ ಸುರಕ್ಷಿತ ಸ್ಥಳ: {shelter}\n/status – ಈಗಿನ ಸ್ಥಿತಿ\nಸಿಡಿಲು ಸುರಕ್ಷತೆಯ ಬಗ್ಗೆ ಪ್ರಶ್ನೆ ಕೇಳಲು ಸಂದೇಶ ಟೈಪ್ ಮಾಡಿ.",
        "hi": "✅ पंजीकरण हो गया: {village}\nबिजली आने से पहले आपको संदेश और आवाज़ संदेश मिलेगा।\nनज़दीकी सुरक्षित जगह: {shelter}\n/status – अभी की स्थिति\nबिजली से सुरक्षा के बारे में सवाल पूछने के लिए संदेश लिखें।",
        "te": "✅ నమోదు పూర్తైంది: {village}\nపిడుగులు రాకముందే మీకు సందేశం, వాయిస్ మెసేజ్ వస్తుంది.\nదగ్గరలోని సురక్షిత స్థలం: {shelter}\n/status – ప్రస్తుత స్థితి\nపిడుగు భద్రత గురించి ప్రశ్న అడగడానికి సందేశం టైప్ చేయండి.",
        "en": "✅ Registered: {village}\nYou'll get a message and a voice note before lightning reaches you.\nNearest safe shelter: {shelter}\n/status – current status\nType a message to ask a lightning-safety question.",
    },
    "status_clear": {
        "kn": "🟢 {village}: ಈಗ ಮಿಂಚಿನ ಅಪಾಯ ಇಲ್ಲ.",
        "hi": "🟢 {village}: अभी बिजली का कोई ख़तरा नहीं।",
        "te": "🟢 {village}: ప్రస్తుతం పిడుగుల ప్రమాదం లేదు.",
        "en": "🟢 {village}: no lightning threat right now.",
    },
    "status_threat": {
        "kn": "{icon} {village}: {level_kn}. ಅಂದಾಜು {eta} ನಿಮಿಷ.",
        "hi": "{icon} {village}: {level_hi}. अनुमानित {eta} मिनट।",
        "te": "{icon} {village}: {level_te}. సుమారు {eta} నిమిషాలు.",
        "en": "{icon} {village}: {level}. About {eta} min.",
    },
    "not_registered": {"en": "You are not registered yet. Send /start."},
    "ask_hint": {
        "kn": "ನಿಮ್ಮ ಸಿಡಿಲು ಸುರಕ್ಷತೆಯ ಪ್ರಶ್ನೆಯನ್ನು ಸಂದೇಶವಾಗಿ ಕಳುಹಿಸಿ. ಉದಾ: ಮರದ ಕೆಳಗೆ ನಿಲ್ಲಬಹುದೇ?",
        "hi": "बिजली से सुरक्षा का अपना सवाल संदेश में भेजें। जैसे: क्या पेड़ के नीचे खड़े हो सकते हैं?",
        "te": "మీ పిడుగు భద్రత ప్రశ్నను సందేశంగా పంపండి. ఉదా: చెట్టు కింద నిలబడవచ్చా?",
        "en": "Send your lightning-safety question as a message. For example: can I stand under a tree?",
    },
    "ask_limit": {
        "kn": "ಈ ಗಂಟೆಯ ಪ್ರಶ್ನೆಗಳ ಮಿತಿ ಮುಗಿದಿದೆ. ಸ್ವಲ್ಪ ಸಮಯದ ನಂತರ ಪ್ರಯತ್ನಿಸಿ. ತುರ್ತು ಇದ್ದರೆ 112 ಗೆ ಕರೆ ಮಾಡಿ.",
        "hi": "इस घंटे के सवालों की सीमा पूरी हो गई है। थोड़ी देर बाद कोशिश करें। आपात स्थिति में 112 पर कॉल करें।",
        "te": "ఈ గంట ప్రశ్నల పరిమితి ముగిసింది. కొంత సేపటి తర్వాత ప్రయత్నించండి. అత్యవసరమైతే 112కి కాల్ చేయండి.",
        "en": "You have used this hour's questions. Please try again a little later. In an emergency call 112.",
    },
    "stopped": {"en": "You will no longer receive Minchu alerts. Send /start to subscribe again."},
    "safe_btn": {"kn": "✅ ನಾನು ಸುರಕ್ಷಿತ", "hi": "✅ मैं सुरक्षित हूँ", "te": "✅ నేను సురక్షితం", "en": "✅ I'm safe"},
    "help_btn": {"kn": "🆘 ಸಹಾಯ ಬೇಕು", "hi": "🆘 मदद चाहिए", "te": "🆘 సహాయం కావాలి", "en": "🆘 Need help"},
}
LEVEL_WORDS = {
    "watch": {"kn": "ಮುನ್ಸೂಚನೆ", "hi": "पूर्वानुमान", "te": "ముందస్తు సూచన", "en": "Watch", "icon": "🟠"},
    "warning": {"kn": "ಎಚ್ಚರಿಕೆ", "hi": "चेतावनी", "te": "హెచ్చరిక", "en": "Warning", "icon": "🔶"},
    "danger": {"kn": "ಅಪಾಯ", "hi": "ख़तरा", "te": "ప్రమాదం", "en": "Danger", "icon": "🔴"},
}


def t(key: str, lang: str) -> str:
    d = STR[key]
    return d.get(lang) or d.get("en") or next(iter(d.values()))


class TelegramBot:
    def __init__(self, core: "Core") -> None:
        self.core = core
        self.base = f"https://api.telegram.org/bot{settings.telegram_token}"
        self.state: dict[str, dict[str, Any]] = {}
        self.username: str | None = None
        self.running = False
        self._client: httpx.AsyncClient | None = None
        self.ask_limit = RateLimiter(15, 3600)  # questions per hour per chat (they use the free Groq quota)

    async def _call(self, method: str, **kwargs: Any) -> Any:
        assert self._client is not None
        r = await self._client.post(f"{self.base}/{method}", **kwargs)
        data = r.json()
        if not data.get("ok"):
            raise RuntimeError(f"telegram {method}: {data.get('description')}")
        return data["result"]

    async def run(self) -> None:
        self._client = httpx.AsyncClient(timeout=40)
        try:
            me = await self._call("getMe")
            self.username = me.get("username")
            await self._call(
                "setMyCommands",
                json={
                    "commands": [
                        {"command": "start", "description": "Register for lightning alerts"},
                        {"command": "status", "description": "Lightning status for my village"},
                        {"command": "ask", "description": "Ask a lightning-safety question"},
                        {"command": "stop", "description": "Stop alerts"},
                    ]
                },
            )
            log.info("telegram bot @%s polling", self.username)
        except Exception as exc:
            log.error("telegram bot failed to start: %r", exc)
            return
        self.running = True
        offset = 0
        while True:
            try:
                updates = await self._call("getUpdates", json={"offset": offset, "timeout": 25})
                for u in updates:
                    offset = u["update_id"] + 1
                    try:
                        await self.handle(u)
                    except Exception:
                        log.exception("telegram update failed")
            except asyncio.CancelledError:
                break
            except Exception as exc:
                log.warning("telegram poll error: %r", exc)
                await asyncio.sleep(5)
        await self._client.aclose()

    # ---------------- inbound ----------------
    async def handle(self, u: dict) -> None:
        if "callback_query" in u:
            await self.on_callback(u["callback_query"])
            return
        msg = u.get("message") or {}
        chat_id = str(msg.get("chat", {}).get("id", ""))
        text = (msg.get("text") or "").strip()
        if not chat_id:
            return
        st = self.state.setdefault(chat_id, {"step": None, "lang": "kn"})
        if msg.get("contact"):
            phone = msg["contact"].get("phone_number", "")
            self.core.telegram_set_phone(chat_id, phone)
            return
        if text.startswith("/start"):
            st["step"] = "lang"
            await self.send(
                chat_id,
                t("welcome", "en"),
                markup={
                    "inline_keyboard": [
                        [{"text": "ಕನ್ನಡ", "callback_data": "lang:kn"}, {"text": "हिंदी", "callback_data": "lang:hi"}],
                        [{"text": "తెలుగు", "callback_data": "lang:te"}, {"text": "English", "callback_data": "lang:en"}],
                    ]
                },
                parse_mode="Markdown",
            )
            return
        if text.startswith("/status"):
            await self.send(chat_id, self.core.telegram_status(chat_id, t, LEVEL_WORDS) or t("not_registered", "en"))
            return
        if text.startswith("/stop"):
            self.core.telegram_unsubscribe(chat_id)
            await self.send(chat_id, t("stopped", "en"))
            return
        if text.startswith("/ask"):
            question = text[4:].strip()
            if question:
                await self.answer_question(chat_id, question)
            else:
                await self.send(chat_id, t("ask_hint", (self.core.telegram_person(chat_id) or {}).get("language", st.get("lang", "kn"))))
            return
        if st.get("step") == "village" and text:
            matches = self.core.search_villages(text, limit=8)
            lang = st.get("lang", "kn")
            if not matches:
                await self.send(chat_id, t("no_match", lang))
                return
            rows = [
                [{"text": f"{v['name']} {('· ' + v['name_kn']) if v['name_kn'] else ''} — {v['taluk']}", "callback_data": f"vil:{v['id']}"}]
                for v in matches
            ]
            await self.send(chat_id, t("pick_village", lang), markup={"inline_keyboard": rows})
            return
        if text and not text.startswith("/"):
            await self.answer_question(chat_id, text)  # a typed question: Ask Minchu
            return
        await self.send(chat_id, "⚡ Minchu: /start · /status · /ask · /stop")

    async def answer_question(self, chat_id: str, question: str) -> None:
        """Ask Minchu for a registered person: their language, their village's current status as context."""
        person = self.core.telegram_person(chat_id)
        if person is None:
            await self.send(chat_id, t("not_registered", "en"))
            return
        lang = person["language"]
        if not self.ask_limit.allow(chat_id):
            await self.send(chat_id, t("ask_limit", lang))
            return
        try:
            await self._call("sendChatAction", json={"chat_id": chat_id, "action": "typing"})
        except Exception:
            pass
        text, _ = await ai.ask(question[:500], lang, self.core.village_context(person["village_id"]))
        await self.send(chat_id, text)

    async def on_callback(self, cq: dict) -> None:
        data = cq.get("data", "")
        chat_id = str(cq.get("message", {}).get("chat", {}).get("id", ""))
        user = cq.get("from", {})
        st = self.state.setdefault(chat_id, {"step": None, "lang": "kn"})
        answer_text = ""
        if data.startswith("lang:"):
            st["lang"] = data.split(":", 1)[1]
            st["step"] = "village"
            await self.send(chat_id, t("ask_village", st["lang"]))
        elif data.startswith("vil:"):
            vid = int(data.split(":", 1)[1])
            name = " ".join(x for x in (user.get("first_name"), user.get("last_name")) if x) or "Telegram user"
            info = self.core.telegram_register(chat_id, name, vid, st.get("lang", "kn"))
            st["step"] = None
            if info:
                await self.send(chat_id, t("registered", st.get("lang", "kn")).format(**info))
        elif data.startswith("safe:") or data.startswith("help:"):
            kind, did = data.split(":", 1)
            reply = await self.core.respond(int(did), "1" if kind == "safe" else "2", via="telegram")
            answer_text = "✅" if kind == "safe" else "🆘"
            try:
                await self._call(
                    "editMessageReplyMarkup",
                    json={"chat_id": chat_id, "message_id": cq["message"]["message_id"], "reply_markup": {"inline_keyboard": []}},
                )
            except Exception:
                pass
            if reply:
                await self.send(chat_id, reply)
        try:
            await self._call("answerCallbackQuery", json={"callback_query_id": cq["id"], "text": answer_text})
        except Exception:
            pass

    # ---------------- outbound ----------------
    async def send(self, chat_id: str, text: str, markup: dict | None = None, parse_mode: str | None = None) -> dict:
        payload: dict[str, Any] = {"chat_id": chat_id, "text": text}
        if markup:
            payload["reply_markup"] = markup
        if parse_mode:
            payload["parse_mode"] = parse_mode
        return await self._call("sendMessage", json=payload)

    async def send_alert(self, chat_id: str, text: str, lang: str, delivery_id: int, audio_file: Path | None, with_buttons: bool) -> str:
        markup = None
        if with_buttons:
            markup = {
                "inline_keyboard": [
                    [
                        {"text": t("safe_btn", lang), "callback_data": f"safe:{delivery_id}"},
                        {"text": t("help_btn", lang), "callback_data": f"help:{delivery_id}"},
                    ]
                ]
            }
        msg = await self.send(chat_id, text, markup=markup)
        if audio_file and audio_file.exists():
            data = audio_file.read_bytes()
            try:
                if audio_file.suffix == ".mp3":
                    await self._call("sendVoice", data={"chat_id": chat_id}, files={"voice": (audio_file.name, data, "audio/mpeg")})
                else:
                    await self._call("sendDocument", data={"chat_id": chat_id}, files={"document": (audio_file.name, data, "audio/wav")})
            except Exception as exc:
                log.warning("telegram voice note failed: %r", exc)
        return str(msg.get("message_id", ""))
