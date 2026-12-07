import atkinson from "@fontsource/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-400-normal.woff2?url";
import atkinsonBold from "@fontsource/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-700-normal.woff2?url";
import atkinsonItalic from "@fontsource/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-400-italic.woff2?url";
import dyslexic from "@fontsource/opendyslexic/files/opendyslexic-latin-400-normal.woff2?url";
import dyslexicBold from "@fontsource/opendyslexic/files/opendyslexic-latin-700-normal.woff2?url";
import dyslexicItalic from "@fontsource/opendyslexic/files/opendyslexic-latin-400-italic.woff2?url";
import crimson from "@fontsource-variable/crimson-pro/files/crimson-pro-latin-wght-normal.woff2?url";
import crimsonItalic from "@fontsource-variable/crimson-pro/files/crimson-pro-latin-wght-italic.woff2?url";
import garamond from "@fontsource-variable/eb-garamond/files/eb-garamond-latin-wght-normal.woff2?url";
import garamondItalic from "@fontsource-variable/eb-garamond/files/eb-garamond-latin-wght-italic.woff2?url";
import literata from "@fontsource-variable/literata/files/literata-latin-wght-normal.woff2?url";
import literataItalic from "@fontsource-variable/literata/files/literata-latin-wght-italic.woff2?url";
import type { Theme } from "../../themes/theme";
import type { Animation } from "./pageTurn";
import { AMBIENTS, type Ambient } from "./sound";

export type Paper =
  | "room"
  | "bone"
  | "cream"
  | "sepia"
  | "sage"
  | "gray"
  | "warmNight"
  | "inkNight"
  | "oled";
export type Font = "book" | "literata" | "garamond" | "crimson" | "atkinson" | "dyslexic";
export type Speed = "slow" | "normal" | "fast";

export type Prefs = {
  paper: Paper;
  /** Paper texture, warm tint and dimming, each from 0 to 100. */
  grain: number;
  warmth: number;
  dim: number;
  font: Font;
  /** Text size in percent of the book's own size. */
  size: number;
  lineHeight: number;
  /** Space above and below the text, in pixels. */
  margin: number;
  /** Longest line, in characters. */
  lineLength: number;
  justify: boolean;
  hyphenate: boolean;
  flow: "paginated" | "scrolled";
  animation: Animation;
  speed: Speed;
  /** Sound of paper on each turn. */
  pageSound: boolean;
  ambient: Ambient;
  /** Loudness of both sounds, from 0 to 100. */
  volume: number;
  /** A band that follows the pointer to keep the eye on the line. */
  ruler: boolean;
  /** Reminds to rest the eyes every 20 minutes of reading. */
  breaks: boolean;
  /** PDF and comics: magnification, one page at a time, negative on dark paper. */
  zoom: number;
  onePage: boolean;
  invert: boolean;
  /** Speed of reading aloud, as a multiple of the normal one. */
  voiceRate: number;
};

/** Ink is a very dark grey, never pure black, to soften the contrast. */
export const PAPERS: Record<Paper, { label: string; paper: string; ink: string }> = {
  room: { label: "Según la sala", paper: "", ink: "" },
  bone: { label: "Blanco hueso", paper: "#f7f3ea", ink: "#2b2925" },
  cream: { label: "Crema", paper: "#f3e8cf", ink: "#2e2a24" },
  sepia: { label: "Sepia", paper: "#e6d3b0", ink: "#3a2e21" },
  sage: { label: "Salvia", paper: "#e3e9d9", ink: "#22302b" },
  gray: { label: "Gris", paper: "#d8d7d3", ink: "#262626" },
  warmNight: { label: "Noche cálida", paper: "#29231e", ink: "#d9ccb8" },
  inkNight: { label: "Noche azul", paper: "#14212a", ink: "#cfd8d4" },
  oled: { label: "Negro OLED", paper: "#000000", ink: "#b5ada1" },
};

type Face = { url: string; weight: string; style: string };

const FONTS: Record<Font, { label: string; family: string; faces: Face[] }> = {
  book: { label: "La del libro", family: "", faces: [] },
  literata: {
    label: "Literata",
    family: "Literata",
    faces: [
      { url: literata, weight: "200 900", style: "normal" },
      { url: literataItalic, weight: "200 900", style: "italic" },
    ],
  },
  garamond: {
    label: "EB Garamond",
    family: "EB Garamond",
    faces: [
      { url: garamond, weight: "400 800", style: "normal" },
      { url: garamondItalic, weight: "400 800", style: "italic" },
    ],
  },
  crimson: {
    label: "Crimson Pro",
    family: "Crimson Pro",
    faces: [
      { url: crimson, weight: "200 900", style: "normal" },
      { url: crimsonItalic, weight: "200 900", style: "italic" },
    ],
  },
  atkinson: {
    label: "Atkinson Hyperlegible",
    family: "Atkinson Hyperlegible",
    faces: [
      { url: atkinson, weight: "400", style: "normal" },
      { url: atkinsonBold, weight: "700", style: "normal" },
      { url: atkinsonItalic, weight: "400", style: "italic" },
    ],
  },
  dyslexic: {
    label: "OpenDyslexic",
    family: "OpenDyslexic",
    faces: [
      { url: dyslexic, weight: "400", style: "normal" },
      { url: dyslexicBold, weight: "700", style: "normal" },
      { url: dyslexicItalic, weight: "400", style: "italic" },
    ],
  },
};

export const FONT_LABELS = Object.entries(FONTS).map(([value, { label }]) => ({
  value: value as Font,
  label,
}));

