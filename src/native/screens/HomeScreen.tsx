import { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAuth } from "../../lib/AuthContext";
import { useI18n } from "../../lib/i18n/I18nContext";
import { fetchUserEcoXpFromDb, getCaptureStats } from "../../lib/trashStats";
import { colors, fonts, radius, shadow, text } from "../theme";
import { BinBuddy } from "../ui/BinBuddy";
import { Hills } from "../ui/Hills";
import { ProgressBar } from "../ui/ProgressBar";
import { Wordmark } from "../ui/Wordmark";

const XP_PER_LEVEL = 5000;
const TIPS = ["home.tip1", "home.tip2", "home.tip3", "home.tip4", "home.tip5"] as const;
const DAY_MS = 86_400_000;

export function HomeScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const { user, displayName, userKey } = useAuth();
  const [stats, setStats] = useState({ xp: 0, streak: 0, total: 0, today: 0 });
  const [tip] = useState(() => TIPS[Math.floor(Date.now() / DAY_MS) % TIPS.length]);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      (async () => {
        const dbXp = user ? await fetchUserEcoXpFromDb(user.id) : 0;
        const captures = await getCaptureStats(userKey, dbXp);
        if (cancelled) return;
        setStats({
          xp: captures.totalPoints,
          streak: captures.streak,
          total: captures.total,
          today: captures.todayCount,
        });
      })();
      return () => {
        cancelled = true;
      };
    }, [userKey, user]),
  );

  const level = Math.floor(stats.xp / XP_PER_LEVEL) + 1;
  const xpIntoLevel = stats.xp % XP_PER_LEVEL;
  const nextLevelText = t("home.toNextLevel", {
    count: (XP_PER_LEVEL - xpIntoLevel).toLocaleString(),
    level: level + 1,
  });

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <Wordmark size={32} />
          <Pressable
            style={styles.avatar}
            onPress={() => router.push("/(tabs)/profile")}
            accessibilityRole="button"
            accessibilityLabel={t("home.openProfile")}
          >
            <Text style={styles.avatarText}>{displayName.charAt(0).toUpperCase()}</Text>
          </Pressable>
        </View>

        <View style={styles.hero}>
          <Hills height={96} sun />
          <View style={styles.heroTop}>
            <View style={styles.flex}>
              <Text style={text.title} accessibilityRole="header">
                {user ? t("home.greeting", { name: displayName }) : t("home.greetingGuest")}
              </Text>
              <Text style={styles.xp}>{stats.xp.toLocaleString()} EcoXP</Text>
            </View>
            <BinBuddy size={112} />
          </View>
          <View style={styles.levelCard}>
            <Text style={text.strong}>{t("home.levelBadge", { level })}</Text>
            <ProgressBar percent={(xpIntoLevel / XP_PER_LEVEL) * 100} color={colors.sun} track={colors.sunSoft} label={nextLevelText} />
            <Text style={text.small}>{nextLevelText}</Text>
          </View>
        </View>

        <Pressable
          style={({ pressed }) => [styles.scan, pressed && styles.pressed]}
          onPress={() => router.push("/(tabs)/report")}
          accessibilityRole="button"
        >
          <View style={styles.scanIcon}>
            <Ionicons name="camera" size={30} color={colors.ink} />
          </View>
          <View style={styles.flex}>
            <Text style={[text.heading, { color: colors.white }]}>{t("home.scanTitle")}</Text>
            <Text style={[text.body, { color: "#DDEEDD" }]}>{t("home.scanText")}</Text>
          </View>
          <Ionicons name="chevron-forward" size={22} color={colors.white} />
        </Pressable>

        <View style={styles.pair}>
          <Pressable
            style={({ pressed }) => [styles.tile, { backgroundColor: colors.skySoft }, pressed && styles.pressed]}
            onPress={() => router.push("/(tabs)/map")}
            accessibilityRole="button"
          >
            <Ionicons name="map" size={28} color={colors.skyInk} />
            <Text style={text.heading}>{t("home.mapTitle")}</Text>
            <Text style={[text.small, { color: colors.skyInk }]}>{t("home.mapText")}</Text>
          </Pressable>
          <Pressable
            style={({ pressed }) => [styles.tile, { backgroundColor: colors.grapeSoft }, pressed && styles.pressed]}
            onPress={() => router.push("/(tabs)/missions")}
            accessibilityRole="button"
          >
            <Ionicons name="trophy" size={28} color={colors.grapeInk} />
            <Text style={text.heading}>{t("home.missionsTitle")}</Text>
            <Text style={[text.small, { color: colors.grapeInk }]}>{t("home.missionsText")}</Text>
          </Pressable>
        </View>

        <View style={styles.stats}>
          {([
            ["flame", colors.coral, stats.streak, "home.streak"],
            ["checkmark-circle", colors.leafBright, stats.total, "home.scans"],
            ["today", colors.sky, stats.today, "home.today"],
          ] as const).map(([icon, color, value, label]) => (
            <View key={label} style={styles.stat} accessible accessibilityLabel={`${t(label)}: ${value}`}>
              <Ionicons name={icon} size={22} color={color} />
              <Text style={styles.statValue}>{value}</Text>
              <Text style={styles.statLabel}>{t(label)}</Text>
            </View>
          ))}
        </View>

        <View style={styles.tip}>
          <Ionicons name="bulb" size={26} color={colors.sunInk} />
          <View style={styles.flex}>
            <Text style={[text.strong, { color: colors.sunInk }]}>{t("home.tipTitle")}</Text>
            <Text style={[text.body, { color: colors.ink }]}>{t(tip)}</Text>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { transform: [{ scale: 0.98 }] },
  safe: { flex: 1, backgroundColor: colors.paper },
  content: { padding: 20, paddingTop: 10, paddingBottom: 40, gap: 14, width: "100%", maxWidth: 640, alignSelf: "center" },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.sun,
  },
  avatarText: { fontFamily: fonts.display, fontSize: 20, color: colors.ink },
  hero: { padding: 16, gap: 12, borderRadius: radius.large, backgroundColor: colors.skySoft, overflow: "hidden" },
  heroTop: { flexDirection: "row", alignItems: "center", gap: 8 },
  xp: { fontFamily: fonts.bold, fontSize: 17, lineHeight: 24, color: colors.leaf },
  levelCard: { gap: 6, padding: 14, borderRadius: radius.medium, backgroundColor: colors.card },
  scan: {
    ...shadow,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    padding: 18,
    borderRadius: radius.large,
    backgroundColor: colors.forest,
  },
  scanIcon: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.sun,
  },
  pair: { flexDirection: "row", gap: 14 },
  tile: { flex: 1, gap: 4, padding: 16, borderRadius: radius.medium },
  stats: { ...shadow, flexDirection: "row", paddingVertical: 14, borderRadius: radius.medium, backgroundColor: colors.card },
  stat: { flex: 1, alignItems: "center", gap: 2, paddingHorizontal: 6 },
  statValue: { fontFamily: fonts.display, fontSize: 24, lineHeight: 30, color: colors.ink },
  statLabel: { ...text.small, textAlign: "center" },
  tip: { flexDirection: "row", gap: 12, padding: 16, borderRadius: radius.medium, backgroundColor: colors.sunSoft },
});
