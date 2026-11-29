import { Suspense } from "react";
import BeaconView from "@/components/beacon/BeaconView";

// One static page for every beacon: the id comes from the address (/beacon/view?id=<beacon id>),
// so the site can be hosted as plain files while the engine decides which beacons exist.
export default function BeaconPage() {
  return (
    <Suspense fallback={<div className="grid min-h-dvh place-items-center bg-[#06090d] text-sm text-faint">Connecting to beacon…</div>}>
      <BeaconView />
    </Suspense>
  );
}
