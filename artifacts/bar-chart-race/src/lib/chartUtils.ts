export function getEntityColor(name: string): string {
  const colors = [
    "#E53935", "#1E88E5", "#43A047", "#FB8C00", "#8E24AA",
    "#00ACC1", "#F4511E", "#6D4C41", "#546E7A", "#D81B60",
    "#039BE5", "#00897B", "#7CB342", "#FFB300", "#5E35B1",
    "#C0392B", "#2980B9", "#27AE60", "#E67E22", "#9B59B6",
  ];
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return colors[Math.abs(hash) % colors.length];
}

function withCommas(n: number): string {
  return Math.round(n).toLocaleString("en");
}

/**
 * Format a value showing 7-10 digit characters — the more digits the better.
 * Strategy: keep raw numbers when ≤ 7 digits; for larger, divide by K/M/B
 * but keep enough digits so the total display stays at 7-10 chars.
 */
export function formatValue(value: number, _unit?: string): string {
  if (!isFinite(value) || value === 0) return "0";
  const n = Math.abs(value);

  // Very large raw numbers → divide to stay in 7-10 char range
  if (n >= 1e13)  return `${withCommas(value / 1e6)}M`;       // e.g. 1,234,000M  (10 chars)
  if (n >= 1e10)  return `${withCommas(value / 1e3)}K`;       // e.g. 1,234,000K  (10 chars)
  if (n >= 1e7)   return `${withCommas(value / 1e3)}K`;       // e.g. 10,000K–9,999,999K (7-9 chars)
  if (n >= 1e3)   return withCommas(value);                    // e.g. 1,234–9,999,999 (4-9 chars raw)

  // Small values (pre-scaled by AI, e.g. unit="Million"): pad with decimals
  if (n >= 100)   return value.toFixed(4);                    // e.g. 359.0000  (8 chars)
  if (n >= 10)    return value.toFixed(5);                    // e.g. 12.34500  (8 chars)
  if (n >= 1)     return value.toFixed(5);                    // e.g. 3.40000   (7 chars)
  return value.toFixed(6);                                     // e.g. 0.034000  (8 chars)
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Ease-in-out: slow start, fast middle, slow end */
export function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
}

/** Ease-out cubic: starts fast, decelerates — bars snap quickly to position */
export function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

export function lerpColor(c1: string, c2: string, t: number): string {
  const h1 = parseInt(c1.slice(1), 16);
  const h2 = parseInt(c2.slice(1), 16);
  const r = Math.round(lerp((h1 >> 16) & 0xff, (h2 >> 16) & 0xff, t));
  const g = Math.round(lerp((h1 >> 8) & 0xff, (h2 >> 8) & 0xff, t));
  const b = Math.round(lerp(h1 & 0xff, h2 & 0xff, t));
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
}

