import { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { supabase } from "../../lib/supabase";
import { colors, fonts } from "../theme";
import { Wordmark } from "../ui/Wordmark";
import { useI18n } from "../../lib/i18n/I18nContext";

type Stage = "verifying" | "ready" | "invalid";

/**
 * Landing screen for the password-reset deep link (bingo://reset-password?code=...).
 * The email link points at Supabase, which verifies the recovery token
 * server-side and redirects here with a short-lived PKCE `code` — this
 * screen redeems that code for a real session, then lets the user set a
 * new password via supabase.auth.updateUser().
 */
export function ResetPasswordScreen() {
  const { t } = useI18n();
  const { code, error_code: errorCode } = useLocalSearchParams<{ code?: string; error_code?: string }>();
  const [stage, setStage] = useState<Stage>("verifying");
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const handledRef = useRef<string | null>(null);

  // Route params, not Linking.getInitialURL(): when the app is already open the
  // link arrives before this screen mounts, and getInitialURL() never sees it.
  useEffect(() => {
    // Each link is redeemed once; a newer link replaces a failed one.
    const link = code ?? errorCode ?? null;
    if (link && handledRef.current === link) return;
    handledRef.current = link;

    const fail = (message: string) => {
      setStage("invalid");
      setError(message);
    };

    const redeem = async () => {
      if (!supabase) {
        fail(t("profile.supabaseNotConfigured"));
        return;
      }

      // Supabase redirects here with an error instead of a code when the
      // email link was already used or is too old.
      if (errorCode) {
        fail(t("resetPassword.invalidLinkExpired"));
        return;
      }

      if (!code) {
        const { data } = await supabase.auth.getSession();
        if (handledRef.current) return;
        if (data.session) {
          setStage("ready");
        } else {
          fail(t("resetPassword.noActiveSession"));
        }
        return;
      }

      setStage("verifying");
      setError(null);
      const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
      if (exchangeError) {
        const message = exchangeError.message.toLowerCase();
        fail(
          message.includes("expired") || message.includes("invalid")
            ? t("resetPassword.invalidLinkExpired")
            : exchangeError.code === "pkce_code_verifier_not_found"
              ? t("resetPassword.invalidLinkGeneric")
              : exchangeError.message,
        );
        return;
      }

      setStage("ready");
    };

    redeem().catch((err) => fail(err instanceof Error ? err.message : String(err)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- must not re-redeem the code on language change
  }, [code, errorCode]);

  const handleSetPassword = async () => {
    setError(null);

    if (password.length < 6) {
      setError(t("profile.passwordTooShort"));
      return;
    }
    if (password !== confirmPassword) {
      setError(t("profile.passwordsDontMatch"));
      return;
    }
    if (!supabase) {
      setError(t("profile.supabaseNotConfigured"));
      return;
    }

    setSubmitting(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) {
        setError(updateError.message);
        return;
      }

      setSuccess(true);
      setTimeout(() => router.replace("/(tabs)/home"), 1200);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setError(message || t("profile.couldNotUpdatePassword"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Wordmark size={48} />
        <Text style={styles.subtitle}>{t("resetPassword.subtitle")}</Text>

        {stage === "verifying" ? (
          <View style={styles.stateBox}>
            <ActivityIndicator color={colors.leaf} />
            <Text style={styles.stateText}>{t("resetPassword.verifying")}</Text>
          </View>
        ) : null}

        {stage === "invalid" ? (
          <View style={styles.stateBox}>
            <Text style={styles.errorText}>{error || t("resetPassword.invalidLinkGeneric")}</Text>
            <TouchableOpacity style={styles.secondaryBtn} onPress={() => router.replace("/(tabs)/profile")}>
              <Text style={styles.secondaryBtnText}>{t("profile.backToLogin")}</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {stage === "ready" && !success ? (
          <View style={styles.formBox}>
            <Text style={styles.label}>{t("profile.newPasswordLabel")}</Text>
            <TextInput
              style={styles.input}
              placeholder={t("profile.newPasswordPlaceholder")}
              placeholderTextColor={colors.placeholder}
              secureTextEntry
              value={password}
              onChangeText={setPassword}
            />

            <Text style={styles.label}>{t("profile.confirmPasswordLabel")}</Text>
            <TextInput
              style={styles.input}
              placeholder={t("profile.confirmPasswordPlaceholder")}
              placeholderTextColor={colors.placeholder}
              secureTextEntry
              value={confirmPassword}
              onChangeText={setConfirmPassword}
            />

            {error ? <Text style={styles.errorText}>{error}</Text> : null}

            <TouchableOpacity
              style={[styles.primaryBtn, submitting && styles.primaryBtnDisabled]}
              onPress={handleSetPassword}
              disabled={submitting}
              activeOpacity={0.85}
            >
              {submitting ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <Text style={styles.primaryBtnText}>{t("profile.setNewPasswordBtn")}</Text>
              )}
            </TouchableOpacity>
          </View>
        ) : null}

        {success ? (
          <View style={styles.stateBox}>
            <Text style={styles.successText}>{t("profile.passwordUpdatedSigningIn")}</Text>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  content: { flexGrow: 1, padding: 24, alignItems: "center", justifyContent: "center" },
  subtitle: { color: colors.muted, fontFamily: fonts.body, fontSize: 15, marginBottom: 28 },
  stateBox: { alignItems: "center", gap: 12, width: "100%" },
  stateText: { color: colors.muted, fontFamily: fonts.body, fontSize: 15 },
  formBox: { width: "100%" },
  label: { fontSize: 13, fontFamily: fonts.bold, color: colors.muted, marginBottom: 6 },
  input: {
    backgroundColor: colors.card,
    borderWidth: 2,
    borderColor: colors.line,
    borderRadius: 14,
    paddingHorizontal: 22,
    paddingVertical: 14,
    fontFamily: fonts.body, fontSize: 15,
    color: colors.ink,
    marginBottom: 14,
  },
  errorText: { color: colors.danger, fontFamily: fonts.body, fontSize: 14, textAlign: "center", marginBottom: 12 },
  successText: { color: colors.leaf, fontSize: 15, fontFamily: fonts.bold, textAlign: "center" },
  primaryBtn: {
    width: "100%",
    backgroundColor: colors.leaf,
    paddingVertical: 16,
    borderRadius: 16,
    alignItems: "center",
  },
  primaryBtnDisabled: { opacity: 0.6 },
  primaryBtnText: { color: colors.white, fontFamily: fonts.bold, fontSize: 16 },
  secondaryBtn: { paddingVertical: 10 },
  secondaryBtnText: { color: colors.leaf, fontSize: 15, fontFamily: fonts.bold },
});
