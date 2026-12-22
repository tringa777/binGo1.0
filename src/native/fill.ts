import type { FillLevel } from "../lib/binFill";
import type { TranslationKey } from "../lib/i18n/I18nContext";

type FillLook = {
  color: string;
  soft: string;
  ink: string;
  label: TranslationKey;
};

/** One look per level, shared by the map pins, the legend and the bin sheet. */
export const FILL_LOOK: Record<FillLevel, FillLook> = {
  empty: { color: "#3FA45B", soft: "#DFF0DC", ink: "#1D6636", label: "map.levelEmpty" },
  half: { color: "#F2B01E", soft: "#FDEFC8", ink: "#7A4E00", label: "map.levelHalf" },
  full: { color: "#D93F32", soft: "#FBE0DC", ink: "#A3241A", label: "map.levelFull" },
  unknown: { color: "#8A9A94", soft: "#ECEBE1", ink: "#4B5C54", label: "map.levelUnknown" },
};
