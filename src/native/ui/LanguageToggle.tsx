import { Pressable, StyleSheet, Text, View } from "react-native";
import { useI18n, type Language } from "../../lib/i18n/I18nContext";
import { colors, fonts, radius } from "../theme";

const LANGUAGES: { code: Language; name: string }[] = [
  { code: "sq", name: "Shqip" },
  { code: "en", name: "English" },
];

export function LanguageToggle() {
  const { language, setLanguage, t } = useI18n();
  return (
    <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel={t("profile.language")}>
      {LANGUAGES.map(({ code, name }) => {
        const active = code === language;
        return (
          <Pressable
            key={code}
            onPress={() => setLanguage(code)}
            style={[styles.option, active && styles.optionActive]}
            accessibilityRole="radio"
            accessibilityLabel={name}
            accessibilityState={{ checked: active }}
          >
            <Text style={[styles.label, active && styles.labelActive]}>{name}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", padding: 4, borderRadius: radius.pill, backgroundColor: colors.card },
  option: { minHeight: 44, justifyContent: "center", paddingHorizontal: 18, borderRadius: radius.pill },
  optionActive: { backgroundColor: colors.forest },
  label: { fontFamily: fonts.bold, fontSize: 14, color: colors.forest },
  labelActive: { color: colors.white },
});
