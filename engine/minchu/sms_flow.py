"""The two-way SMS conversation, independent of the SMS provider (see channels/sms.py).

An account holder with a basic phone gets an alert SMS with a reply menu:
  1 I am safe          -> the holder is recorded safe. Dependants are NOT touched.
  2 I need help        -> the holder is recorded as needing help; the Boss and the village volunteers are told.
  3 Family are safe    -> a menu of the registered dependants; reply their numbers (or ALL) to confirm each one.
  4 A family member needs help -> a menu; reply one number; only that dependant becomes NEED_HELP; volunteers are told.
Menu numbers are fixed when the menu is sent (stored in sms_sessions), so "2" can never silently mean a different person
if the household changes meanwhile. Replies bind to the incident the menu was sent for. A retried webhook (same provider
message id) is answered again but never processed twice. Only the sender's own household is reachable.
"""

from __future__ import annotations

import json
import logging
import re
from datetime import timedelta
from typing import Any

from sqlalchemy import select

from . import helpdesk, household
from .config import normalize_phone
from .db import Dependant, Person, SmsInbox, SmsSession, session_scope

log = logging.getLogger("minchu.sms")
SESSION_TTL = timedelta(minutes=10)

# Short, plain replies. English plus Kannada for the people this pilot is for; anything else gets English.
R = {
    "unknown_number": {"en": "This number is not registered with Minchu."},
    "many_accounts": {"en": "This number is linked to more than one Minchu account. Please use the Minchu app or Telegram to reply."},
    "no_incident": {
        "en": "There is no recent lightning alert for your village. In an emergency call 112.",
        "kn": "ನಿಮ್ಮ ಊರಿಗೆ ಈಗ ಮಿಂಚಿನ ಎಚ್ಚರಿಕೆ ಇಲ್ಲ. ತುರ್ತು ಸ್ಥಿತಿಯಲ್ಲಿ 112 ಗೆ ಕರೆ ಮಾಡಿ.",
    },
    "you_safe": {"en": "Recorded: YOU are safe. Your family members are not marked: reply 3 to confirm them.", "kn": "ನೀವು ಸುರಕ್ಷಿತ ಎಂದು ದಾಖಲಿಸಲಾಗಿದೆ. ಕುಟುಂಬದವರನ್ನು ದೃಢೀಕರಿಸಲು 3 ಕಳುಹಿಸಿ."},
    "you_safe_alone": {"en": "Recorded: you are safe. Stay indoors until the all-clear.", "kn": "ನೀವು ಸುರಕ್ಷಿತ ಎಂದು ದಾಖಲಿಸಲಾಗಿದೆ. ಎಲ್ಲ ಸರಿ ಸಂದೇಶ ಬರುವವರೆಗೆ ಒಳಗೇ ಇರಿ."},
    "you_help": {"en": "Help request recorded. Your village volunteer and the control room have been told. If life is in danger call 112.", "kn": "ಸಹಾಯದ ವಿನಂತಿ ದಾಖಲಾಗಿದೆ. ನಿಮ್ಮ ಊರಿನ ಸ್ವಯಂಸೇವಕರಿಗೆ ತಿಳಿಸಲಾಗಿದೆ. ಜೀವಕ್ಕೆ ಅಪಾಯವಿದ್ದರೆ 112 ಗೆ ಕರೆ ಮಾಡಿ."},
    "no_family": {"en": "No family members are registered on your account. Reply 1 if you are safe or 2 if you need help."},
    "family_menu": {"en": "Who is SAFE? Reply their numbers (like 1 3), or ALL for everyone, or 0 to cancel.", "kn": "ಯಾರು ಸುರಕ್ಷಿತ? ಸಂಖ್ಯೆಗಳನ್ನು ಕಳುಹಿಸಿ (ಉದಾ: 1 3), ಎಲ್ಲರಿಗೂ ALL, ರದ್ದುಮಾಡಲು 0."},
    "help_menu": {"en": "Which family member needs help? Reply the number.", "kn": "ಯಾರಿಗೆ ಸಹಾಯ ಬೇಕು? ಸಂಖ್ಯೆಯನ್ನು ಕಳುಹಿಸಿ."},
    "family_done": {"en": "Recorded safe (reported by you): {done}.", "kn": "ಸುರಕ್ಷಿತ ಎಂದು ದಾಖಲಿಸಲಾಗಿದೆ (ನಿಮ್ಮ ವರದಿ): {done}."},
    "family_left": {"en": " Not yet confirmed: {left}. Reply 3 again when you know."},
    "dep_help": {"en": "Help request recorded for {name}. Your village volunteer and the control room have been told. If life is in danger call 112.", "kn": "{name} ಅವರಿಗೆ ಸಹಾಯ ವಿನಂತಿ ದಾಖಲಾಗಿದೆ. ಸ್ವಯಂಸೇವಕರಿಗೆ ತಿಳಿಸಲಾಗಿದೆ. ಜೀವಕ್ಕೆ ಅಪಾಯವಿದ್ದರೆ 112 ಗೆ ಕರೆ ಮಾಡಿ."},
    "bad_choice": {"en": "That is not one of the numbers in the list. Reply with a number from the list, or 0 to cancel."},
    "cancelled": {"en": "Cancelled. Nothing was recorded."},
    "unclear": {"en": "Sorry, I did not understand. Reply 1 (I am safe), 2 (I need help), 3 (family safe) or 4 (a family member needs help)."},
}


