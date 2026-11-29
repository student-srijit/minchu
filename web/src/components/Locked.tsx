"use client";

import Link from "next/link";
import { Lock } from "lucide-react";
import { Empty } from "@/components/ui";

/** Shown instead of operator-only content (registered people, check-on list, phone simulator). */
export default function Locked({ title, children, rejected = false }: { title: string; children?: React.ReactNode; rejected?: boolean }) {
  return (
    <div className="mx-auto max-w-lg">
      <Empty icon={<Lock className="size-6" />} title={title}>
        {children}
        <span className="mt-2 block">
          {rejected ? "The saved operator token was not accepted. " : "Operators: "}
          <Link href="/settings" className="font-semibold text-bolt hover:underline">
            enter the operator token in Settings
          </Link>
          .
        </span>
      </Empty>
    </div>
  );
}
