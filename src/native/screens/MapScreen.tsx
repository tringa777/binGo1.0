import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { getFillLevel, type FillLevel } from "../../lib/binFill";
import { formatDistance } from "../../lib/geo";
import { useI18n } from "../../lib/i18n/I18nContext";
import { FILL_LOOK } from "../fill";
import { BinSheet, binName, describeBin } from "../map/BinSheet";
import { MapCanvas } from "../map/MapCanvas";
import { PRISHTINA, type MapCanvasHandle } from "../map/MapCanvas.types";
import { useBinMap } from "../map/useBinMap";
import { colors, fonts, radius, shadow, text } from "../theme";
import { BinBuddy } from "../ui/BinBuddy";
import { Button } from "../ui/Button";

const LEVELS: FillLevel[] = ["empty", "half", "full", "unknown"];
const WALKING_METERS_PER_MINUTE = 80;

export function MapScreen() {
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  const map = useBinMap();
  const canvas = useRef<MapCanvasHandle | null>(null);
  const [hidden, setHidden] = useState<FillLevel[]>([]);
  const [placing, setPlacing] = useState(false);

  const { route, location, selectedBin } = map;

  const routePoints = route?.points;
  useEffect(() => {
    if (routePoints && routePoints.length > 1) canvas.current?.fit(routePoints);
    // `loading` matters: a route can be ready before there is a map to move.
  }, [routePoints, map.loading]);

  if (map.loading) {
    return (
      <View style={styles.loading}>
        <BinBuddy size={120} />
        <ActivityIndicator size="large" color={colors.leaf} />
      </View>
    );
  }

  const counts: Record<FillLevel, number> = { empty: 0, half: 0, full: 0, unknown: 0 };
  for (const bin of map.bins) counts[getFillLevel(bin)] += 1;

  // The bin you are looking at or walking to stays visible whatever the filter.
  const visibleBins = map.bins.filter(
    (bin) =>
      !hidden.includes(getFillLevel(bin)) || bin.id === selectedBin?.id || bin.id === route?.destination.id,
  );

  const toggleLevel = (level: FillLevel) =>
    setHidden((levels) => (levels.includes(level) ? levels.filter((item) => item !== level) : [...levels, level]));

  const routeSummary = () => {
    if (!location) return t("map.waitingForLocation");
    if (!route || route.distanceMeters === null) return t("map.calculatingRoute");
    return t("map.walkSummary", {
      distance: formatDistance(route.distanceMeters),
      minutes: Math.max(1, Math.round(route.distanceMeters / WALKING_METERS_PER_MINUTE)),
    });
  };

  return (
    <View style={styles.screen}>
      <MapCanvas
        ref={canvas}
        bins={visibleBins}
        selectedId={selectedBin?.id ?? route?.destination.id ?? null}
        location={location}
        initialCenter={location ?? PRISHTINA}
        route={route?.points ?? []}
        describeBin={(bin) => describeBin(bin, t)}
        onSelectBin={(bin) => {
          setPlacing(false);
          map.select(bin);
        }}
        onPickPoint={
          placing
            ? (point) => {
                setPlacing(false);
                void map.addBin(point, "manual");
              }
            : null
        }
      />

      <View style={[styles.top, { paddingTop: insets.top + 10 }]} pointerEvents="box-none">
        <View style={styles.titleCard}>
          <View style={styles.flex}>
            <Text style={text.heading} accessibilityRole="header">
              {t("map.title")}
            </Text>
            <Text style={text.small}>
              {map.connection === "reconnecting"
                ? t("map.reconnecting")
                : t("map.subtitle", { count: map.bins.length })}
            </Text>
          </View>
          <BinBuddy size={44} />
        </View>

        <View style={styles.chips}>
          {LEVELS.map((level) => {
            const on = !hidden.includes(level);
            return (
              <Pressable
                key={level}
                onPress={() => toggleLevel(level)}
                accessibilityRole="switch"
                accessibilityState={{ checked: on }}
                accessibilityLabel={`${t(FILL_LOOK[level].label)}, ${counts[level]}`}
                accessibilityHint={t("map.filterHint")}
                style={[styles.chip, !on && styles.chipOff]}
              >
                <View style={[styles.chipDot, { backgroundColor: FILL_LOOK[level].color }]} />
                <Text style={[styles.chipText, !on && styles.chipTextOff]}>
                  {t(FILL_LOOK[level].label)} {counts[level]}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {map.message && !selectedBin ? (
          <Pressable
            style={styles.message}
            onPress={() => map.setMessage(null)}
            accessibilityRole="button"
            accessibilityHint={t("common.close")}
            accessibilityLiveRegion="polite"
          >
            <Text style={[text.strong, styles.flex, { color: colors.sunInk }]}>{map.message}</Text>
            <Ionicons name="close" size={18} color={colors.sunInk} />
          </Pressable>
        ) : null}
      </View>

      <View style={styles.bottom} pointerEvents="box-none">
        {!placing ? (
          <View style={styles.tools} pointerEvents="box-none">
            <Pressable
              style={styles.tool}
              onPress={() => setPlacing(true)}
              disabled={map.saving}
              accessibilityRole="button"
              accessibilityLabel={t("map.addBin")}
            >
              <Ionicons name="add" size={26} color={colors.forest} />
            </Pressable>
            <Pressable
              style={styles.tool}
              onPress={() =>
                location ? canvas.current?.focus(location) : map.explainNoLocation()
              }
              accessibilityRole="button"
              accessibilityLabel={t("map.recenter")}
            >
              <Ionicons name="locate" size={24} color={colors.forest} />
            </Pressable>
          </View>
        ) : null}

        {placing ? (
          <View style={styles.panel}>
            <Text style={text.heading}>{t("map.addTitle")}</Text>
            <Text style={text.body}>{t("map.addHint")}</Text>
            <View style={styles.actions}>
              <Button style={styles.flex} variant="quiet" label={t("common.cancel")} onPress={() => setPlacing(false)} />
              <Button
                style={styles.flex}
                icon="locate"
                label={t("map.addHere")}
                disabled={!location}
                onPress={() => {
                  if (!location) return;
                  setPlacing(false);
                  void map.addBin(location, "current");
                }}
              />
            </View>
          </View>
        ) : route ? (
          <View style={styles.panel}>
            <View style={styles.routeHead}>
              <View style={styles.flex}>
                <Text style={text.heading} numberOfLines={2}>
                  {t("map.routeTo", { name: binName(route.destination, t) })}
                </Text>
                <Text style={text.body} accessibilityLiveRegion="polite">
                  {routeSummary()}
                </Text>
              </View>
              <Pressable
                style={styles.closeRoute}
                onPress={map.clearRoute}
                accessibilityRole="button"
                accessibilityLabel={t("map.closeRoute")}
              >
                <Ionicons name="close" size={22} color={colors.ink} />
              </Pressable>
            </View>
            <Button
              variant="quiet"
              icon="information-circle"
              label={t("map.details")}
              onPress={() => map.select(route.destination)}
            />
          </View>
        ) : (
          <Button label={t("map.findBin")} icon="navigate" onPress={() => map.routeToBestBin()} />
        )}
      </View>

      {selectedBin ? (
        <BinSheet
          key={selectedBin.id}
          bin={selectedBin}
          reports={map.reports}
          message={map.message}
          saving={map.saving}
          onClose={map.deselect}
          onReport={(status) => void map.report(selectedBin, status)}
          onDeposit={(items) => map.deposit(selectedBin, items)}
          onDirections={() => {
            map.deselect();
            void map.routeTo(selectedBin);
          }}
          onFindAnother={() => {
            map.deselect();
            map.routeToBestBin(selectedBin.id);
          }}
          onRemove={() => void map.removeBin(selectedBin)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  screen: { flex: 1, backgroundColor: colors.skySoft },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", gap: 20, backgroundColor: colors.paper },
  top: { position: "absolute", top: 0, left: 0, right: 0, gap: 10 },
  titleCard: {
    ...shadow,
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: 14,
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: radius.medium,
    backgroundColor: colors.card,
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, paddingHorizontal: 14, paddingBottom: 6 },
  chip: {
    ...shadow,
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    borderRadius: radius.pill,
    backgroundColor: colors.card,
  },
  chipOff: { backgroundColor: "#E6E0D0" },
  chipDot: { width: 12, height: 12, borderRadius: 6 },
  chipText: { fontFamily: fonts.bold, fontSize: 13, color: colors.ink },
  chipTextOff: { color: colors.muted, textDecorationLine: "line-through" },
  message: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginHorizontal: 14,
    padding: 14,
    borderRadius: radius.small,
    backgroundColor: colors.sunSoft,
  },
  bottom: { position: "absolute", left: 14, right: 14, bottom: 24, gap: 12 },
  tools: { alignItems: "flex-end", gap: 10 },
  tool: {
    ...shadow,
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.card,
  },
  panel: { ...shadow, gap: 12, padding: 16, borderRadius: radius.medium, backgroundColor: colors.card },
  actions: { flexDirection: "row", gap: 10 },
  routeHead: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  closeRoute: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.paper,
  },
});
