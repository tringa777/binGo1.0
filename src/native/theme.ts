import type { TextStyle, ViewStyle } from "react-native";

/**
 * binGo's look: warm paper, deep forest green, and a handful of bright
 * "sorted waste" accents. Text colors meet WCAG AA (4.5:1) on the surfaces
 * they are used on.
 */
export const colors = {
  paper: "#FBF5E7",
  card: "#FFFDF7",
  line: "#EADFC6",
  ink: "#17352A",
  muted: "#54685D",
  placeholder: "#5A6B61",

  forest: "#1C4B38",
  leaf: "#1C7247",
  leafBright: "#57B26A",
  leafSoft: "#DFF0DC",

  sun: "#F7BC3B",
  sunSoft: "#FDEFC8",
  sunInk: "#7A4E00",
  coral: "#EE6C4D",
  coralSoft: "#FCE1D8",
  coralInk: "#A53A1D",
  sky: "#7CC4DC",
  skySoft: "#DCF0F6",
  skyInk: "#1D627A",
  grape: "#8E6FCB",
  grapeSoft: "#EBE3F8",
  grapeInk: "#5B3E99",

  danger: "#B3261E",
  dangerSoft: "#FBE0DC",
  white: "#FFFFFF",
} as const;

/** Loaded in src/app/_layout.tsx. The weight is in the family, never in fontWeight. */
export const fonts = {
  display: "Fredoka_600SemiBold",
  body: "Nunito_600SemiBold",
  bold: "Nunito_800ExtraBold",
} as const;

export const radius = { small: 14, medium: 20, large: 28, pill: 999 } as const;

export const shadow: ViewStyle = {
  shadowColor: "#4A3B12",
  shadowOffset: { width: 0, height: 6 },
  shadowOpacity: 0.1,
  shadowRadius: 14,
  elevation: 3,
};

export const text = {
  title: { fontFamily: fonts.display, fontSize: 30, lineHeight: 36, color: colors.ink },
  heading: { fontFamily: fonts.display, fontSize: 20, lineHeight: 26, color: colors.ink },
  body: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: colors.muted },
  strong: { fontFamily: fonts.bold, fontSize: 15, lineHeight: 21, color: colors.ink },
  small: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18, color: colors.muted },
} satisfies Record<string, TextStyle>;
