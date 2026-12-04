"use client";

import { useEffect } from "react";
import Link from "next/link";
import { MapPin, MessageCircleQuestion, Send, TriangleAlert } from "lucide-react";
import { api } from "@/lib/api";
import { saveVillage, type SavedVillage, useSavedVillage } from "@/lib/forecast";
import { useHydrated } from "@/lib/localStore";
import ForecastClock from "@/components/ForecastClock";
import VillageSearch from "@/components/VillageSearch";
import { Panel } from "@/components/ui";

export default function ClockPage() {
  const village = useSavedVillage();
  const ready = useHydrated();

  // a link like /clock?village=123 wins over the village remembered from last time
  useEffect(() => {
    let alive = true;
    const id = Number(new URLSearchParams(window.location.search).get("village"));
    if (Number.isInteger(id) && id > 0) {
      api
        .get<SavedVillage>(`/api/villages/${id}`)
        .then((v) => alive && saveVillage({ id: v.id, name: v.name, name_kn: v.name_kn, taluk: v.taluk }))
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, []);

  const pick = (v: SavedVillage) => saveVillage(v);

  return (
    <div className="mx-auto grid max-w-5xl gap-6 lg:grid-cols-[1fr_300px]">
      <div className="min-w-0 space-y-4">
        <Panel kicker="Step 1" title={village ? "Your village" : "Pick your village"}>
          {village && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-panel-2 px-3 py-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <MapPin className="size-4 shrink-0 text-bolt" aria-hidden />
                <div className="min-w-0">
                  <div className="truncate font-display text-lg font-bold">
                    {village.name} {village.name_kn && <span className="font-kn text-sm font-normal text-muted">· {village.name_kn}</span>}
                  </div>
                  {village.taluk && <div className="text-xs text-faint">{village.taluk} taluk · remembered on this phone</div>}
                </div>
              </div>
              <button
                type="button"
                onClick={() => saveVillage(null)}
                className="text-xs font-semibold text-bolt hover:underline"
              >
                Forget
              </button>
            </div>
          )}
          <VillageSearch onPick={pick} placeholder={village ? "Pick a different village" : "Search your village (English or ಕನ್ನಡ)"} />
        </Panel>

        {village ? (
          <Panel kicker="Step 2" title="The next 24 hours">
            <ForecastClock key={village.id} villageId={village.id} />
          </Panel>
        ) : (
          ready && (
            <div className="rounded-2xl border border-dashed border-line-2 p-6 text-sm text-muted">
              Type at least two letters of your village or the nearest town. The clock shows when lightning is likely, so you can plan field work around it.
            </div>
          )
        )}
      </div>

      <div className="space-y-4">
        <Panel kicker="How to read it" title="Plain rules">
          <ul className="list-disc space-y-2 pl-5 text-sm text-muted">
            <li>
              Taller, brighter bars mean more risk. Each bar also has a symbol and a word, so you do not need to read colours.
            </li>
            <li>
              <b className="text-text">⚡ on a bar</b> means the weather model forecasts a thunderstorm in that hour.
            </li>
            <li>The clock is a forecast, not a sensor. If you hear thunder, go indoors now.</li>
          </ul>
        </Panel>
        <Link href="/ask" className="flex gap-3 rounded-2xl border border-line bg-panel p-4 hover:border-bolt/60">
          <MessageCircleQuestion className="size-5 shrink-0 text-bolt" />
          <div>
            <div className="text-sm font-semibold">Have a question?</div>
            <p className="mt-0.5 text-xs leading-relaxed text-muted">Ask Minchu what to do in a storm, in Kannada, Hindi, Telugu or English.</p>
          </div>
        </Link>
        <Link href="/join" className="flex gap-3 rounded-2xl border border-line bg-panel p-4 hover:border-bolt/60">
          <Send className="size-5 shrink-0 text-[#5fb3ff]" />
          <div>
            <div className="text-sm font-semibold">Get a warning on your phone</div>
            <p className="mt-0.5 text-xs leading-relaxed text-muted">Register on Telegram or in the app to be told before lightning arrives.</p>
          </div>
        </Link>
        <div className="flex gap-2 rounded-xl border border-danger/50 bg-danger/10 p-3 text-xs text-muted">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-[#ff8a8b]" />
          <p>
            <b className="text-text">Emergency: call 112.</b> If someone is struck by lightning, call 112 or 108 and start first aid at once.
          </p>
        </div>
      </div>
    </div>
  );
}