export const COUNTRY_FLAG_EMOJIS: Record<string, string> = {
  AF: "🇦🇫", AL: "🇦🇱", DZ: "🇩🇿", AD: "🇦🇩", AO: "🇦🇴", AG: "🇦🇬", AR: "🇦🇷",
  AM: "🇦🇲", AU: "🇦🇺", AT: "🇦🇹", AZ: "🇦🇿", BS: "🇧🇸", BH: "🇧🇭", BD: "🇧🇩",
  BB: "🇧🇧", BY: "🇧🇾", BE: "🇧🇪", BZ: "🇧🇿", BJ: "🇧🇯", BT: "🇧🇹", BO: "🇧🇴",
  BA: "🇧🇦", BW: "🇧🇼", BR: "🇧🇷", BN: "🇧🇳", BG: "🇧🇬", BF: "🇧🇫", BI: "🇧🇮",
  CV: "🇨🇻", KH: "🇰🇭", CM: "🇨🇲", CA: "🇨🇦", CF: "🇨🇫", TD: "🇹🇩", CL: "🇨🇱",
  CN: "🇨🇳", CO: "🇨🇴", KM: "🇰🇲", CG: "🇨🇬", CR: "🇨🇷", HR: "🇭🇷", CU: "🇨🇺",
  CY: "🇨🇾", CZ: "🇨🇿", DK: "🇩🇰", DJ: "🇩🇯", DM: "🇩🇲", DO: "🇩🇴", EC: "🇪🇨",
  EG: "🇪🇬", SV: "🇸🇻", GQ: "🇬🇶", ER: "🇪🇷", EE: "🇪🇪", SZ: "🇸🇿", ET: "🇪🇹",
  FJ: "🇫🇯", FI: "🇫🇮", FR: "🇫🇷", GA: "🇬🇦", GM: "🇬🇲", GE: "🇬🇪", DE: "🇩🇪",
  GH: "🇬🇭", GR: "🇬🇷", GD: "🇬🇩", GT: "🇬🇹", GN: "🇬🇳", GW: "🇬🇼", GY: "🇬🇾",
  HT: "🇭🇹", HN: "🇭🇳", HU: "🇭🇺", IS: "🇮🇸", IN: "🇮🇳", ID: "🇮🇩", IR: "🇮🇷",
  IQ: "🇮🇶", IE: "🇮🇪", IL: "🇮🇱", IT: "🇮🇹", JM: "🇯🇲", JP: "🇯🇵", JO: "🇯🇴",
  KZ: "🇰🇿", KE: "🇰🇪", KI: "🇰🇮", KP: "🇰🇵", KR: "🇰🇷", KW: "🇰🇼", KG: "🇰🇬",
  LA: "🇱🇦", LV: "🇱🇻", LB: "🇱🇧", LS: "🇱🇸", LR: "🇱🇷", LY: "🇱🇾", LI: "🇱🇮",
  LT: "🇱🇹", LU: "🇱🇺", MG: "🇲🇬", MW: "🇲🇼", MY: "🇲🇾", MV: "🇲🇻", ML: "🇲🇱",
  MT: "🇲🇹", MH: "🇲🇭", MR: "🇲🇷", MU: "🇲🇺", MX: "🇲🇽", FM: "🇫🇲", MD: "🇲🇩",
  MC: "🇲🇨", MN: "🇲🇳", ME: "🇲🇪", MA: "🇲🇦", MZ: "🇲🇿", MM: "🇲🇲", NA: "🇳🇦",
  NR: "🇳🇷", NP: "🇳🇵", NL: "🇳🇱", NZ: "🇳🇿", NI: "🇳🇮", NE: "🇳🇪", NG: "🇳🇬",
  NO: "🇳🇴", OM: "🇴🇲", PK: "🇵🇰", PW: "🇵🇼", PA: "🇵🇦", PG: "🇵🇬", PY: "🇵🇾",
  PE: "🇵🇪", PH: "🇵🇭", PL: "🇵🇱", PT: "🇵🇹", QA: "🇶🇦", RO: "🇷🇴", RU: "🇷🇺",
  RW: "🇷🇼", KN: "🇰🇳", LC: "🇱🇨", VC: "🇻🇨", WS: "🇼🇸", SM: "🇸🇲", ST: "🇸🇹",
  SA: "🇸🇦", SN: "🇸🇳", RS: "🇷🇸", SC: "🇸🇨", SL: "🇸🇱", SG: "🇸🇬", SK: "🇸🇰",
  SI: "🇸🇮", SB: "🇸🇧", SO: "🇸🇴", ZA: "🇿🇦", SS: "🇸🇸", ES: "🇪🇸", LK: "🇱🇰",
  SD: "🇸🇩", SR: "🇸🇷", SE: "🇸🇪", CH: "🇨🇭", SY: "🇸🇾", TW: "🇹🇼", TJ: "🇹🇯",
  TZ: "🇹🇿", TH: "🇹🇭", TL: "🇹🇱", TG: "🇹🇬", TO: "🇹🇴", TT: "🇹🇹", TN: "🇹🇳",
  TR: "🇹🇷", TM: "🇹🇲", TV: "🇹🇻", UG: "🇺🇬", UA: "🇺🇦", AE: "🇦🇪", GB: "🇬🇧",
  US: "🇺🇸", UY: "🇺🇾", UZ: "🇺🇿", VU: "🇻🇺", VE: "🇻🇪", VN: "🇻🇳", YE: "🇾🇪",
  ZM: "🇿🇲", ZW: "🇿🇼", HK: "🇭🇰",
};

export function getFlagEmoji(countryCode: string): string {
  return COUNTRY_FLAG_EMOJIS[countryCode?.toUpperCase()] ?? "🏳";
}

// ── Font options available for canvas rendering ────────────────────────────
export const FONT_OPTIONS: Array<{ id: string; label: string; family: string; weight: string; cssPreview: string }> = [
  { id: "inter",    label: "Inter",    family: "Inter, sans-serif",                    weight: "800", cssPreview: "800 14px Inter, sans-serif" },
  { id: "montserrat", label: "Montserrat", family: "Montserrat, sans-serif",          weight: "900", cssPreview: "900 14px Montserrat, sans-serif" },
  { id: "bebas",    label: "Bebas Neue", family: "'Bebas Neue', sans-serif",           weight: "400", cssPreview: "400 16px 'Bebas Neue', sans-serif" },
  { id: "oswald",   label: "Oswald",   family: "Oswald, sans-serif",                  weight: "700", cssPreview: "700 14px Oswald, sans-serif" },
  { id: "playfair", label: "Playfair", family: "'Playfair Display', serif",            weight: "800", cssPreview: "800 14px 'Playfair Display', serif" },
  { id: "rajdhani", label: "Rajdhani", family: "Rajdhani, sans-serif",                weight: "700", cssPreview: "700 14px Rajdhani, sans-serif" },
  { id: "chakra",   label: "Chakra Petch", family: "'Chakra Petch', sans-serif",      weight: "700", cssPreview: "700 13px 'Chakra Petch', sans-serif" },
  { id: "georgia",  label: "Georgia",  family: "Georgia, serif",                       weight: "bold", cssPreview: "bold 14px Georgia, serif" },
];