def _t(key: str, lang: str, **kw: Any) -> str:
    d = R[key]
    return d.get(lang, d["en"]).format(**kw)


def _menu(items: list[tuple[int, str]]) -> str:
    return "\n".join(f"{n} - {name}" for n, name in items)


def _norm_text(body: str) -> str:
    return (body or "").strip().casefold().strip(" .!?\n\r\t")


def _open_session(s, phone: str, state: str, alert_id: int, owner_id: int, mapping: dict[int, int]) -> None:  # noqa: ANN001
    for old in s.scalars(select(SmsSession).where(SmsSession.phone == phone, SmsSession.closed.is_(False))):
        old.closed = True
    s.add(SmsSession(phone=phone, state=state, alert_id=alert_id, owner_person_id=owner_id, mapping=json.dumps({str(k): v for k, v in mapping.items()}), created_at=household.now_utc(), expires_at=household.now_utc() + SESSION_TTL))


async def handle_inbound(core: Any, from_number: str, body: str, message_id: str | None = None) -> str:
    """Process one inbound SMS and return the text to send back (never raises; a provider webhook must always get an answer)."""
    phone = normalize_phone((from_number or "").replace("whatsapp:", ""))
    if message_id:
        with session_scope() as s:
            seen = s.scalar(select(SmsInbox).where(SmsInbox.message_id == message_id[:64]))
            if seen is not None:
                return seen.reply  # a retried webhook: same answer, nothing processed again
    try:
        reply = await _process(core, phone, body, message_id)
    except household.HouseholdError as exc:
        reply = exc.detail
    except Exception:  # noqa: BLE001
        log.exception("SMS handling failed")
        reply = "Sorry, something went wrong. In an emergency call 112."
    if message_id:
        with session_scope() as s:
            if s.scalar(select(SmsInbox).where(SmsInbox.message_id == message_id[:64])) is None:
                s.add(SmsInbox(message_id=message_id[:64], phone=phone, reply=reply, created_at=household.now_utc()))
    return reply


async def _process(core: Any, phone: str, body: str, message_id: str | None) -> str:
    with session_scope() as s:
        people = list(s.scalars(select(Person).where(Person.phone == phone, Person.is_synthetic.is_(False))))
        if not people:
            return _t("unknown_number", "en")
        if len(people) > 1:
            return _t("many_accounts", "en")
        owner = people[0]
        pid, vid, lang = owner.id, owner.village_id, owner.language
        sess = s.scalar(select(SmsSession).where(SmsSession.phone == phone, SmsSession.closed.is_(False), SmsSession.expires_at > household.now_utc()).order_by(SmsSession.id.desc()))
        sess_d = None if sess is None else {"id": sess.id, "state": sess.state, "alert_id": sess.alert_id, "mapping": {int(k): v for k, v in json.loads(sess.mapping).items()}}
    t = _norm_text(body)

    if sess_d is not None:
        return await _in_session(core, phone, pid, lang, sess_d, t, message_id)

    with session_scope() as s:
        a = household.incident_for_village(s, vid)
        aid = a.id if a else None
    if aid is None:
        return _t("no_incident", lang)

    if t in {"1", "safe", "ಸುರಕ್ಷಿತ"}:
        await _holder(core, pid, vid, aid, "safe")
        with session_scope() as s:
            has = bool(household.active_dependants(s, pid))
        return _t("you_safe" if has else "you_safe_alone", lang)
    if t in {"2", "help", "ಸಹಾಯ"}:
        await _holder(core, pid, vid, aid, "help")
        return _t("you_help", lang)
    if t in {"3", "4"}:
        with session_scope() as s:
            deps = household.active_dependants(s, pid)
            if not deps:
                return _t("no_family", lang)
            mapping = {i + 1: d.id for i, d in enumerate(deps)}
            names = [(i + 1, d.name) for i, d in enumerate(deps)]
            _open_session(s, phone, "family_safe" if t == "3" else "help_pick", aid, pid, mapping)
        return _t("family_menu" if t == "3" else "help_menu", lang) + "\n" + _menu(names)
    return _t("unclear", lang)


