"use client";

import dynamic from "next/dynamic";
import type { LiveMapProps } from "./LiveMap";

const LiveMap = dynamic(() => import("./LiveMap"), {
  ssr: false,
  loading: () => <div className="grid h-full w-full place-items-center bg-[#0b1016] text-xs text-faint">Loading map…</div>,
});

export default function MapView(props: LiveMapProps) {
  return <LiveMap {...props} />;
}
