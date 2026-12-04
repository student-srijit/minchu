"""SMS behind one small interface, so the two-way conversation (minchu/sms_flow.py) does not depend on a provider.

A provider needs three things: `configured()`, `can_send_to(number)` and `send(number, text)`. Inbound messages arrive at a
webhook that checks the provider's own signature and hands (from, text, message_id) to sms_flow.handle_inbound().

Today the only provider is the Twilio free trial, and it can only reach the approved demo numbers (MINCHU_DEMO_PHONE).
No other provider is wired in: with nothing configured, `provider()` is None and nothing claims to send an SMS. A phone
used as a gateway (for example the open-source android-sms-gateway app) would be one more class here with the same
three methods plus its own webhook check; nothing else in the engine would change.
"""

from __future__ import annotations

from typing import Protocol

from ..config import settings
from . import twilio


class SmsProvider(Protocol):
    name: str

    def configured(self) -> bool: ...

    def can_send_to(self, number: str) -> bool: ...

    async def send(self, number: str, text: str) -> str: ...


class TwilioSms:
    name = "twilio"

    def configured(self) -> bool:
        return settings.twilio_enabled

    def can_send_to(self, number: str) -> bool:
        return self.configured() and twilio.is_approved(number)

    async def send(self, number: str, text: str) -> str:
        return await twilio.send_sms(number, text)


def provider() -> SmsProvider | None:
    """The SMS provider in use, or None when none is configured (so callers say so instead of pretending)."""
    p = TwilioSms()
    return p if p.configured() else None


# What the account holder is asked to reply. Short, because SMS is short and many phones are basic.
MENU = {
    "en": ("Reply:", "1 - I AM SAFE", "2 - I NEED HELP", "3 - FAMILY MEMBERS ARE SAFE", "4 - A FAMILY MEMBER NEEDS HELP"),
    "kn": ("ಉತ್ತರಿಸಿ:", "1 - ನಾನು ಸುರಕ್ಷಿತ", "2 - ನನಗೆ ಸಹಾಯ ಬೇಕು", "3 - ಕುಟುಂಬದವರು ಸುರಕ್ಷಿತ", "4 - ಕುಟುಂಬದವರಿಗೆ ಸಹಾಯ ಬೇಕು"),
    "hi": ("जवाब दें:", "1 - मैं सुरक्षित हूँ", "2 - मुझे मदद चाहिए", "3 - परिवार सुरक्षित है", "4 - परिवार के सदस्य को मदद चाहिए"),
    "te": ("సమాధానం:", "1 - నేను సురక్షితం", "2 - నాకు సహాయం కావాలి", "3 - కుటుంబం సురక్షితం", "4 - కుటుంబ సభ్యునికి సహాయం కావాలి"),
}


def alert_text(body: str, lang: str, *, village: str = "", has_dependants: bool = False) -> str:
    """The SMS for an alert: heading, the (already drill-labelled) message, and the reply menu. Options 3 and 4 are
    only offered when the account has family members registered."""
    m = MENU.get(lang, MENU["en"])
    head = "MINCHU ALERT" + (f" · {village}" if village else "")
    lines = [head, body, m[0], m[1], m[2]]
    if has_dependants:
        lines += [m[3], m[4]]
    return "\n".join(lines)