async def _holder(core: Any, pid: int, vid: int, alert_id: int, word: str) -> None:
    """The holder's own answer, through the existing alert machinery so every channel behaves the same."""
    ok = await core.mark_person(alert_id, pid, word, by="sms")
    if ok:
        return
    # no delivery exists (they registered after the alert went out): still record it, and still raise the alarm for help
    with session_scope() as s:
        a = s.get(household.Alert, alert_id)
        household.record(s, alert=a, subject_type="person", subject_id=pid, status=word, source="sms", verification="self_reported", reported_by=pid, owner_id=pid, actor_type="sms")
        name = s.get(Person, pid).name
    if word == "help":
        with session_scope() as s:
            helpdesk.open_request(s, village_id=vid, person_id=pid, alert_id=alert_id)
        await household.announce_help(core, village_id=vid, who=name, holder=name, dependant=False, alert_id=alert_id)


async def _in_session(core: Any, phone: str, pid: int, lang: str, sess: dict[str, Any], t: str, message_id: str | None) -> str:
    def close() -> None:
        with session_scope() as s:
            row = s.get(SmsSession, sess["id"])
            if row is not None:
                row.closed = True

    if t in {"0", "cancel", "no", "stop"}:
        close()
        return _t("cancelled", lang)
    mapping: dict[int, int] = sess["mapping"]
    with session_scope() as s:
        names = {d.id: d.name for d in s.scalars(select(Dependant).where(Dependant.owner_person_id == pid))}
        vid = s.get(Person, pid).village_id
        owner_name = s.get(Person, pid).name
    if sess["state"] == "family_safe":
        if t in {"all", "everyone", "ಎಲ್ಲರೂ"}:
            picks = sorted(mapping)
        else:
            picks = [int(n) for n in re.findall(r"\d+", t)]
            if not picks or any(n not in mapping for n in picks):
                return _t("bad_choice", lang) + "\n" + _menu([(n, names.get(mapping[n], "?")) for n in sorted(mapping)])
        picks = sorted(set(picks))
        household.report_for_dependants(pid, [(mapping[n], "safe") for n in picks], source="sms", alert_id=sess["alert_id"], external_id=message_id)
        close()
        done = ", ".join(names.get(mapping[n], "?") for n in picks)
        left = [names.get(mapping[n], "?") for n in sorted(mapping) if n not in picks]
        return _t("family_done", lang, done=done) + (_t("family_left", lang, left=", ".join(left)) if left else "")
    # help_pick: exactly one number
    nums = re.findall(r"\d+", t)
    if len(nums) != 1 or int(nums[0]) not in mapping:
        return _t("bad_choice", lang) + "\n" + _menu([(n, names.get(mapping[n], "?")) for n in sorted(mapping)])
    dep_id = mapping[int(nums[0])]
    household.report_for_dependants(pid, [(dep_id, "help")], source="sms", alert_id=sess["alert_id"], external_id=message_id)
    with session_scope() as s:
        helpdesk.open_request(s, village_id=vid, person_id=pid, dependant_id=dep_id, alert_id=sess["alert_id"])
    close()
    await household.announce_help(core, village_id=vid, who=names.get(dep_id, "?"), holder=owner_name, dependant=True, alert_id=sess["alert_id"])
    return _t("dep_help", lang, name=names.get(dep_id, "?"))
