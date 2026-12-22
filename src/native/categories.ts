import type { MaterialCommunityIcons } from "@expo/vector-icons";
import type { TrashCategory } from "../lib/trashStats";

export const CATEGORY_ICONS: Record<TrashCategory, keyof typeof MaterialCommunityIcons.glyphMap> = {
  plastic: "bottle-soda",
  paper: "newspaper-variant",
  cardboard: "package-variant",
  glass: "bottle-wine",
  metal: "beer",
  organic: "food-apple",
  textile: "tshirt-crew",
  ewaste: "cellphone",
  trash: "trash-can",
};
