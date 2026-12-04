"""Alert wording in Kannada, Hindi, Telugu and English.

These hand-written templates ARE the alert: every warning, danger and all-clear sent to a
person is exactly this text (plus the DRILL/TEST label when it applies). AI is never in the
alert path, so a missing key or an outage can never change or delay a warning.
"""

from __future__ import annotations

from dataclasses import dataclass

DIRECTIONS = {
    "kn": ["ಉತ್ತರ", "ಈಶಾನ್ಯ", "ಪೂರ್ವ", "ಆಗ್ನೇಯ", "ದಕ್ಷಿಣ", "ನೈಋತ್ಯ", "ಪಶ್ಚಿಮ", "ವಾಯವ್ಯ"],
    "hi": ["उत्तर", "उत्तर-पूर्व", "पूर्व", "दक्षिण-पूर्व", "दक्षिण", "दक्षिण-पश्चिम", "पश्चिम", "उत्तर-पश्चिम"],
    "te": ["ఉత్తరం", "ఈశాన్యం", "తూర్పు", "ఆగ్నేయం", "దక్షిణం", "నైరుతి", "పడమర", "వాయువ్యం"],
    "en": ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"],
}

SHELTER_KIND = {
    "school": {"kn": "ಶಾಲೆ", "hi": "विद्यालय", "te": "పాఠశాల", "en": "school"},
    "college": {"kn": "ಕಾಲೇಜು", "hi": "कॉलेज", "te": "కళాశాల", "en": "college"},
    "hospital": {"kn": "ಆಸ್ಪತ್ರೆ", "hi": "अस्पताल", "te": "ఆసుపత్రి", "en": "hospital"},
    "clinic": {"kn": "ಆರೋಗ್ಯ ಕೇಂದ್ರ", "hi": "स्वास्थ्य केंद्र", "te": "ఆరోగ్య కేంద్రం", "en": "health centre"},
    "doctors": {"kn": "ಆರೋಗ್ಯ ಕೇಂದ್ರ", "hi": "स्वास्थ्य केंद्र", "te": "ఆరోగ్య కేంద్రం", "en": "health centre"},
    "townhall": {"kn": "ಪಂಚಾಯತ್ ಕಚೇರಿ", "hi": "पंचायत कार्यालय", "te": "పంచాయతీ కార్యాలయం", "en": "panchayat office"},
    "community_centre": {"kn": "ಸಮುದಾಯ ಭವನ", "hi": "सामुदायिक भवन", "te": "కమ్యూనిటీ హాల్", "en": "community hall"},
    "police": {"kn": "ಪೊಲೀಸ್ ಠಾಣೆ", "hi": "पुलिस थाना", "te": "పోలీస్ స్టేషన్", "en": "police station"},
    "post_office": {"kn": "ಅಂಚೆ ಕಚೇರಿ", "hi": "डाकघर", "te": "పోస్టాఫీసు", "en": "post office"},
    "bank": {"kn": "ಬ್ಯಾಂಕ್", "hi": "बैंक", "te": "బ్యాంకు", "en": "bank"},
}

FALLBACK_SHELTER = {
    "kn": "ಹತ್ತಿರದ ಪಕ್ಕಾ ಮನೆ ಅಥವಾ ಪಂಚಾಯತ್ ಕಚೇರಿ",
    "hi": "नज़दीकी पक्का मकान या पंचायत कार्यालय",
    "te": "దగ్గరలోని పక్కా ఇల్లు లేదా పంచాయతీ కార్యాలయం",
    "en": "the nearest pucca house or panchayat office",
}

UNITS = {
    "kn": ("ಮೀಟರ್", "ಕಿ.ಮೀ", "ದಿಕ್ಕಿನಲ್ಲಿ"),
    "hi": ("मीटर", "कि.मी.", "दिशा में"),
    "te": ("మీటర్లు", "కి.మీ", "వైపు"),
    "en": ("m", "km", ""),
}

