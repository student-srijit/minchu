export const C = {
  bg: "#0a0e13",
  panel: "#111821",
  panel2: "#16202b",
  panel3: "#1c2734",
  line: "#223041",
  line2: "#2e3e53",
  text: "#e6edf5",
  muted: "#8b9bb0",
  faint: "#5f6f84",
  bolt: "#ffd23f",
  boltInk: "#1a1400",
  good: "#0aac23",
  watch: "#fbb315",
  warn: "#f18a59",
  danger: "#dc3c3d",
  s1: "#338ced",
  s2: "#e76624",
  s3: "#00a888",
};

export type Level = "clear" | "watch" | "warning" | "danger" | "all_clear";

/** Fixed status palette; every level always ships with an icon + English + Kannada label. */
export const LEVELS: Record<Level, { label: string; kn: string; color: string; ink: string; icon: string; advice: string; adviceKn: string }> = {
  clear: {
    label: "Clear",
    kn: "ಸುರಕ್ಷಿತ",
    color: "#2a3646",
    ink: C.text,
    icon: "○",
    advice: "No lightning threat for your village.",
    adviceKn: "ನಿಮ್ಮ ಊರಿಗೆ ಮಿಂಚಿನ ಅಪಾಯ ಇಲ್ಲ.",
  },
  watch: {
    label: "Watch",
    kn: "ಮುನ್ಸೂಚನೆ",
    color: C.watch,
    ink: "#1b1300",
    icon: "◔",
    advice: "A storm may arrive within the hour. Get ready to warn people in the fields.",
    adviceKn: "ಒಂದು ಗಂಟೆಯೊಳಗೆ ಗುಡುಗು ಮಳೆ ಬರಬಹುದು. ಹೊಲದಲ್ಲಿರುವವರಿಗೆ ತಿಳಿಸಲು ಸಿದ್ಧರಾಗಿ.",
  },
  warning: {
    label: "Warning",
    kn: "ಎಚ್ಚರಿಕೆ",
    color: C.warn,
    ink: "#1f0c02",
    icon: "◑",
    advice: "Lightning is coming. Everyone must reach a pucca building now.",
    adviceKn: "ಮಿಂಚು ಬರುತ್ತಿದೆ. ಎಲ್ಲರೂ ತಕ್ಷಣ ಪಕ್ಕಾ ಕಟ್ಟಡಕ್ಕೆ ಹೋಗಬೇಕು.",
  },
  danger: {
    label: "Danger",
    kn: "ಅಪಾಯ",
    color: C.danger,
    ink: "#ffffff",
    icon: "●",
    advice: "Lightning is striking nearby. Stay inside. Away from trees, poles and water.",
    adviceKn: "ಹತ್ತಿರದಲ್ಲೇ ಸಿಡಿಲು ಬೀಳುತ್ತಿದೆ. ಒಳಗೇ ಇರಿ. ಮರ, ಕಂಬ, ನೀರಿನಿಂದ ದೂರವಿರಿ.",
  },
  all_clear: {
    label: "All clear",
    kn: "ಅಪಾಯ ಕಳೆದಿದೆ",
    color: C.good,
    ink: "#ffffff",
    icon: "✓",
    advice: "No strikes nearby for 30 minutes. Safe to go outside.",
    adviceKn: "30 ನಿಮಿಷದಿಂದ ಸಿಡಿಲು ಬಿದ್ದಿಲ್ಲ. ಹೊರಗೆ ಹೋಗಬಹುದು.",
  },
};

export const LEVEL_BY_CODE: Level[] = ["clear", "watch", "warning", "danger"];

export const LANGS: { key: string; label: string }[] = [
  { key: "kn", label: "ಕನ್ನಡ" },
  { key: "hi", label: "हिंदी" },
  { key: "te", label: "తెలుగు" },
  { key: "en", label: "English" },
];

export const R = { sm: 8, md: 12, lg: 16, xl: 22 };
