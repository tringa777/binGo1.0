import { useState } from "react";
import { ActivityIndicator, Alert, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { getFillLevel, getFillPercent, getRoomFor, type FillLevel } from "../../lib/binFill";
import { MAX_DEPOSIT_ITEMS, type BinMarker, type BinReport, type BinReportStatus } from "../../lib/bins";
import { useI18n, type TranslationKey } from "../../lib/i18n/I18nContext";
import { FILL_LOOK } from "../fill";
import { colors, fonts, radius, text } from "../theme";
import { BinBuddy, type BuddyMood } from "../ui/BinBuddy";
import { Button } from "../ui/Button";
import { ProgressBar } from "../ui/ProgressBar";

type Translate = ReturnType<typeof useI18n>["t"];

const MOODS: Record<FillLevel, BuddyMood> = { empty: "happy", half: "okay", full: "full", unknown: "okay" };

const LEVEL_REPORTS: { status: BinReportStatus; level: FillLevel; label: TranslationKey }[] = [
  { status: "clean", level: "empty", label: "map.reportEmpty" },
  { status: "half", level: "half", label: "map.reportHalf" },
  { status: "full", level: "full", label: "map.reportFull" },
];

const REPORT_LOOK: Record<BinReportStatus, { label: TranslationKey; color: string }> = {
  clean: { label: "map.reportEmpty", color: FILL_LOOK.empty.color },
  half: { label: "map.reportHalf", color: FILL_LOOK.half.color },
  full: { label: "map.reportFull", color: FILL_LOOK.full.color },
  damaged: { label: "map.damaged", color: colors.ink },
};

function binKindKey(bin: BinMarker): TranslationKey {
  if (bin.kind === "container") return "map.kindContainer";
  if (bin.kind === "bus_stop") return "map.kindBusStop";
  return bin.isOfficial ? "map.kindBasket" : "map.kindAdded";
}

export function binName(bin: BinMarker, t: Translate): string {
  return bin.name ?? t(binKindKey(bin));
}

/** One sentence for screen readers and pin tooltips. */
export function describeBin(bin: BinMarker, t: Translate): string {
  const parts = [binName(bin, t), t(FILL_LOOK[getFillLevel(bin)].label)];
  if (bin.currentStatus === "damaged") parts.push(t("map.damaged"));
  return parts.join(", ");
}

function confirmRemoval(t: Translate, onConfirm: () => void) {
  // Alert.alert() does nothing on react-native-web.
  if (Platform.OS === "web") {
    if (window.confirm(`${t("map.removeBinTitle")}\n${t("map.removeBinMessage")}`)) onConfirm();
    return;
  }
  Alert.alert(t("map.removeBinTitle"), t("map.removeBinMessage"), [
    { text: t("common.cancel"), style: "cancel" },
    { text: t("common.remove"), style: "destructive", onPress: onConfirm },
  ]);
}

/** "22.12, 14:05". Written out because many browsers have no Albanian date format. */
function formatTime(iso: string): string {
  const date = new Date(iso);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getDate()}.${date.getMonth() + 1}, ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

type BinSheetProps = {
  bin: BinMarker;
  /** null while loading. */
  reports: BinReport[] | null;
  message: string | null;
  saving: boolean;
  onClose: () => void;
  onReport: (status: BinReportStatus) => void;
  onDeposit: (items: number) => Promise<boolean>;
  onDirections: () => void;
  onFindAnother: () => void;
  onRemove: () => void;
};

export function BinSheet({
  bin,
  reports,
  message,
  saving,
  onClose,
  onReport,
  onDeposit,
  onDirections,
  onFindAnother,
  onRemove,
}: BinSheetProps) {
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  const [items, setItems] = useState(1);
  const [thanked, setThanked] = useState(false);

  const level = getFillLevel(bin);
  const percent = getFillPercent(bin);
  const look = FILL_LOOK[level];
  const room = getRoomFor(bin);

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={t("common.close")} />
        <View style={styles.sheet} accessibilityViewIsModal>
          <ScrollView
            contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
            showsVerticalScrollIndicator={false}
          >
            <View style={[styles.hero, { backgroundColor: look.soft }]}>
              <BinBuddy size={92} body={look.color} shade={look.ink} mood={MOODS[level]} />
              <View style={styles.heroText}>
                <Text style={text.heading} accessibilityRole="header">
                  {binName(bin, t)}
                </Text>
                {bin.name ? <Text style={text.small}>{t(binKindKey(bin))}</Text> : null}
                <Text style={[styles.level, { color: look.ink }]}>
                  {percent === null ? t("map.nobodyReported") : t("map.percentFull", { percent })}
                </Text>
                {percent !== null && bin.fillUpdatedAt ? (
                  <Text style={text.small}>{t("map.updatedAt", { time: formatTime(bin.fillUpdatedAt) })}</Text>
                ) : null}
              </View>
              <Pressable
                onPress={onClose}
                style={styles.close}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={t("common.close")}
              >
                <Ionicons name="close" size={22} color={colors.ink} />
              </Pressable>
            </View>

            {percent !== null ? (
              <ProgressBar
                percent={percent}
                color={look.color}
                track={look.soft}
                label={t("map.percentFull", { percent })}
              />
            ) : null}

            {bin.currentStatus === "damaged" ? (
              <View style={[styles.notice, styles.noticeDark]}>
                <Ionicons name="warning" size={18} color={colors.sun} />
                <Text style={[text.strong, { color: colors.white }]}>{t("map.damaged")}</Text>
              </View>
            ) : null}

            <View>
              <Text style={text.strong}>
                {level === "full"
                  ? t("map.fullWarning")
                  : t(percent === null ? "map.roomWhenEmpty" : "map.roomFor", {
                      bottles: room.bottles,
                      cans: room.cans,
                    })}
              </Text>
              <Text style={text.small}>{t("map.estimateNote", { liters: room.capacityLiters })}</Text>
            </View>

            {level === "full" ? (
              <Button label={t("map.tryAnother")} icon="search" onPress={onFindAnother} />
            ) : (
              <Button label={t("map.directions")} icon="walk" onPress={onDirections} />
            )}

            <Text style={styles.section}>{t("map.howFull")}</Text>
            <View style={styles.row}>
              {LEVEL_REPORTS.map((option) => {
                const optionLook = FILL_LOOK[option.level];
                const active = level === option.level;
                return (
                  <Pressable
                    key={option.status}
                    onPress={() => onReport(option.status)}
                    disabled={saving}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active, disabled: saving }}
                    style={[
                      styles.levelButton,
                      { backgroundColor: optionLook.soft, borderColor: active ? optionLook.ink : optionLook.color },
                      active && styles.levelButtonActive,
                      saving && styles.faded,
                    ]}
                  >
                    <BinBuddy size={44} body={optionLook.color} shade={optionLook.ink} mood={MOODS[option.level]} />
                    <Text style={[styles.levelLabel, { color: optionLook.ink }]}>{t(option.label)}</Text>
                  </Pressable>
                );
              })}
            </View>
            {bin.currentStatus !== "damaged" ? (
              <Button
                label={t("map.reportDamaged")}
                icon="construct"
                variant="quiet"
                disabled={saving}
                onPress={() => onReport("damaged")}
              />
            ) : null}

            <Text style={styles.section}>{t("map.threwTitle")}</Text>
            <View style={styles.row}>
              <Pressable
                style={styles.step}
                onPress={() => setItems((count) => Math.max(1, count - 1))}
                accessibilityRole="button"
                accessibilityLabel={t("map.fewer")}
              >
                <Ionicons name="remove" size={24} color={colors.forest} />
              </Pressable>
              <Button
                style={styles.flex}
                variant="sun"
                label={t("map.threwButton", { count: items })}
                disabled={saving}
                onPress={async () => setThanked(await onDeposit(items))}
              />
              <Pressable
                style={styles.step}
                onPress={() => setItems((count) => Math.min(MAX_DEPOSIT_ITEMS, count + 1))}
                accessibilityRole="button"
                accessibilityLabel={t("map.more")}
              >
                <Ionicons name="add" size={24} color={colors.forest} />
              </Pressable>
            </View>
            {thanked ? (
              <Text style={[text.small, { color: colors.leaf }]} accessibilityLiveRegion="polite">
                {t("map.threwThanks")}
              </Text>
            ) : null}

            <Text style={styles.section}>{t("map.recentReports")}</Text>
            {reports === null ? (
              <ActivityIndicator color={colors.leaf} />
            ) : reports.length === 0 ? (
              <Text style={text.body}>{t("map.noReportsYet")}</Text>
            ) : (
              reports.slice(0, 5).map((report) => (
                <View key={report.id} style={styles.report}>
                  <View style={[styles.dot, { backgroundColor: REPORT_LOOK[report.status].color }]} />
                  <Text style={[text.strong, styles.flex]}>{t(REPORT_LOOK[report.status].label)}</Text>
                  <Text style={text.small}>{formatTime(report.createdAt)}</Text>
                </View>
              ))
            )}

            {bin.isOfficial ? (
              <View style={styles.locked}>
                <Ionicons name="lock-closed" size={14} color={colors.muted} />
                <Text style={text.small}>{t("map.locked")}</Text>
              </View>
            ) : (
              <Button
                label={t("map.removeBin")}
                icon="trash"
                variant="danger"
                disabled={saving}
                onPress={() => confirmRemoval(t, onRemove)}
              />
            )}
          </ScrollView>
          {/* Outside the scroll view, so it is seen from whichever button caused it. */}
          {message ? (
            <View
              style={[styles.notice, styles.noticeError, { margin: 16, marginBottom: insets.bottom + 16 }]}
              accessibilityLiveRegion="polite"
            >
              <Ionicons name="alert-circle" size={18} color={colors.danger} />
              <Text style={[text.small, styles.flex, { color: colors.danger }]}>{message}</Text>
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  overlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(23,53,42,0.45)" },
  sheet: {
    maxHeight: "86%",
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
    backgroundColor: colors.paper,
    borderTopLeftRadius: radius.large,
    borderTopRightRadius: radius.large,
    overflow: "hidden",
  },
  content: { padding: 16, gap: 14 },
  hero: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: radius.medium },
  heroText: { flex: 1, gap: 2, paddingRight: 28 },
  level: { fontFamily: fonts.bold, fontSize: 16, lineHeight: 22, marginTop: 4 },
  close: {
    position: "absolute",
    top: 10,
    right: 10,
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.card,
  },
  notice: { flexDirection: "row", alignItems: "center", gap: 8, padding: 12, borderRadius: radius.small },
  noticeDark: { backgroundColor: colors.ink },
  noticeError: { backgroundColor: colors.dangerSoft },
  section: { ...text.heading, fontSize: 18, marginTop: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  levelButton: {
    flex: 1,
    alignItems: "center",
    gap: 4,
    paddingVertical: 10,
    borderRadius: radius.medium,
    borderWidth: 2,
  },
  levelButtonActive: { borderWidth: 3 },
  levelLabel: { fontFamily: fonts.bold, fontSize: 15 },
  faded: { opacity: 0.6 },
  step: {
    width: 52,
    height: 52,
    borderRadius: radius.medium,
    borderWidth: 1.5,
    borderColor: colors.line,
    backgroundColor: colors.card,
    alignItems: "center",
    justifyContent: "center",
  },
  report: { flexDirection: "row", alignItems: "center", gap: 10 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  locked: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, marginTop: 4 },
});
