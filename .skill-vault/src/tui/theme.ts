import type { BorderStyle } from "@opentui/core";

export const THEME_NAMES = ["default", "c64"] as const;
export type ThemeName = (typeof THEME_NAMES)[number];

export interface Palette {
  /** Outside the screen area; equal to `background` when the theme has no visible frame. */
  frame: string;
  background: string;
  panel: string;
  /** Column headers, inputs, overlays. */
  panelAlt: string;
  /** Row under the mouse. */
  hover: string;
  /** Selected row. */
  selected: string;
  tabActive: string;
  tabActiveText: string;
  border: string;
  text: string;
  muted: string;
  accent: string;
  link: string;
  button: string;
  buttonText: string;
  buttonHover: string;
  buttonHoverText: string;
  enabled: string;
  disabled: string;
  mixed: string;
  error: string;
}

export interface Theme {
  name: ThemeName;
  colors: Palette;
  border: BorderStyle;
  /** Cells of `frame` color around the screen, per side. */
  frameX: number;
  frameY: number;
  /** Uppercase every label the app draws itself; skill data keeps its case. */
  upper: boolean;
  title: string;
  ready: string;
}

// Black and white plus the two state colors: VICE colodore.vpl light green (#91ff84) for on,
// and a red lifted above colodore's light red so it reads on the selected row (4.6:1 on #333333).
const C64 = {
  black: "#000000",
  white: "#ffffff",
  lightGrey: "#aeaeae",
  grey: "#787878",
  selected: "#333333",
  hover: "#1c1c1c",
  green: "#91ff84",
  red: "#ff6b6b",
} as const;

export const THEMES: Record<ThemeName, Theme> = {
  default: {
    name: "default",
    colors: {
      frame: "#111318",
      background: "#111318",
      panel: "#181b22",
      panelAlt: "#20242d",
      hover: "#20242d",
      selected: "#263449",
      tabActive: "#263449",
      tabActiveText: "#7dd3fc",
      border: "#4b5563",
      text: "#e5e7eb",
      muted: "#9ca3af",
      accent: "#7dd3fc",
      link: "#7dd3fc",
      button: "#20242d",
      buttonText: "#e5e7eb",
      buttonHover: "#263449",
      buttonHoverText: "#e5e7eb",
      enabled: "#86efac",
      disabled: "#fca5a5",
      mixed: "#fde68a",
      error: "#f0abfc",
    },
    border: "rounded",
    frameX: 1,
    frameY: 1,
    upper: false,
    title: "Skillquarium",
    ready: "Ready",
  },
  // Monochrome C64 screen: white text on black, light grey labels, grey borders, a reverse-video
  // active tab. Color appears only for skill state: green on, red off or failing.
  c64: {
    name: "c64",
    colors: {
      frame: C64.black,
      background: C64.black,
      panel: C64.black,
      panelAlt: C64.black,
      hover: C64.hover,
      selected: C64.selected,
      tabActive: C64.white,
      tabActiveText: C64.black,
      border: C64.grey,
      text: C64.white,
      muted: C64.lightGrey,
      accent: C64.white,
      link: C64.white,
      button: C64.selected,
      buttonText: C64.white,
      buttonHover: C64.white,
      buttonHoverText: C64.black,
      enabled: C64.green,
      disabled: C64.red,
      mixed: C64.white,
      error: C64.red,
    },
    border: "heavy",
    frameX: 2,
    frameY: 1,
    upper: true,
    title: "**** SKILLQUARIUM ****",
    ready: "READY.",
  },
};

export function nextTheme(name: ThemeName): ThemeName {
  return THEME_NAMES[(THEME_NAMES.indexOf(name) + 1) % THEME_NAMES.length] as ThemeName;
}