// ── Visual themes ──────────────────────────────────────────────────────────
export interface CanvasTheme {
  bg1: string;
  bg2?: string;
  fg: string;
  muted: string;
  grid: string;
  isDark: boolean;
  flagBg: string;
  flagBorder: string;
}

export const CANVAS_THEMES: Record<string, CanvasTheme> = {
  "white": {
    bg1: "#ffffff", fg: "#111111", muted: "#888888",
    grid: "rgba(0,0,0,0.045)", isDark: false,
    flagBg: "#f4f4f5", flagBorder: "rgba(0,0,0,0.10)",
  },
  "dark": {
    bg1: "#18181b", fg: "#f4f4f5", muted: "#71717a",
    grid: "rgba(255,255,255,0.04)", isDark: true,
    flagBg: "#27272a", flagBorder: "rgba(255,255,255,0.10)",
  },
  "sports-dark": {
    bg1: "#0d3023", bg2: "#1a5940", fg: "#d4f5e3", muted: "#7abda0",
    grid: "rgba(34,197,94,0.07)", isDark: true,
    flagBg: "#1c4a36", flagBorder: "rgba(34,197,94,0.20)",
  },
  "tech-dark": {
    bg1: "#06101f", bg2: "#0d1f40", fg: "#d0e8ff", muted: "#5a9abf",
    grid: "rgba(56,189,248,0.07)", isDark: true,
    flagBg: "#0f2035", flagBorder: "rgba(56,189,248,0.20)",
  },
  "wealth-dark": {
    bg1: "#150e02", bg2: "#2a1c06", fg: "#fef0c0", muted: "#c09a45",
    grid: "rgba(245,158,11,0.07)", isDark: true,
    flagBg: "#231a07", flagBorder: "rgba(245,158,11,0.20)",
  },
  "military-dark": {
    bg1: "#131810", bg2: "#222b1a", fg: "#e0e6cc", muted: "#7d8a65",
    grid: "rgba(132,204,22,0.06)", isDark: true,
    flagBg: "#1e2617", flagBorder: "rgba(132,204,22,0.15)",
  },
  "nature-light": {
    bg1: "#f0fdf4", bg2: "#dcfce7", fg: "#14532d", muted: "#4a7a64",
    grid: "rgba(0,100,0,0.045)", isDark: false,
    flagBg: "#d1fae5", flagBorder: "rgba(0,100,0,0.12)",
  },
  "health-light": {
    bg1: "#f0f9ff", bg2: "#e0f2fe", fg: "#0c4a6e", muted: "#3d85a8",
    grid: "rgba(0,80,120,0.04)", isDark: false,
    flagBg: "#bae6fd", flagBorder: "rgba(0,80,120,0.12)",
  },
  "entertainment-dark": {
    bg1: "#1a0530", bg2: "#2d0f50", fg: "#f3d0ff", muted: "#b07fd0",
    grid: "rgba(168,85,247,0.07)", isDark: true,
    flagBg: "#2a0a45", flagBorder: "rgba(168,85,247,0.20)",
  },
  "ocean-dark": {
    bg1: "#071929", bg2: "#0f2f55", fg: "#d0e8ff", muted: "#5a8ab5",
    grid: "rgba(59,130,246,0.07)", isDark: true,
    flagBg: "#0d2640", flagBorder: "rgba(59,130,246,0.20)",
  },
  "warm-light": {
    bg1: "#fffbf0", bg2: "#fef3c7", fg: "#1c1208", muted: "#8a6f40",
    grid: "rgba(160,80,0,0.04)", isDark: false,
    flagBg: "#fde68a", flagBorder: "rgba(160,80,0,0.12)",
  },
};

// Auto-recommend theme + font based on topic category
export const CATEGORY_THEME: Record<string, string> = {
  sports:        "sports-dark",
  technology:    "tech-dark",
  wealth:        "wealth-dark",
  military:      "military-dark",
  environment:   "nature-light",
  health:        "health-light",
  entertainment: "entertainment-dark",
  gdp:           "dark",
  population:    "dark",
  production:    "ocean-dark",
  exports:       "ocean-dark",
  imports:       "ocean-dark",
  other:         "white",
};

export const CATEGORY_FONT: Record<string, string> = {
  sports:        "bebas",
  technology:    "chakra",
  wealth:        "playfair",
  military:      "oswald",
  entertainment: "montserrat",
  health:        "inter",
  environment:   "georgia",
  gdp:           "inter",
  population:    "inter",
  production:    "rajdhani",
  exports:       "inter",
  imports:       "inter",
  other:         "inter",
};
