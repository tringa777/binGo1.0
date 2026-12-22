import { ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useI18n } from "../../lib/i18n/I18nContext";
import { colors, text } from "../theme";
import { BuddyShow } from "../ui/BuddyShow";
import { Button } from "../ui/Button";
import { Hills } from "../ui/Hills";
import { LanguageToggle } from "../ui/LanguageToggle";
import { Wordmark } from "../ui/Wordmark";

export function WelcomeScreen() {
  const insets = useSafeAreaInsets();
  const { t } = useI18n();

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 28 }]}
      >
        <LanguageToggle />
        <Wordmark size={64} />
        <View style={styles.scene}>
          <Hills height={150} sun />
          <BuddyShow size={210} />
        </View>
        <View style={styles.words}>
          <Text style={[text.title, styles.centered]}>{t("welcome.tagline")}</Text>
          <Text style={[text.body, styles.centered]}>{t("welcome.intro")}</Text>
        </View>
        <View style={styles.actions}>
          <Button label={t("welcome.getStarted")} icon="leaf" onPress={() => router.push("/register")} />
          <Button label={t("welcome.haveAccount")} variant="quiet" onPress={() => router.push("/(tabs)/profile")} />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  content: { flexGrow: 1, alignItems: "center", justifyContent: "space-between", gap: 18 },
  scene: {
    width: "100%",
    alignItems: "center",
    paddingTop: 70,
    paddingBottom: 22,
    backgroundColor: colors.skySoft,
    overflow: "hidden",
  },
  words: { gap: 8, paddingHorizontal: 28, maxWidth: 460 },
  centered: { textAlign: "center" },
  actions: { width: "100%", maxWidth: 420, gap: 10, paddingHorizontal: 24 },
});
