import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as Location from "expo-location";
import { router } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../../lib/AuthContext";
import { pickBestBin } from "../../lib/binFill";
import { loadBins } from "../../lib/bins";
import { useI18n } from "../../lib/i18n/I18nContext";
import { setActiveRoute } from "../../lib/route";
import { classifyTrashPhotoWithModel, type Classification } from "../../lib/trashClassifierApi";
import { CATEGORIES, saveCaptureRecord, type TrashCategory } from "../../lib/trashStats";
import { colors, fonts, radius, shadow, text } from "../theme";
import { BinBuddy } from "../ui/BinBuddy";
import { Button } from "../ui/Button";
import { CategoryChip } from "../ui/CategoryChip";
import { Hills } from "../ui/Hills";

/** The classifier works at 224 px, so a smaller file costs no accuracy. */
const PHOTO_QUALITY = 0.5;

/** Leaves the closest bin with room for the map screen to pick up. */
async function planRouteToBin(): Promise<void> {
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== "granted") return;
  const [bins, position] = await Promise.all([
    loadBins(),
    Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
  ]);
  const destination = pickBestBin(bins, position.coords);
  if (destination) await setActiveRoute({ destination, createdAt: Date.now() });
}

export function ReportScreen() {
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  const { userKey } = useAuth();
  const [, requestPermission] = useCameraPermissions();
  const [cameraOpen, setCameraOpen] = useState(false);
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [guess, setGuess] = useState<Classification | null>(null);
  const [category, setCategory] = useState<TrashCategory | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const cameraRef = useRef<CameraView | null>(null);
  // Bumped whenever the user moves on, so a late answer can't show up on the next photo.
  const attempt = useRef(0);

  useEffect(
    () => () => {
      attempt.current += 1;
    },
    [],
  );

  const reset = () => {
    attempt.current += 1;
    setPhotoUri(null);
    setGuess(null);
    setCategory(null);
    setFailed(false);
    setBusy(false);
  };

  const openCamera = async () => {
    const { granted } = await requestPermission();
    if (!granted) {
      Alert.alert(t("report.permissionDenied"), t("report.cameraPermissionRequired"));
      return;
    }
    reset();
    setCameraOpen(true);
  };

  const takePhoto = async () => {
    if (!cameraRef.current || busy) return;
    const current = ++attempt.current;
    setBusy(true);
    setFailed(false);
    try {
      const photo = await cameraRef.current.takePictureAsync({ quality: PHOTO_QUALITY, base64: true });
      if (attempt.current !== current) return;
      setPhotoUri(photo.uri);

      const dataUrl = photo.base64?.startsWith("data:") ? photo.base64 : `data:image/jpeg;base64,${photo.base64}`;
      const result = await classifyTrashPhotoWithModel(photo.uri, dataUrl);
      if (attempt.current !== current) return;
      setGuess(result);
      setCategory(result.category);
    } catch (err) {
      console.error("Capture failed:", err);
      if (attempt.current !== current) return;
      setPhotoUri(null);
      setFailed(true);
    }
    setBusy(false);
  };

  const confirm = async () => {
    if (!photoUri || !category || !guess || busy) return;
    const current = attempt.current;
    setBusy(true);
    try {
      const confidence = category === guess.category ? guess.confidence : 1;
      await saveCaptureRecord(photoUri, category, confidence, userKey);
      await planRouteToBin().catch((err) => console.warn("No route planned:", err));
    } catch (err) {
      console.error("Saving the capture failed:", err);
    }
    if (attempt.current !== current) return;
    reset();
    setCameraOpen(false);
    router.push("/(tabs)/map");
  };

  const guessTitle = () => {
    if (!guess?.category) return t("report.cannotTell");
    const name = t(`categories.${guess.category}`).toLowerCase();
    return t(guess.isConfident ? "report.looksLike" : "report.notSure", { category: name });
  };

  if (cameraOpen) {
    return (
      <View style={styles.camera}>
        {photoUri ? (
          <Image source={{ uri: photoUri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
        ) : (
          <CameraView style={StyleSheet.absoluteFill} ref={cameraRef} facing="back" />
        )}

        <Pressable
          style={[styles.close, { top: insets.top + 12 }]}
          onPress={() => {
            reset();
            setCameraOpen(false);
          }}
          accessibilityRole="button"
          accessibilityLabel={t("common.close")}
        >
          <Ionicons name="close" size={26} color={colors.white} />
        </Pressable>

        {!photoUri ? (
          <>
            <View style={styles.frameArea} pointerEvents="none">
              <View style={styles.frame} />
              <Text style={styles.aim}>{failed ? t("report.couldNotCapture") : t("report.aim")}</Text>
            </View>
            <Pressable
              style={[styles.shutter, busy && styles.faded]}
              onPress={takePhoto}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={t("report.takePhoto")}
            >
              <View style={styles.shutterInner} />
            </Pressable>
          </>
        ) : (
          <View style={styles.result} accessibilityLiveRegion="polite">
            {!guess ? (
              <View style={styles.thinking}>
                <BinBuddy size={76} mood="okay" />
                <Text style={text.heading}>{t("report.analyzing")}</Text>
                <ActivityIndicator color={colors.leaf} />
              </View>
            ) : (
              <ScrollView contentContainerStyle={styles.resultContent} showsVerticalScrollIndicator={false}>
                <View style={styles.guessRow}>
                  <BinBuddy size={64} mood={guess.isConfident ? "happy" : "okay"} />
                  <View style={styles.flex}>
                    <Text style={text.heading}>{guessTitle()}</Text>
                    <Text style={text.small}>
                      {guess.category
                        ? `${t("report.percentSure", { percent: Math.round(guess.confidence * 100) })}. ${t("report.correctHint")}`
                        : t("report.cannotTellHint")}
                    </Text>
                  </View>
                </View>
                <View style={styles.chips} accessibilityRole="radiogroup">
                  {CATEGORIES.map((option) => (
                    <CategoryChip
                      key={option}
                      category={option}
                      selected={option === category}
                      onPress={() => setCategory(option)}
                    />
                  ))}
                </View>
                <Button
                  label={t("report.confirm")}
                  icon="navigate"
                  onPress={confirm}
                  loading={busy}
                  disabled={!category}
                />
                <Button label={t("report.retake")} icon="camera-reverse" variant="quiet" onPress={reset} />
              </ScrollView>
            )}
          </View>
        )}
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={text.title} accessibilityRole="header">
          {t("report.title")}
        </Text>
        <Text style={text.body}>{t("report.subtitle")}</Text>

        <View style={styles.scene}>
          <Hills height={110} sun />
          <BinBuddy size={150} />
        </View>
        <Button label={t("report.openCamera")} icon="camera" onPress={openCamera} />

        <View style={styles.card}>
          <Text style={text.heading}>{t("report.kindsTitle")}</Text>
          <View style={styles.chips}>
            {CATEGORIES.map((option) => (
              <CategoryChip key={option} category={option} />
            ))}
          </View>
        </View>

        <View style={styles.card}>
          <Text style={text.heading}>{t("report.tipsTitle")}</Text>
          {([
            ["scan", "report.tip1"],
            ["sunny", "report.tip2"],
            ["hand-left", "report.tip3"],
          ] as const).map(([icon, key]) => (
            <View key={key} style={styles.tip}>
              <View style={styles.tipIcon}>
                <Ionicons name={icon} size={18} color={colors.sunInk} />
              </View>
              <Text style={[text.body, styles.flex]}>{t(key)}</Text>
            </View>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  faded: { opacity: 0.5 },
  safe: { flex: 1, backgroundColor: colors.paper },
  content: { padding: 20, paddingBottom: 40, gap: 16, width: "100%", maxWidth: 640, alignSelf: "center" },
  scene: {
    alignItems: "center",
    paddingTop: 20,
    paddingBottom: 14,
    borderRadius: radius.large,
    backgroundColor: colors.skySoft,
    overflow: "hidden",
  },
  card: { ...shadow, gap: 12, padding: 18, borderRadius: radius.medium, backgroundColor: colors.card },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tip: { flexDirection: "row", alignItems: "center", gap: 12 },
  tipIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.sunSoft,
  },
  camera: { flex: 1, backgroundColor: colors.ink, justifyContent: "flex-end" },
  close: {
    position: "absolute",
    right: 16,
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(23,53,42,0.7)",
    zIndex: 2,
  },
  frameArea: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", gap: 16 },
  frame: { width: "72%", maxWidth: 340, aspectRatio: 1, borderRadius: 36, borderWidth: 4, borderColor: colors.sun },
  aim: {
    fontFamily: fonts.bold,
    fontSize: 15,
    color: colors.white,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: radius.pill,
    overflow: "hidden",
    backgroundColor: "rgba(23,53,42,0.75)",
  },
  shutter: {
    alignSelf: "center",
    marginBottom: 36,
    width: 82,
    height: 82,
    borderRadius: 41,
    borderWidth: 5,
    borderColor: colors.white,
    alignItems: "center",
    justifyContent: "center",
  },
  shutterInner: { width: 62, height: 62, borderRadius: 31, backgroundColor: colors.sun },
  result: {
    maxHeight: "72%",
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
    borderTopLeftRadius: radius.large,
    borderTopRightRadius: radius.large,
    backgroundColor: colors.paper,
  },
  resultContent: { padding: 18, gap: 14 },
  thinking: { alignItems: "center", gap: 10, padding: 24 },
  guessRow: { flexDirection: "row", alignItems: "center", gap: 12 },
});