LANG_NAMES = {"kn": "ಕನ್ನಡ", "hi": "हिंदी", "te": "తెలుగు", "en": "English"}

TEMPLATES: dict[str, dict[str, str]] = {
    "warning": {
        "kn": (
            "ಮಿಂಚು ಎಚ್ಚರಿಕೆ! ಸುಮಾರು {eta} ನಿಮಿಷದಲ್ಲಿ ನಿಮ್ಮ ಊರಿಗೆ ಗುಡುಗು-ಮಿಂಚು ಬರಲಿದೆ. "
            "ಹೊಲದಿಂದ ತಕ್ಷಣ ಹೊರಡಿ. ಹತ್ತಿರದ ಪಕ್ಕಾ ಕಟ್ಟಡಕ್ಕೆ ಹೋಗಿ: {shelter}. "
            "ಮರದ ಕೆಳಗೆ ನಿಲ್ಲಬೇಡಿ. ನೀವು ಸುರಕ್ಷಿತವಾಗಿದ್ದರೆ 1 ಒತ್ತಿ. ಸಹಾಯ ಬೇಕಿದ್ದರೆ 2 ಒತ್ತಿ."
        ),
        "hi": (
            "बिजली की चेतावनी! लगभग {eta} मिनट में आपके गाँव में आंधी और बिजली पहुँचेगी। "
            "खेत से तुरंत निकलें। नज़दीकी पक्की इमारत में जाएँ: {shelter}। "
            "पेड़ के नीचे खड़े न हों। सुरक्षित हैं तो 1 दबाएँ। मदद चाहिए तो 2 दबाएँ।"
        ),
        "te": (
            "పిడుగు హెచ్చరిక! సుమారు {eta} నిమిషాల్లో మీ ఊరికి ఉరుములు, పిడుగులు రానున్నాయి. "
            "పొలం నుండి వెంటనే బయలుదేరండి. దగ్గరలోని పక్కా భవనానికి వెళ్లండి: {shelter}. "
            "చెట్ల కింద నిలబడకండి. మీరు సురక్షితంగా ఉంటే 1 నొక్కండి. సహాయం కావాలంటే 2 నొక్కండి."
        ),
        "en": (
            "Lightning warning! Thunderstorm and lightning will reach your village in about {eta} minutes. "
            "Leave the field now. Go to the nearest pucca building: {shelter}. "
            "Do not stand under trees. Press 1 if you are safe. Press 2 if you need help."
        ),
    },
    "danger": {
        "kn": (
            "ಅಪಾಯ! ನಿಮ್ಮ ಊರಿನ ಹತ್ತಿರ ಈಗಲೇ ಸಿಡಿಲು ಬೀಳುತ್ತಿದೆ. ತಕ್ಷಣ ಪಕ್ಕಾ ಕಟ್ಟಡದ ಒಳಗೆ ಹೋಗಿ: {shelter}. "
            "ಮರ, ವಿದ್ಯುತ್ ಕಂಬ ಮತ್ತು ನೀರಿನಿಂದ ದೂರವಿರಿ. ಕಟ್ಟಡ ಸಿಗದಿದ್ದರೆ ಕಾಲು ಜೋಡಿಸಿ ಕುಕ್ಕರಗಾಲಿನಲ್ಲಿ ಕುಳಿತುಕೊಳ್ಳಿ. "
            "ಸುರಕ್ಷಿತವಾಗಿದ್ದರೆ 1, ಸಹಾಯ ಬೇಕಿದ್ದರೆ 2 ಒತ್ತಿ."
        ),
        "hi": (
            "ख़तरा! आपके गाँव के पास अभी बिजली गिर रही है। तुरंत पक्की इमारत के अंदर जाएँ: {shelter}। "
            "पेड़, बिजली के खंभे और पानी से दूर रहें। इमारत न मिले तो पैर जोड़कर उकड़ूँ बैठ जाएँ। "
            "सुरक्षित हैं तो 1, मदद चाहिए तो 2 दबाएँ।"
        ),
        "te": (
            "ప్రమాదం! మీ ఊరి దగ్గర ఇప్పుడే పిడుగులు పడుతున్నాయి. వెంటనే పక్కా భవనంలోకి వెళ్లండి: {shelter}. "
            "చెట్లు, విద్యుత్ స్తంభాలు, నీటికి దూరంగా ఉండండి. భవనం దొరకకపోతే కాళ్లు దగ్గరగా పెట్టి కూర్చోండి. "
            "సురక్షితంగా ఉంటే 1, సహాయం కావాలంటే 2 నొక్కండి."
        ),
        "en": (
            "Danger! Lightning is striking near your village right now. Get inside a pucca building immediately: {shelter}. "
            "Stay away from trees, electric poles and water. If there is no building, crouch low with your feet together. "
            "Press 1 if you are safe, 2 if you need help."
        ),
    },
    "watch": {
        "kn": (
            "ಮಿಂಚು ಮುನ್ಸೂಚನೆ (ಸ್ವಯಂಸೇವಕರಿಗೆ): {village} ಕಡೆ ಸುಮಾರು {eta} ನಿಮಿಷದಲ್ಲಿ ಗುಡುಗು ಸಹಿತ ಮಳೆ ಬರುವ ಸಾಧ್ಯತೆ ಇದೆ. "
            "ಹೊಲದಲ್ಲಿರುವವರಿಗೆ ತಿಳಿಸಲು ಸಿದ್ಧರಾಗಿ."
        ),
        "hi": "बिजली पूर्वानुमान (स्वयंसेवकों के लिए): {village} में लगभग {eta} मिनट में आंधी आ सकती है। खेतों में मौजूद लोगों को सूचित करने के लिए तैयार रहें।",
        "te": "పిడుగు ముందస్తు సూచన (వాలంటీర్లకు): {village} వైపు సుమారు {eta} నిమిషాల్లో ఉరుములతో వర్షం రావచ్చు. పొలాల్లో ఉన్నవారికి తెలియజేయడానికి సిద్ధంగా ఉండండి.",
        "en": "Lightning watch (volunteers): a thunderstorm may reach {village} in about {eta} minutes. Get ready to warn people in the fields.",
    },
    "all_clear": {
        "kn": (
            "ಮಿಂಚಿನ ಅಪಾಯ ಕಳೆದಿದೆ. ಕಳೆದ 30 ನಿಮಿಷದಲ್ಲಿ ನಿಮ್ಮ ಊರಿನ ಹತ್ತಿರ ಸಿಡಿಲು ಬಿದ್ದಿಲ್ಲ. "
            "ಈಗ ಹೊರಗೆ ಹೋಗಬಹುದು. ಸುರಕ್ಷಿತವಾಗಿರಿ."
        ),
        "hi": "बिजली का ख़तरा टल गया है। पिछले 30 मिनट में आपके गाँव के पास बिजली नहीं गिरी। अब आप बाहर जा सकते हैं। सुरक्षित रहें।",
        "te": "పిడుగుల ప్రమాదం తొలగిపోయింది. గత 30 నిమిషాల్లో మీ ఊరి దగ్గర పిడుగు పడలేదు. ఇప్పుడు బయటకు వెళ్లవచ్చు. జాగ్రత్తగా ఉండండి.",
        "en": "The lightning danger has passed. No lightning has struck near your village in the last 30 minutes. It is now safe to go outside. Stay safe.",
    },
    "confirm_safe": {
        "kn": "ಧನ್ಯವಾದಗಳು. ನೀವು ಸುರಕ್ಷಿತ ಎಂದು ದಾಖಲಿಸಲಾಗಿದೆ. ಅಪಾಯ ಕಳೆದಾಗ ಮತ್ತೆ ತಿಳಿಸುತ್ತೇವೆ.",
        "hi": "धन्यवाद। आपको सुरक्षित दर्ज कर लिया गया है। ख़तरा टलने पर हम फिर बताएँगे।",
        "te": "ధన్యవాదాలు. మీరు సురక్షితంగా ఉన్నట్లు నమోదు చేశాం. ప్రమాదం తొలగిపోగానే మళ్లీ తెలియజేస్తాం.",
        "en": "Thank you. You are marked safe. We will tell you when the danger has passed.",
    },
    "confirm_help": {
        "kn": "ನಿಮ್ಮ ಸಹಾಯ ವಿನಂತಿ ತಲುಪಿದೆ. ಗ್ರಾಮದ ಸ್ವಯಂಸೇವಕರು ಶೀಘ್ರದಲ್ಲೇ ನಿಮ್ಮನ್ನು ಸಂಪರ್ಕಿಸುತ್ತಾರೆ. ಸಾಧ್ಯವಾದರೆ ಪಕ್ಕಾ ಕಟ್ಟಡದಲ್ಲೇ ಇರಿ.",
        "hi": "आपका मदद अनुरोध पहुँच गया है। गाँव के स्वयंसेवक जल्द ही आपसे संपर्क करेंगे। हो सके तो पक्की इमारत में ही रहें।",
        "te": "మీ సహాయ అభ్యర్థన అందింది. గ్రామ వాలంటీర్ త్వరలో మిమ్మల్ని సంప్రదిస్తారు. వీలైతే పక్కా భవనంలోనే ఉండండి.",
        "en": "Your request for help has been received. The village volunteer will contact you shortly. Stay inside a pucca building if you can.",
    },
    # spoken when a keypad press is not understood (the optional Twilio demo call)
    "repeat_prompt": {
        "kn": "ಸುರಕ್ಷಿತವಾಗಿದ್ದರೆ 1, ಸಹಾಯ ಬೇಕಿದ್ದರೆ 2, ಮತ್ತೆ ಕೇಳಲು 9 ಒತ್ತಿ.",
        "hi": "सुरक्षित हैं तो 1, मदद के लिए 2, फिर से सुनने के लिए 9 दबाएँ।",
        "te": "సురక్షితంగా ఉంటే 1, సహాయానికి 2, మళ్లీ వినడానికి 9 నొక్కండి.",
        "en": "Press 1 if you are safe, 2 for help, or 9 to hear this again.",
    },
}

