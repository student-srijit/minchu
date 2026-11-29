import type { Metadata } from "next";
import Dashboard from "@/components/dashboard/Dashboard";

export const metadata: Metadata = { title: "Command centre · Minchu" };

export default function DashboardPage() {
  return <Dashboard />;
}