export const DEFAULTS: Prefs = {
  paper: "room",
  grain: 30,
  warmth: 0,
  dim: 0,
  font: "literata",
  size: 100,
  lineHeight: 1.5,
  margin: 48,
  lineLength: 66,
  justify: true,
  hyphenate: true,
  flow: "paginated",
  // Windows "reduce motion" turns animations off until the user picks one.
  animation: globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ? "none"
    : "leaf",
  speed: "normal",
  pageSound: false,
  ambient: "off",
  volume: 40,
  ruler: false,
  breaks: false,
  zoom: 1,
  onePage: false,
  invert: false,
  voiceRate: 1,
};

export const ZOOMS = [1, 1.25, 1.5, 2, 2.5, 3];

/** The next zoom step in a direction. */
export function zoomStep(zoom: number, direction: 1 | -1) {
  const steps = direction > 0 ? ZOOMS : [...ZOOMS].reverse();
  return steps.find((z) => (z - zoom) * direction > 0) ?? zoom;
}

const PREFS_KEY = "reader.prefs";
const PROFILES_KEY = "reader.profiles";

/** Keeps only known keys with the right type, so a damaged value never breaks the reader. */
export function parsePrefs(raw: string | null): Prefs {
  let saved: Record<string, unknown> = {};
  try {
    const value: unknown = JSON.parse(raw ?? "{}");
    if (value && typeof value === "object") saved = value as Record<string, unknown>;
  } catch {
    // Fall back to the defaults.
  }
  const choices: Partial<Record<keyof Prefs, string[]>> = {
    paper: Object.keys(PAPERS),
    font: Object.keys(FONTS),
    flow: ["paginated", "scrolled"],
    animation: ["leaf", "slide", "fade", "none"],
    speed: Object.keys(SPEEDS),
    ambient: Object.keys(AMBIENTS),
  };
  const prefs = { ...DEFAULTS };
  for (const key of Object.keys(DEFAULTS) as (keyof Prefs)[]) {
    const value = saved[key];
    const allowed = choices[key];
    const valid =
      typeof value === typeof DEFAULTS[key] &&
      (typeof value !== "number" || Number.isFinite(value)) &&
      (!allowed || allowed.includes(value as string));
    if (valid) (prefs as Record<string, unknown>)[key] = value;
  }
  return prefs;
}

export const loadPrefs = () => parsePrefs(localStorage.getItem(PREFS_KEY));
export const savePrefs = (prefs: Prefs) =>
  localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));

export function loadProfiles(): Record<string, Prefs> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(PROFILES_KEY) ?? "{}");
    if (!value || typeof value !== "object") return {};
    return Object.fromEntries(
      Object.entries(value).map(([name, prefs]) => [
        name,
        parsePrefs(JSON.stringify(prefs)),
      ]),
    );
  } catch {
    return {};
  }
}

export const saveProfiles = (profiles: Record<string, Prefs>) =>
  localStorage.setItem(PROFILES_KEY, JSON.stringify(profiles));

/** Whether a `#rrggbb` paper is dark: light text on it, and scans dimmed. */
export function isDarkPaper(paper: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(paper.slice(i, i + 2), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 96;
}

/** The paper and ink to use, with "Según la sala" following the day or night room. */
export function colors(prefs: Prefs, theme: Theme) {
  const paper =
    prefs.paper === "room" ? (theme === "day" ? "cream" : "warmNight") : prefs.paper;
  return PAPERS[paper];
}

/**
 * CSS for the book pages: defaults the book may override, then the reader's choices.
 * Font files are given as absolute URLs because book pages are `blob:` documents.
 */
export function bookStyles(prefs: Prefs, theme: Theme): [string, string] {
  const { paper, ink } = colors(prefs, theme);
  const font = FONTS[prefs.font];
  const faces = font.faces
    .map(
      (face) => `@font-face {
        font-family: "${font.family}";
        src: url("${new URL(face.url, location.href).href}") format("woff2");
        font-weight: ${face.weight};
        font-style: ${face.style};
        font-display: block;
      }`,
    )
    .join("\n");
  const before = `
    p, li, blockquote, dd { widows: 2; orphans: 2; }
    pre { white-space: pre-wrap !important; }
  `;
  const after = `
    ${faces}
    html {
      color: ${ink} !important;
      background: ${paper} !important;
      font-size: ${prefs.size}% !important;
    }
    body { background: transparent !important; }
    body * { color: inherit !important; }
    ${
      font.family
        ? `:is(body, body *):not(pre, code, kbd, samp, pre *, code *) {
            font-family: "${font.family}", serif !important;
          }`
        : ""
    }
    p, li, blockquote, dd {
      line-height: ${prefs.lineHeight} !important;
      text-align: ${prefs.justify ? "justify" : "start"};
      hyphens: ${prefs.hyphenate ? "auto" : "manual"};
    }
    [align="left"] { text-align: left; }
    [align="right"] { text-align: right; }
    [align="center"] { text-align: center; }
  `;
  return [before, after];
}

/**
 * Layout attributes for the foliate-js paginator. The line length is turned into pixels
 * from an average letter width of half an em, at 16 px times the chosen size.
 */
export function layout(prefs: Prefs) {
  const letter = 16 * (prefs.size / 100) * 0.5;
  return {
    margin: `${prefs.margin}px`,
    "max-inline-size": `${Math.round(prefs.lineLength * letter)}px`,
  };
}

export const SPEEDS: Record<Speed, { label: string; factor: number }> = {
  slow: { label: "Lenta", factor: 1.6 },
  normal: { label: "Normal", factor: 1 },
  fast: { label: "Rápida", factor: 0.6 },
};