SMS_HEADER = {
    "warning": {"kn": "⚡ ಮಿಂಚು ಎಚ್ಚರಿಕೆ", "hi": "⚡ बिजली चेतावनी", "te": "⚡ పిడుగు హెచ్చరిక", "en": "⚡ LIGHTNING WARNING"},
    "danger": {"kn": "🔴 ಸಿಡಿಲು ಅಪಾಯ", "hi": "🔴 बिजली ख़तरा", "te": "🔴 పిడుగు ప్రమాదం", "en": "🔴 LIGHTNING DANGER"},
    "watch": {"kn": "🟠 ಮಿಂಚು ಮುನ್ಸೂಚನೆ", "hi": "🟠 बिजली पूर्वानुमान", "te": "🟠 పిడుగు సూచన", "en": "🟠 LIGHTNING WATCH"},
    "all_clear": {"kn": "🟢 ಅಪಾಯ ಕಳೆದಿದೆ", "hi": "🟢 ख़तरा टला", "te": "🟢 ప్రమాదం తొలగింది", "en": "🟢 ALL CLEAR"},
}

# A drill (simulated storm) must never look like a real warning to a real person.
DRILL_PREFIX = {
    "kn": "ಅಭ್ಯಾಸ (ಡ್ರಿಲ್): ಇದು ನಿಜವಾದ ಮಿಂಚು ಅಲ್ಲ. ",
    "hi": "अभ्यास (ड्रिल): यह असली बिजली नहीं है। ",
    "te": "డ్రిల్ (సాధన): ఇది నిజమైన పిడుగు కాదు. ",
    "en": "DRILL: this is a practice alert, not real lightning. ",
}


