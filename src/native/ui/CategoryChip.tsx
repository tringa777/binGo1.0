import { MaterialCommunityIcons } from "@expo/vector-icons";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useI18n } from "../../lib/i18n/I18nContext";
import { CATEGORY_COLORS, type TrashCategory } from "../../lib/trashStats";
import { CATEGORY_ICONS } from "../categories";
import { fonts, radius } from "../theme";

type CategoryChipProps = {
  category: TrashCategory;
  selected?: boolean;
  /** Without it the chip is just a label. */
  onPress?: () => void;
};

export function CategoryChip({ category, selected = false, onPress }: CategoryChipProps) {
  const { t } = useI18n();
  const look = CATEGORY_COLORS[category];
  const content = (
    <>
      <MaterialCommunityIcons name={CATEGORY_ICONS[category]} size={20} color={selected ? look.bg : look.text} />
      <Text style={[styles.label, { color: selected ? look.bg : look.text }]}>{t(`categories.${category}`)}</Text>
    </>
  );
  const chipStyle = [
    styles.chip,
    { backgroundColor: selected ? look.text : look.bg, borderColor: selected ? look.text : look.border },
  ];

  if (!onPress) return <View style={chipStyle}>{content}</View>;
  return (
    <Pressable
      onPress={onPress}
      style={chipStyle}
      accessibilityRole="radio"
      accessibilityLabel={t(`categories.${category}`)}
      accessibilityState={{ checked: selected }}
    >
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 13,
    borderRadius: radius.pill,
    borderWidth: 1.5,
  },
  label: { fontFamily: fonts.bold, fontSize: 14 },
});
