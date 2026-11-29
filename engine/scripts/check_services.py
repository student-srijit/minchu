"""Check every external service live:  python -m scripts.check_services   (from engine/)"""

from __future__ import annotations

import asyncio
import sys

sys.stdout.reconfigure(encoding="utf-8")

from minchu.health import run_all  # noqa: E402


def main() -> None:
    results = asyncio.run(run_all())
    icon = {True: "✅", False: "❌", None: "⚪"}
    width = max(len(r["label"]) for r in results)
    for r in results:
        print(f"{icon[r['ok']]} {r['label']:<{width}}  {r['ms']:>5} ms  {r['detail']}")
    free = [r for r in results if not r["needs_key"]]
    bad = [r for r in free if r["ok"] is False and r["key"] != "overpass"]
    print(f"\nFree services up: {sum(1 for r in free if r['ok'])}/{len(free)}" + ("" if not bad else f"  ·  DOWN: {', '.join(r['label'] for r in bad)}"))
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
