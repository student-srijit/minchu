import { Suspense } from "react";
import BeaconView from "@/components/beacon/BeaconView";

export default function BeaconPage() {
  return (
    <Suspense fallback={<div className="grid min-h-dvh place-items-center bg-[#06090d] text-sm text-faint">Connecting to beacon…</div>}>
      <BeaconView />
    </Suspense>
  );
}
