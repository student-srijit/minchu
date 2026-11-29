import type { Metadata } from "next";
import AppShell, { PageHeader } from "@/components/AppShell";
import BeaconList from "@/components/beacon/BeaconList";

export const metadata: Metadata = { title: "Village beacons · Minchu" };

export default function BeaconsPage() {
  return (
    <AppShell>
      <PageHeader kicker="For people without phones" title="Village beacons">
        A solar siren and light at the panchayat office, school or temple warns farm labourers, children and anyone without a phone.
      </PageHeader>
      <BeaconList />
    </AppShell>
  );
}
