import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Animated,
  Image,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, useFocusEffect } from "expo-router";
import * as Linking from "expo-linking";
import {
  checkSupabaseReachable,
  getSupabaseConfigIssue,
  supabase,
} from "../../lib/supabase";
import { authErrorText } from "../../lib/authErrors";
import { useAuth } from "../../lib/AuthContext";
import { fetchUserEcoXpFromDb, getCaptureStats } from "../../lib/trashStats";
import { colors, fonts, shadow } from "../theme";
import { BinBuddy } from "../ui/BinBuddy";
import { LanguageToggle } from "../ui/LanguageToggle";
import { ProgressBar } from "../ui/ProgressBar";
import { useI18n } from "../../lib/i18n/I18nContext";

const XP_PER_LEVEL = 5000;

export function ProfileScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const { user, isAuthenticated, isGuest, displayName, userKey, continueAsGuest, signOut } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [authMessage, setAuthMessage] = useState<string | null>(null);
  const [needsEmailConfirmation, setNeedsEmailConfirmation] = useState(false);
  const [resendStatus, setResendStatus] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const [forgotPasswordMode, setForgotPasswordMode] = useState(false);
  const [forgotPasswordStatus, setForgotPasswordStatus] = useState<string | null>(null);
  const [sendingResetEmail, setSendingResetEmail] = useState(false);
  const [pastedResetCode, setPastedResetCode] = useState("");
  const [pasteCodeError, setPasteCodeError] = useState<string | null>(null);
  const [redeemingPastedCode, setRedeemingPastedCode] = useState(false);
  const [codeVerified, setCodeVerified] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [newPasswordError, setNewPasswordError] = useState<string | null>(null);
  const [settingNewPassword, setSettingNewPassword] = useState(false);
  const [newPasswordSuccess, setNewPasswordSuccess] = useState(false);
  const [ecoXp, setEcoXp] = useState(0);
  const [stats, setStats] = useState<Awaited<
    ReturnType<typeof getCaptureStats>
  > | null>(null);
  const pulse = useRef(new Animated.Value(0)).current;

  const userEmail = user?.email ?? "";

  useEffect(() => {
    if (!supabase || !user?.id) {
      setEcoXp(0);
      return;
    }

    let mounted = true;

    (async () => {
      const { data: row } = await supabase
        .from("leaderboard_scores")
        .select("total_points")
        .eq("user_id", user.id)
        .single();

      if (row && mounted) {
        setEcoXp(Number(row.total_points ?? 0));
      }
    })();

    return () => {
      mounted = false;
    };
  }, [user?.id]);

  const handleLogin = async () => {
    setAuthMessage(null);
    setNeedsEmailConfirmation(false);
    setResendStatus(null);

    if (!email.trim() || !password) {
      setAuthMessage(t("profile.emailAndPasswordRequired"));
      return;
    }

    const configIssue = getSupabaseConfigIssue();
    if (configIssue) {
      setAuthMessage(configIssue);
      return;
    }

    if (!supabase) {
      setAuthMessage(t("register.supabaseNotConfiguredFull"));
      return;
    }

    setLoading(true);
    try {
      const reachabilityIssue = await checkSupabaseReachable();
      if (reachabilityIssue) {
        console.warn(reachabilityIssue);
        setAuthMessage(t("register.cannotReachSupabase"));
        return;
      }

      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) {
        const unconfirmed =
          error.code === "email_not_confirmed" ||
          error.message.toLowerCase().includes("email not confirmed");
        setAuthMessage(unconfirmed ? t("register.accountCreatedCheckEmail") : t(authErrorText(error) ?? "profile.loginFailed"));
        setNeedsEmailConfirmation(unconfirmed);
        return;
      }

      setPassword("");
      setAuthMessage(null);
      router.push("/(tabs)/home");
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setAuthMessage(message || t("profile.loginFailed"));
    } finally {
      setLoading(false);
    }
  };

  const handleResendConfirmation = async () => {
    if (!supabase || !email.trim()) return;

    setResending(true);
    setResendStatus(null);
    try {
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: email.trim(),
        options: { emailRedirectTo: Linking.createURL("profile") },
      });

      setResendStatus(
        t(error ? (authErrorText(error) ?? "profile.couldNotResendConfirmation") : "profile.confirmationEmailSent"),
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setResendStatus(message || t("profile.couldNotResendConfirmation"));
    } finally {
      setResending(false);
    }
  };

  const handleSendPasswordReset = async () => {
    setForgotPasswordStatus(null);

    if (!email.trim()) {
      setForgotPasswordStatus(t("profile.enterEmailFirst"));
      return;
    }
    if (!supabase) {
      setForgotPasswordStatus(t("profile.supabaseNotConfigured"));
      return;
    }

    setSendingResetEmail(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: Linking.createURL("reset-password"),
      });

      setForgotPasswordStatus(
        t(error ? (authErrorText(error) ?? "profile.couldNotSendResetEmail") : "profile.resetEmailSentGeneric"),
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setForgotPasswordStatus(message || t("profile.couldNotSendResetEmail"));
    } finally {
      setSendingResetEmail(false);
    }
  };

  /**
   * Fallback for when tapping the reset-password email link opens a browser
   * instead of the app (e.g. testing in Expo Go, where the real deep-link
   * target is a dynamic `exp://<lan-ip>` address that can't be pre-allowlisted
   * in Supabase, or the redirect-URL allowlist step hasn't been done yet — in
   * both cases Supabase falls back to its default Site URL). The recovery
   * `code` is still valid wherever it ends up; this lets the user hand it
   * back to the app manually instead of needing the deep link to work.
   */
  const handleRedeemPastedCode = async () => {
    setPasteCodeError(null);

    const raw = pastedResetCode.trim();
    if (!raw) {
      setPasteCodeError(t("profile.pasteCodeFirst"));
      return;
    }
    if (!supabase) {
      setPasteCodeError(t("profile.supabaseNotConfigured"));
      return;
    }

    const codeMatch = raw.match(/[?&#]code=([^&\s]+)/);
    const code = codeMatch ? decodeURIComponent(codeMatch[1]) : raw;

    setRedeemingPastedCode(true);
    try {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) {
        setPasteCodeError(
          error.message.toLowerCase().includes("expired") ||
            error.message.toLowerCase().includes("invalid") ||
            error.code === "pkce_code_verifier_not_found"
            ? t("profile.codeInvalidOrExpired")
            : error.message,
        );
        return;
      }

      setPastedResetCode("");
      // Stay on this screen and show the new-password form directly —
      // navigating to a different route from here was unreliable (the
      // freshly-established recovery session flips isAuthenticated before
      // the navigation lands, so the user ended up back in the
      // already-logged-in app instead of the password form).
      setCodeVerified(true);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setPasteCodeError(message || t("profile.couldNotVerifyCode"));
    } finally {
      setRedeemingPastedCode(false);
    }
  };

  const handleSetNewPasswordAfterReset = async () => {
    setNewPasswordError(null);

    if (newPassword.length < 6) {
      setNewPasswordError(t("profile.passwordTooShort"));
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setNewPasswordError(t("profile.passwordsDontMatch"));
      return;
    }
    if (!supabase) {
      setNewPasswordError(t("profile.supabaseNotConfigured"));
      return;
    }

    setSettingNewPassword(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) {
        setNewPasswordError(error.message);
        return;
      }

      setNewPasswordSuccess(true);
      setNewPassword("");
      setConfirmNewPassword("");
      setTimeout(() => {
        // Back to a clean login form for the next sign-out.
        setCodeVerified(false);
        setNewPasswordSuccess(false);
        setForgotPasswordMode(false);
        setForgotPasswordStatus(null);
        router.replace("/(tabs)/home");
      }, 1200);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setNewPasswordError(message || t("profile.couldNotUpdatePassword"));
    } finally {
      setSettingNewPassword(false);
    }
  };

  const handleLogout = async () => {
    await signOut();
    setPassword("");
  };

  const refreshProfileFromServer = useCallback(
    async (isMounted: () => boolean) => {
      if (!user?.id) {
        setStats(await getCaptureStats(userKey));
        return;
      }

      try {
        const dbXp = await fetchUserEcoXpFromDb(user.id);
        if (!isMounted()) return;
        setEcoXp(dbXp);
        setStats(await getCaptureStats(userKey, dbXp));
      } catch {
        // Keep profile usable when refresh fails offline.
      }
    },
    [user?.id, userKey],
  );

  useFocusEffect(
    useCallback(() => {
      let mounted = true;
      refreshProfileFromServer(() => mounted);
      return () => {
        mounted = false;
      };
    }, [refreshProfileFromServer]),
  );

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 1400,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 1400,
          useNativeDriver: true,
        }),
      ]),
    );

    loop.start();
    return () => loop.stop();
  }, [pulse]);

  const totalEcoXp = useMemo(
    // Guests have no leaderboard row, so their XP is what this device recorded.
    () => (user ? ecoXp : (stats?.totalPoints ?? 0)),
    [user, ecoXp, stats?.totalPoints],
  );
  const level = useMemo(
    () => Math.floor(totalEcoXp / XP_PER_LEVEL) + 1,
    [totalEcoXp],
  );
  const xpIntoLevel = useMemo(() => totalEcoXp % XP_PER_LEVEL, [totalEcoXp]);
  const xpRemaining = useMemo(() => XP_PER_LEVEL - xpIntoLevel, [xpIntoLevel]);
  const levelProgress = useMemo(() => {
    const progress = (xpIntoLevel / XP_PER_LEVEL) * 100;
    return `${Math.round(progress)}%`;
  }, [xpIntoLevel]);

  if (codeVerified) {
    // Redeeming the recovery code already establishes a real session, which
    // flips `isAuthenticated` to true — this check must come before that
    // gate below, or this form never has a chance to render (the app would
    // just fall through to the normal authenticated dashboard immediately,
    // "logging in" without ever asking for a new password).
    return (
      <SafeAreaView style={styles.safe} edges={["top"]}>
        <ScrollView contentContainerStyle={styles.loginContent}>
          <View style={styles.loginCard}>
            <Text style={styles.loginTitle}>{t("profile.setNewPasswordTitle")}</Text>
            <Text style={styles.loginNote}>
              {t("profile.setNewPasswordNote")}
            </Text>

            {newPasswordSuccess ? (
              <Text style={styles.resendStatus}>{t("profile.passwordUpdatedSigningIn")}</Text>
            ) : (
              <>
                <Text style={styles.label}>{t("profile.newPasswordLabel")}</Text>
                <TextInput
                  style={styles.input}
                  placeholder={t("profile.newPasswordPlaceholder")}
                  accessibilityLabel={t("profile.newPasswordPlaceholder")}
                  placeholderTextColor={colors.placeholder}
                  secureTextEntry
                  value={newPassword}
                  onChangeText={setNewPassword}
                />

                <Text style={styles.label}>{t("profile.confirmPasswordLabel")}</Text>
                <TextInput
                  style={styles.input}
                  placeholder={t("profile.confirmPasswordPlaceholder")}
                  accessibilityLabel={t("profile.confirmPasswordPlaceholder")}
                  placeholderTextColor={colors.placeholder}
                  secureTextEntry
                  value={confirmNewPassword}
                  onChangeText={setConfirmNewPassword}
                />

                {newPasswordError ? (
                  <Text style={styles.authError}>{newPasswordError}</Text>
                ) : null}

                <TouchableOpacity
                  style={[styles.loginBtn, settingNewPassword && styles.loginBtnDisabled]}
                  onPress={handleSetNewPasswordAfterReset}
                  activeOpacity={0.85}
                  disabled={settingNewPassword}
                >
                  {settingNewPassword ? (
                    <ActivityIndicator color={colors.white} />
                  ) : (
                    <Text style={styles.loginBtnText}>{t("profile.setNewPasswordBtn")}</Text>
                  )}
                </TouchableOpacity>
              </>
            )}
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  if (!isAuthenticated) {
    return (
      <SafeAreaView style={styles.safe} edges={["top"]}>
        <ScrollView contentContainerStyle={styles.loginContent}>
          <View style={styles.loginCard}>
            {forgotPasswordMode ? (
              <>
                <Text style={styles.loginTitle}>{t("profile.resetPasswordTitle")}</Text>
                <Text style={styles.loginNote}>
                  {t("profile.resetPasswordNote")}
                </Text>

                <Text style={styles.label}>{t("profile.emailLabel")}</Text>
                <TextInput
                  style={styles.input}
                  placeholder={t("profile.emailPlaceholder")}
                  accessibilityLabel={t("profile.emailPlaceholder")}
                  placeholderTextColor={colors.placeholder}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  value={email}
                  onChangeText={setEmail}
                />

                {forgotPasswordStatus ? (
                  <Text style={styles.resendStatus}>{forgotPasswordStatus}</Text>
                ) : null}

                <TouchableOpacity
                  style={[styles.loginBtn, sendingResetEmail && styles.loginBtnDisabled]}
                  onPress={handleSendPasswordReset}
                  activeOpacity={0.85}
                  disabled={sendingResetEmail}
                >
                  {sendingResetEmail ? (
                    <ActivityIndicator color={colors.white} />
                  ) : (
                    <Text style={styles.loginBtnText}>{t("profile.sendResetLink")}</Text>
                  )}
                </TouchableOpacity>

                <View style={styles.divider} />

                <Text style={styles.loginNote}>
                  {t("profile.pasteLinkPrompt")}
                </Text>

                <TextInput
                  style={styles.input}
                  placeholder={t("profile.pasteLinkPlaceholder")}
                  accessibilityLabel={t("profile.pasteLinkPlaceholder")}
                  placeholderTextColor={colors.placeholder}
                  autoCapitalize="none"
                  autoCorrect={false}
                  value={pastedResetCode}
                  onChangeText={setPastedResetCode}
                />

                {pasteCodeError ? (
                  <Text style={styles.authError}>{pasteCodeError}</Text>
                ) : null}

                <TouchableOpacity
                  style={[styles.loginBtn, redeemingPastedCode && styles.loginBtnDisabled]}
                  onPress={handleRedeemPastedCode}
                  activeOpacity={0.85}
                  disabled={redeemingPastedCode}
                >
                  {redeemingPastedCode ? (
                    <ActivityIndicator color={colors.white} />
                  ) : (
                    <Text style={styles.loginBtnText}>{t("profile.continueBtn")}</Text>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.skipBtn}
                  onPress={() => {
                    setForgotPasswordMode(false);
                    setForgotPasswordStatus(null);
                    setPastedResetCode("");
                    setPasteCodeError(null);
                  }}
                >
                  <Text style={styles.skipBtnText}>{t("profile.backToLogin")}</Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <View style={styles.buddy}>
                  <BinBuddy size={96} />
                </View>
                <Text style={styles.loginTitle}>{t("profile.login")}</Text>
                <Text style={styles.loginNote}>
                  {t("profile.loginNote")}
                </Text>

                <Text style={styles.label}>{t("profile.emailLabel")}</Text>
                <TextInput
                  style={styles.input}
                  placeholder={t("profile.emailPlaceholder")}
                  accessibilityLabel={t("profile.emailPlaceholder")}
                  placeholderTextColor={colors.placeholder}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  value={email}
                  onChangeText={setEmail}
                />

                <Text style={styles.label}>{t("profile.passwordLabel")}</Text>
                <TextInput
                  style={styles.input}
                  placeholder={t("profile.passwordPlaceholder")}
                  accessibilityLabel={t("profile.passwordPlaceholder")}
                  placeholderTextColor={colors.placeholder}
                  secureTextEntry
                  value={password}
                  onChangeText={setPassword}
                />

                <TouchableOpacity
                  style={styles.forgotPasswordBtn}
                  onPress={() => {
                    setForgotPasswordMode(true);
                    setAuthMessage(null);
                    setForgotPasswordStatus(null);
                  }}
                >
                  <Text style={styles.forgotPasswordText}>{t("profile.forgotPassword")}</Text>
                </TouchableOpacity>

                {authMessage ? (
                  <Text style={styles.authError}>{authMessage}</Text>
                ) : null}

                {needsEmailConfirmation ? (
                  <TouchableOpacity
                    style={styles.resendBtn}
                    onPress={handleResendConfirmation}
                    disabled={resending}
                  >
                    <Text style={styles.resendBtnText}>
                      {resending ? t("profile.sendingEllipsis") : t("profile.resendConfirmation")}
                    </Text>
                  </TouchableOpacity>
                ) : null}

                {resendStatus ? (
                  <Text style={styles.resendStatus}>{resendStatus}</Text>
                ) : null}

                <TouchableOpacity
                  style={[styles.loginBtn, loading && styles.loginBtnDisabled]}
                  onPress={handleLogin}
                  activeOpacity={0.85}
                  disabled={loading}
                >
                  {loading ? (
                    <ActivityIndicator color={colors.white} />
                  ) : (
                    <Text style={styles.loginBtnText}>{t("profile.login")}</Text>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.forgotPasswordBtn}
                  onPress={() => router.push("/register")}
                >
                  <Text style={styles.forgotPasswordText}>{t("profile.dontHaveAccount")}</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.skipBtn}
                  onPress={continueAsGuest}
                >
                  <Text style={styles.skipBtnText}>{t("profile.skipForNow")}</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <ScrollView contentContainerStyle={styles.content}>
        {/* Profile Header */}
        <View style={styles.card}>
          <View style={styles.profileRow}>
            <View style={styles.avatarLarge}>
              <Text style={styles.avatarText}>
                {displayName.charAt(0).toUpperCase()}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.usernameLabel}>{t("profile.username")}</Text>
              <Text style={styles.username}>{isGuest && !user ? t("profile.guest") : displayName}</Text>
              {userEmail && <Text style={styles.userEmail}>{userEmail}</Text>}
            </View>
          </View>

          <View style={styles.xpBox}>
            <Text style={styles.xpLabel}>{t("profile.totalEcoXp")}</Text>
            <Text style={styles.xpValue}>{totalEcoXp.toLocaleString()}</Text>
            <Text style={styles.xpSub}>
              {t("profile.levelXpRemaining", { level, count: xpRemaining.toLocaleString() })}
            </Text>
            <ProgressBar
              percent={(xpIntoLevel / XP_PER_LEVEL) * 100}
              color={colors.sun}
              track={colors.card}
              label={t("profile.levelProgress", { percent: levelProgress, level: level + 1 })}
            />
            <Text style={styles.progressLabel}>
              {t("profile.levelProgress", { percent: levelProgress, level: level + 1 })}
            </Text>
          </View>
        </View>

        {/* Stats */}
        <View style={styles.card}>
          <View style={styles.cardHeaderRow}>
            <Ionicons name="flash" size={20} color={colors.sun} />
            <Text style={styles.cardTitle}>{t("profile.stats")}</Text>
          </View>
          <View style={styles.statsGrid}>
            {[
              {
                icon: "camera-outline",
                color: colors.leaf,
                bg: colors.leafSoft,
                border: colors.line,
                label: t("profile.photos"),
                value: String(stats?.total ?? 0),
                sub: t("profile.photosClassified"),
              },
              {
                icon: "analytics-outline",
                color: colors.leaf,
                bg: colors.skySoft,
                border: colors.sky,
                label: t("profile.rate"),
                value: String(stats?.weeklyRate ?? 0),
                sub: t("profile.dailyAvg"),
              },
              {
                icon: "leaf-outline",
                color: colors.leaf,
                bg: colors.leafSoft,
                border: colors.leafBright,
                label: t("profile.ecoXp"),
                value: String(totalEcoXp),
                sub: t("profile.totalEcoXp"),
              },
              {
                icon: "flame-outline",
                color: colors.forest,
                bg: colors.leafSoft,
                border: colors.coral,
                label: t("profile.streak"),
                value: String(stats?.streak ?? 0),
                sub: t("profile.activeDays"),
              },
            ].map((s, i) => (
              <View
                key={i}
                style={[
                  styles.statCard,
                  { backgroundColor: s.bg, borderColor: s.border },
                ]}
              >
                <View style={styles.statTop}>
                  <Ionicons name={s.icon as any} size={16} color={s.color} />
                  <Text style={[styles.statLabel, { color: s.color }]}>
                    {s.label}
                  </Text>
                </View>
                <Text style={styles.statValue}>{s.value}</Text>
                <Text style={styles.statSub}>{s.sub}</Text>
              </View>
            ))}
          </View>
        </View>

        <View style={styles.card}>
          <View style={styles.cardHeaderRow}>
            <Ionicons name="layers-outline" size={20} color={colors.leaf} />
            <Text style={styles.cardTitle}>{t("profile.wasteBreakdown")}</Text>
          </View>

          {(stats?.breakdown ?? []).map((item, index) => (
            <View
              key={item.category}
              style={[
                styles.rankRow,
                {
                  backgroundColor: item.colors.bg,
                  borderColor: item.colors.border,
                },
              ]}
            >
              <Text style={styles.rankNumber}>{index + 1}</Text>
              <View style={{ flex: 1 }}>
                <Text style={[styles.rankLabel, { color: item.colors.text }]}>
                  {t(`categories.${item.category}` as const)}
                </Text>
                <Text style={styles.rankSub}>
                  {t("profile.percentOfReports", { percent: item.percent })}
                </Text>
              </View>
              <Text style={styles.rankCount}>{item.count}</Text>
            </View>
          ))}
        </View>

        <View style={styles.card}>
          <View style={styles.cardHeaderRow}>
            <Ionicons name="images-outline" size={20} color={colors.leaf} />
            <Text style={styles.cardTitle}>{t("profile.recentCaptures")}</Text>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.photosRow}
          >
            {(stats?.recentPhotos ?? []).map((photo, index) => {
              const shift = pulse.interpolate({
                inputRange: [0, 1],
                outputRange: [
                  index % 2 === 0 ? 0 : -4,
                  index % 2 === 0 ? -4 : 0,
                ],
              });

              return (
                <Animated.View
                  key={photo.id}
                  style={[
                    styles.photoCard,
                    { transform: [{ translateY: shift }] },
                  ]}
                >
                  <Image
                    source={{ uri: photo.uri }}
                    style={styles.photoThumb}
                  />
                  <Text style={styles.photoLabel}>{t(`categories.${photo.category}` as const)}</Text>
                </Animated.View>
              );
            })}
          </ScrollView>

          {(stats?.recentPhotos?.length ?? 0) === 0 ? (
            <Text style={styles.emptyHint}>
              {t("profile.noPhotosYet")}
            </Text>
          ) : null}
        </View>

        <View style={styles.card}>
          <View style={styles.cardHeaderRow}>
            <Ionicons name="language-outline" size={20} color={colors.leaf} />
            <Text style={styles.cardTitle}>{t("profile.language")}</Text>
          </View>
          <LanguageToggle />
        </View>

        <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout}>
          <Text style={styles.logoutText}>
            {isGuest && !user ? t("profile.signInCta") : t("profile.logout")}
          </Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  buddy: { alignItems: "center" },
  loginContent: { flexGrow: 1, padding: 24, justifyContent: "center" },
  loginCard: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 20,
    padding: 24,
  },
  loginTitle: {
    fontSize: 22,
    fontFamily: fonts.display,
    color: colors.ink,
    marginBottom: 6,
  },
  loginNote: { fontFamily: fonts.body, fontSize: 13, color: colors.muted, marginBottom: 20 },
  divider: { height: 1, backgroundColor: colors.line, marginVertical: 18 },
  label: { fontSize: 13, fontFamily: fonts.bold, color: colors.muted, marginBottom: 6 },
  input: {
    backgroundColor: colors.leafSoft,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontFamily: fonts.body, fontSize: 15,
    color: colors.ink,
    marginBottom: 14,
  },
  loginBtn: {
    backgroundColor: colors.leaf,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: "center",
    marginBottom: 10,
  },
  loginBtnDisabled: { opacity: 0.7 },
  loginBtnText: { color: colors.white, fontFamily: fonts.bold, fontSize: 15 },
  authError: { color: colors.danger, fontFamily: fonts.body, fontSize: 13, marginBottom: 10 },
  forgotPasswordBtn: { alignSelf: "flex-end", marginBottom: 14, marginTop: -6 },
  forgotPasswordText: { color: colors.leaf, fontSize: 14, fontFamily: fonts.bold },
  resendBtn: { alignSelf: "flex-start", marginBottom: 10 },
  resendBtnText: { color: colors.leaf, fontSize: 14, fontFamily: fonts.bold, textDecorationLine: "underline" },
  resendStatus: { color: colors.muted, fontFamily: fonts.body, fontSize: 13, marginBottom: 10 },
  skipBtn: {
    backgroundColor: colors.leafSoft,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
  },
  skipBtnText: { color: colors.leaf, fontFamily: fonts.body, fontSize: 15 },
  content: { padding: 20, paddingBottom: 40 },
  card: {
    ...shadow,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 20,
    padding: 16,
    marginBottom: 14,
  },
  profileRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    marginBottom: 16,
  },
  avatarLarge: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: colors.sun,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { color: colors.ink, fontFamily: fonts.display, fontSize: 24 },
  usernameLabel: { fontFamily: fonts.body, fontSize: 13, color: colors.muted, marginBottom: 2 },
  username: { fontSize: 18, fontFamily: fonts.display, color: colors.ink },
  userEmail: { fontFamily: fonts.body, fontSize: 13, color: colors.muted, marginTop: 2 },
  xpBox: {
    backgroundColor: colors.leafSoft,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 12,
    padding: 16,
  },
  xpLabel: {
    fontSize: 15,
    fontFamily: fonts.bold,
    color: colors.ink,
    marginBottom: 4,
  },
  xpValue: {
    fontSize: 36,
    fontFamily: fonts.display,
    color: colors.leaf,
    marginBottom: 4,
  },
  xpSub: { fontFamily: fonts.body, fontSize: 13, color: colors.muted, marginBottom: 10 },
  progressLabel: { fontFamily: fonts.body, fontSize: 13, color: colors.muted, marginTop: 6 },
  cardHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 14,
  },
  cardTitle: { fontSize: 16, fontFamily: fonts.display, color: colors.ink },
  statsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  statCard: { width: "47%", borderWidth: 1, borderRadius: 12, padding: 12 },
  statTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 6,
  },
  statLabel: { fontSize: 13, fontFamily: fonts.bold },
  statValue: {
    fontSize: 22,
    fontFamily: fonts.display,
    color: colors.ink,
    marginBottom: 2,
  },
  statSub: { fontFamily: fonts.body, fontSize: 13, color: colors.muted },
  rankRow: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 10,
    gap: 10,
  },
  rankNumber: {
    width: 28,
    height: 28,
    borderRadius: 14,
    textAlign: "center",
    lineHeight: 28,
    backgroundColor: colors.card,
    color: colors.forest,
    fontFamily: fonts.bold,
  },
  rankLabel: { fontSize: 15, fontFamily: fonts.bold },
  rankSub: { color: colors.muted, fontFamily: fonts.body, fontSize: 13, marginTop: 2 },
  rankCount: { fontSize: 22, fontFamily: fonts.display, color: colors.ink },
  photosRow: { gap: 10, paddingBottom: 2 },
  photoCard: {
    width: 104,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.leafSoft,
    overflow: "hidden",
  },
  photoThumb: { width: "100%", height: 86, backgroundColor: colors.leafSoft },
  photoLabel: {
    paddingVertical: 6,
    textAlign: "center",
    fontFamily: fonts.bold,
    color: colors.forest,
    fontSize: 13,
  },
  emptyHint: { color: colors.muted, fontFamily: fonts.body, fontSize: 13 },
  logoutBtn: {
    backgroundColor: colors.dangerSoft,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: "center",
  },
  logoutText: { color: colors.danger, fontFamily: fonts.bold, fontSize: 15 },
});
