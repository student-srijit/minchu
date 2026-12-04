"""Check the database Minchu is configured for, without starting the engine.

    cd engine && python -m scripts.db_check            # uses $DATABASE_URL (or the local SQLite file)
    cd engine && python -m scripts.db_check --init     # also create the tables if they are missing

Prints the engine, server version, whether data is persistent, and the row count of every table. The password is
never printed. Exit code 0 = connected, 1 = could not connect.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--init", action="store_true", help="create missing tables first (what the engine does on boot)")
    args = ap.parse_args()

    from sqlalchemy import inspect, text

    from minchu import db

    shown = db.engine.url.render_as_string(hide_password=True)
    print(f"database : {shown}")
    try:
        if args.init:
            db.init_db()
        else:
            db._wait_for_database(attempts=3)
        print(f"engine   : {db.dialect_name()} {db.server_version()}")
    except Exception as exc:  # noqa: BLE001
        print(f"FAILED   : {type(exc).__name__}: {exc}")
        return 1
    print(f"persists : {'yes, survives restarts' if db.is_persistent() else 'NO, this is a SQLite file (lost when a free host restarts)'}")

    tables = inspect(db.engine).get_table_names()
    if not tables:
        print("tables   : none yet (they are created on the engine's first boot, or run with --init)")
        return 0
    print("tables   :")
    with db.engine.connect() as c:
        for t in sorted(tables):
            n = c.execute(text(f'SELECT COUNT(*) FROM "{t}"')).scalar()
            print(f"  {t:<14} {n:>8,}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
