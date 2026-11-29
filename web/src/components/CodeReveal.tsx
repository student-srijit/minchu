"use client";

import { useState } from "react";
import { Check, Copy, KeyRound } from "lucide-react";
import { Button } from "@/components/ui";

/** A sign-in code is shown exactly once: the engine keeps only a hash, so it cannot be shown again. */
export default function CodeReveal({ name, token, onDone }: { name: string; token: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(token);
      setCopied(true);
    } catch {
      /* clipboard blocked: the code is selectable below */
    }
  }
  return (
    <div role="status" className="rounded-xl border border-bolt/40 bg-bolt/5 p-3 text-sm" data-testid="code-reveal">
      <div className="flex items-center gap-1.5 font-semibold text-bolt">
        <KeyRound className="size-4" /> Sign-in code for {name}
      </div>
      <code className="mt-2 block select-all break-all rounded-lg bg-panel-3 px-2.5 py-2 font-mono text-xs text-text" data-testid="code-value">
        {token}
      </code>
      <p className="mt-2 text-xs text-muted">Give this to {name} now (the app asks for it with under &ldquo;Sign in with a code&rdquo;ldquo;I already have a sign-in codeunder &ldquo;Sign in with a code&rdquo;rdquo;). It is shown once and cannot be shown again; if it is lost, issue a new one, which replaces this one.</p>
      <div className="mt-2 flex gap-2">
        <Button size="sm" variant="ghost" onClick={copy}>
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {copied ? "Copied" : "Copy"}
        </Button>
        <Button size="sm" variant="ghost" onClick={onDone}>
          I have saved it
        </Button>
      </div>
    </div>
  );
}
