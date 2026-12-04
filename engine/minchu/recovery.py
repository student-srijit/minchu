"""What to do with in-flight work when the engine restarts on a database that kept its data.

With a persistent database (Postgres) a restart no longer wipes alerts and deliveries, but the new process
has forgotten which storm it was tracking and which messages were being sent. Left alone, that would leave:
  - alerts marked `active` forever, so the volunteers' check-on list shows stale entries, and
  - deliveries stuck as `queued` / `ringing`, which nothing will ever send.

So at boot: close every active alert (if the threat is real the nowcaster raises a fresh one on its first
step, which also re-notifies people) and mark unsent deliveries `failed` with a clear reason, so the check-on
list and the dashboard count them honestly instead of showing them as pending forever.
"""

from __future__ import annotations

import logging
from datetime import datetime

from sqlalchemy import update

from .db import Alert, Beacon, Delivery, session_scope

log = logging.getLogger("minchu.recovery")


def recover_after_restart(now: datetime) -> dict[str, int]:
    with session_scope() as s:
        closed = s.execute(update(Alert).where(Alert.status == "active").values(status="cleared", cleared_at=now)).rowcount or 0
        failed = (
            s.execute(update(Delivery).where(Delivery.status.in_(["queued", "ringing"])).values(status="failed", error="engine restarted before this was sent", updated_at=now)).rowcount or 0
        )
        s.execute(update(Beacon).values(level="clear"))  # beacons are re-driven from the live state within a minute
    if closed or failed:
        log.info("restart recovery: closed %d stale alert(s), marked %d unsent message(s) failed", closed, failed)
    return {"alerts_closed": closed, "deliveries_failed": failed}