def drill_text(text: str, lang: str) -> str:
    """Prefix an alert with the drill label in the recipient's language."""
    return DRILL_PREFIX.get(lang, DRILL_PREFIX["en"]) + text


TEST_PREFIX = {
    "kn": "ಪರೀಕ್ಷೆ: ಇದು ಪರೀಕ್ಷಾ ಸಂದೇಶ, ನಿಜವಾದ ಎಚ್ಚರಿಕೆ ಅಲ್ಲ. ",
    "hi": "परीक्षण: यह एक परीक्षण संदेश है, असली चेतावनी नहीं। ",
    "te": "పరీక్ష: ఇది పరీక్ష సందేశం, నిజమైన హెచ్చరిక కాదు. ",
    "en": "TEST: this is a test message, not a real warning. ",
}


def test_text(text: str, lang: str) -> str:
    """Prefix an operator-triggered test alert so it can never be mistaken for a real warning."""
    return TEST_PREFIX.get(lang, TEST_PREFIX["en"]) + text


def direction_word(bearing: float, lang: str) -> str:
    words = DIRECTIONS.get(lang, DIRECTIONS["en"])
    return words[int(((bearing % 360) + 22.5) // 45) % 8]


def shelter_phrase(shelter: dict | None, lang: str) -> str:
    """'Govt Higher Primary School (300 m north)' in the target language."""
    if not shelter:
        return FALLBACK_SHELTER.get(lang, FALLBACK_SHELTER["en"])
    kind_label = SHELTER_KIND.get(shelter.get("kind", ""), {}).get(lang) or SHELTER_KIND["school"].get(lang, "")
    if lang == "kn":
        name = shelter.get("name_kn") or kind_label
    elif lang == "en":
        name = shelter.get("name") or kind_label
    else:
        en_name = shelter.get("name") or ""
        name = kind_label if not en_name or en_name.lower() in {"school", "hospital", "health centre"} else f"{kind_label} ({en_name})"
    dist = int(shelter.get("distance_m") or 0)
    m_unit, km_unit, dir_suffix = UNITS.get(lang, UNITS["en"])
    if dist < 60:
        return name
    dist_txt = f"{dist} {m_unit}" if dist < 1000 else f"{dist / 1000:.1f} {km_unit}"
    direction = direction_word(float(shelter.get("bearing") or 0), lang)
    if lang == "en":
        return f"{name}, {dist_txt} to the {direction}"
    return f"{name}, {dist_txt} {direction} {dir_suffix}".strip()


def round_eta(eta: float | None) -> int:
    if eta is None or eta <= 0:
        return 0
    if eta < 10:
        return max(1, int(round(eta)))
    return int(5 * round(eta / 5))


@dataclass
class AlertText:
    text: str
    lang: str
    level: str


def render(level: str, lang: str, *, eta: float | None = None, shelter: dict | None = None, village: str = "") -> AlertText:
    lang = lang if lang in LANG_NAMES else "en"
    tpl = TEMPLATES[level][lang]
    text = tpl.format(eta=round_eta(eta), shelter=shelter_phrase(shelter, lang), village=village)
    return AlertText(text=text, lang=lang, level=level)


def chat_text(level: str, lang: str, body: str, village: str) -> str:
    """The short chat-message form of an alert: a header line with the level and village, then the text."""
    lang = lang if lang in LANG_NAMES else "en"
    head = SMS_HEADER.get(level, SMS_HEADER["warning"]).get(lang, "")
    parts = [f"{head} · {village}" if village else head, body]
    return "\n".join(p for p in parts if p)


# Standing safety advice (the "Ask Minchu" fallback and its grounding). Mirrors the app's offline guide.
EMERGENCY = {
    "kn": "ತುರ್ತು: 112 (ಆಂಬ್ಯುಲೆನ್ಸ್: 108).",
    "hi": "आपातकाल: 112 (एम्बुलेंस: 108)।",
    "te": "అత్యవసరం: 112 (అంబులెన్స్: 108).",
    "en": "Emergency: 112 (ambulance: 108).",
}

SAFETY_TIPS = {
    "kn": (
        "ಮಿಂಚು ಸುರಕ್ಷತೆ: 1) ಮಿಂಚು ಕಂಡ ನಂತರ 30 ಸೆಕೆಂಡ್‌ಗಿಂತ ಕಡಿಮೆಯಲ್ಲಿ ಗುಡುಗು ಕೇಳಿದರೆ ತಕ್ಷಣ ಪಕ್ಕಾ ಕಟ್ಟಡ ಅಥವಾ ಮುಚ್ಚಿದ ವಾಹನದ ಒಳಗೆ ಹೋಗಿ; "
        "ಕೊನೆಯ ಗುಡುಗಿನ ನಂತರ 30 ನಿಮಿಷ ಒಳಗೇ ಇರಿ. 2) ಒಂಟಿ ಮರ, ತೆರೆದ ಹೊಲ, ಬೆಟ್ಟದ ಮೇಲ್ಭಾಗ, ನೀರು, ತಗಡಿನ ಶೆಡ್, ವಿದ್ಯುತ್ ಕಂಬದಿಂದ ದೂರವಿರಿ; ಕಬ್ಬಿಣದ ಉಪಕರಣ, ಕೊಡೆ ಹಿಡಿಯಬೇಡಿ. "
        "3) ಕಟ್ಟಡ ಹತ್ತಿರ ಇಲ್ಲದಿದ್ದರೆ ಕಾಲು ಜೋಡಿಸಿ ಕುಕ್ಕರಗಾಲಿನಲ್ಲಿ ಕುಳಿತು, ತಲೆ ಬಗ್ಗಿಸಿ, ಕಿವಿ ಮುಚ್ಚಿ; ನೆಲದ ಮೇಲೆ ಮಲಗಬೇಡಿ. "
        "4) ಸಿಡಿಲು ಬಡಿದವರನ್ನು ಮುಟ್ಟುವುದು ಸುರಕ್ಷಿತ: ಸುರಕ್ಷಿತ ಜಾಗಕ್ಕೆ ಸರಿಸಿ, ಉಸಿರಾಡದಿದ್ದರೆ CPR ಮಾಡಿ ಮತ್ತು 108 ಗೆ ಕರೆ ಮಾಡಿ."
    ),
    "hi": (
        "बिजली से सुरक्षा: 1) चमक के 30 सेकंड के भीतर गड़गड़ाहट सुनाई दे तो तुरंत पक्की इमारत या बंद गाड़ी के अंदर जाएँ; आख़िरी गड़गड़ाहट के बाद 30 मिनट अंदर रहें। "
        "2) अकेले पेड़, खुले खेत, पहाड़ी की चोटी, पानी, टिन के शेड और बिजली के खंभे से दूर रहें; लोहे के औज़ार या छाता न पकड़ें। "
        "3) इमारत पास न हो तो पैर जोड़कर उकड़ूँ बैठें, सिर झुकाएँ, कान ढकें; ज़मीन पर न लेटें। "
        "4) बिजली गिरने से घायल व्यक्ति को छूना सुरक्षित है: उसे सुरक्षित जगह ले जाएँ, साँस न चल रही हो तो CPR दें और 108 पर कॉल करें।"
    ),
    "te": (
        "పిడుగు భద్రత: 1) మెరుపు కనిపించిన 30 సెకన్లలోపు ఉరుము వినిపిస్తే వెంటనే పక్కా భవనం లేదా మూసిన వాహనం లోపలికి వెళ్లండి; చివరి ఉరుము తర్వాత 30 నిమిషాలు లోపలే ఉండండి. "
        "2) ఒంటరి చెట్టు, తెరిచిన పొలం, కొండ శిఖరం, నీరు, రేకుల షెడ్డు, విద్యుత్ స్తంభం నుండి దూరంగా ఉండండి; ఇనుప పనిముట్లు, గొడుగు పట్టుకోకండి. "
        "3) భవనం దగ్గరలో లేకపోతే కాళ్లు దగ్గరగా పెట్టి కూర్చుని, తల వంచి, చెవులు మూసుకోండి; నేలపై పడుకోకండి. "
        "4) పిడుగు తగిలిన వ్యక్తిని ముట్టుకోవడం సురక్షితం: సురక్షిత స్థలానికి తరలించండి, ఊపిరి ఆడకపోతే CPR చేసి 108కి కాల్ చేయండి."
    ),
    "en": (
        "Lightning safety: 1) If you see a flash and hear thunder within 30 seconds, go inside a pucca building or a closed vehicle now; stay in for 30 minutes after the last thunder. "
        "2) Stay away from lone trees, open fields, hilltops, water, tin sheds and electric poles; do not hold iron tools or an umbrella. "
        "3) No building near? Crouch low on the balls of your feet with your feet together, head tucked, hands over your ears; do not lie flat. "
        "4) A person struck by lightning carries no charge, so it is safe to touch them: move them to shelter and, if they are not breathing, give CPR and call 108."
    ),
}


# What to do right now, worded for a chat reply (no keypad instructions).
NOW_TEXT = {
    "warning": {
        "kn": "⚠️ ಮಿಂಚು ಎಚ್ಚರಿಕೆ: ಸುಮಾರು {eta} ನಿಮಿಷದಲ್ಲಿ {village} ಗೆ ಗುಡುಗು-ಮಿಂಚು ಬರಲಿದೆ. ಈಗಲೇ ಹತ್ತಿರದ ಪಕ್ಕಾ ಕಟ್ಟಡಕ್ಕೆ ಹೋಗಿ: {shelter}.",
        "hi": "⚠️ बिजली की चेतावनी: लगभग {eta} मिनट में {village} में आंधी और बिजली पहुँचेगी। अभी नज़दीकी पक्की इमारत में जाएँ: {shelter}।",
        "te": "⚠️ పిడుగు హెచ్చరిక: సుమారు {eta} నిమిషాల్లో {village} కు ఉరుములు, పిడుగులు రానున్నాయి. ఇప్పుడే దగ్గరలోని పక్కా భవనానికి వెళ్లండి: {shelter}.",
        "en": "⚠️ Lightning warning: a thunderstorm will reach {village} in about {eta} minutes. Go to the nearest pucca building now: {shelter}.",
    },
    "danger": {
        "kn": "🔴 ಅಪಾಯ: {village} ಹತ್ತಿರ ಈಗಲೇ ಸಿಡಿಲು ಬೀಳುತ್ತಿದೆ. ತಕ್ಷಣ ಪಕ್ಕಾ ಕಟ್ಟಡದ ಒಳಗೆ ಹೋಗಿ: {shelter}.",
        "hi": "🔴 ख़तरा: {village} के पास अभी बिजली गिर रही है। तुरंत पक्की इमारत के अंदर जाएँ: {shelter}।",
        "te": "🔴 ప్రమాదం: {village} దగ్గర ఇప్పుడే పిడుగులు పడుతున్నాయి. వెంటనే పక్కా భవనంలోకి వెళ్లండి: {shelter}.",
        "en": "🔴 Danger: lightning is striking near {village} right now. Get inside a pucca building immediately: {shelter}.",
    },
}


def safety_answer(lang: str, level: str | None = None, eta: float | None = None, shelter: dict | None = None, village: str = "") -> str:
    """The fixed (no-AI) reply to a safety question: what to do right now for the village's level, then the standing
    tips and the emergency numbers. Used when there is no Groq key or the AI is down."""
    lang = lang if lang in LANG_NAMES else "en"
    parts = []
    if level in {"warning", "danger"}:
        parts.append(NOW_TEXT[level][lang].format(eta=round_eta(eta), shelter=shelter_phrase(shelter, lang), village=village or ""))
    parts.append(SAFETY_TIPS[lang])
    parts.append(EMERGENCY[lang])
    return "\n\n".join(parts)
