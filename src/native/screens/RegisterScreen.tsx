import { useState } from "react";
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  ScrollView,
  Switch,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Linking from "expo-linking";
import { router } from "expo-router";
import { authErrorText } from "../../lib/authErrors";
import { checkSupabaseReachable, getSupabaseConfigIssue, supabase } from "../../lib/supabase";
import { colors, fonts, radius } from "../theme";
import { BinBuddy } from "../ui/BinBuddy";
import { Button } from "../ui/Button";
import { Hills } from "../ui/Hills";
import { Wordmark } from "../ui/Wordmark";
import { useI18n } from "../../lib/i18n/I18nContext";

export function RegisterScreen() {
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  const [form, setForm] = useState({
    name: "",
    email: "",
    password: "",
    confirmPassword: "",
    address: "",
    acceptTerms: false,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const set = (key: string, value: string | boolean) => {
    // Editing the form (a mistyped email, say) brings the Register button back.
    setNotice(null);
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleRegister = async () => {
    setError(null);

    if (!form.name.trim()) { setError(t("register.fullNameRequired")); return; }
    if (!form.email.trim()) { setError(t("register.emailRequired")); return; }
    if (form.password.length < 6) { setError(t("register.passwordTooShort")); return; }
    if (form.password !== form.confirmPassword) { setError(t("register.passwordsDontMatch")); return; }
    if (!form.acceptTerms) { setError(t("register.mustAcceptTerms")); return; }

    const configIssue = getSupabaseConfigIssue();
    if (configIssue) {
      setError(configIssue);
      return;
    }

    if (!supabase) {
      setError(t("register.supabaseNotConfiguredFull"));
      return;
    }

    // Before the first request, so a second tap can't sign up twice.
    setLoading(true);
    try {
      const reachabilityIssue = await checkSupabaseReachable();
      if (reachabilityIssue) {
        console.warn(reachabilityIssue);
        setError(t("register.cannotReachSupabase"));
        return;
      }

      const { data, error: signUpError } = await supabase.auth.signUp({
        email: form.email.trim(),
        password: form.password,
        options: {
          data: { name: form.name.trim(), address: form.address.trim() },
          // Without this the confirmation link opens the project's Site URL,
          // which is http://localhost:3000 on a new project.
          emailRedirectTo: Linking.createURL("profile"),
        },
      });

      if (signUpError) {
        setError(t(authErrorText(signUpError) ?? "register.registrationFailed"));
        return;
      }

      if (data.session) {
        router.replace("/(tabs)/home");
        return;
      }

      // Supabase hides that an email is already registered: it reports success
      // with a user that has no identities, and sends no email.
      if (data.user?.identities?.length !== 0) {
        setNotice(t("register.accountCreatedCheckEmail"));
        return;
      }

      // The account may be theirs, so try the password they just typed.
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: form.email.trim(),
        password: form.password,
      });

      if (signInError) {
        setError(t("register.alreadyHaveAccount"));
        return;
      }

      router.replace("/(tabs)/home");
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.toLowerCase().includes("network request failed")) {
        setError(t("register.cannotReachSupabase"));
        return;
      }

      setError(message || t("register.registrationFailed"));
      return;
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <Hills height={90} sun />
        <BinBuddy size={96} />
      </View>
      <View style={styles.intro}>
        <Text style={styles.subtitle}>{t("register.welcomeTo")}</Text>
        <Wordmark size={48} />
        <Text style={styles.description}>{t("register.description")}</Text>
      </View>

      <View style={styles.form}>
      <TextInput
        style={styles.input}
        placeholder={t("register.fullNamePlaceholder")}
        accessibilityLabel={t("register.fullNamePlaceholder")}
        autoComplete="name"
        placeholderTextColor={colors.placeholder}
        value={form.name}
        onChangeText={(v) => set("name", v)}
      />
      <TextInput
        style={styles.input}
        placeholder={t("register.emailAddressPlaceholder")}
        accessibilityLabel={t("register.emailAddressPlaceholder")}
        autoComplete="email"
        placeholderTextColor={colors.placeholder}
        keyboardType="email-address"
        autoCapitalize="none"
        value={form.email}
        onChangeText={(v) => set("email", v)}
      />
      <TextInput
        style={styles.input}
        placeholder={t("register.passwordPlaceholderReg")}
        accessibilityLabel={t("register.passwordPlaceholderReg")}
        autoComplete="new-password"
        placeholderTextColor={colors.placeholder}
        secureTextEntry
        value={form.password}
        onChangeText={(v) => set("password", v)}
      />
      <TextInput
        style={styles.input}
        placeholder={t("register.confirmPasswordPlaceholderReg")}
        accessibilityLabel={t("register.confirmPasswordPlaceholderReg")}
        autoComplete="new-password"
        placeholderTextColor={colors.placeholder}
        secureTextEntry
        value={form.confirmPassword}
        onChangeText={(v) => set("confirmPassword", v)}
      />
      <TextInput
        style={styles.input}
        placeholder={t("register.addressPlaceholder")}
        accessibilityLabel={t("register.addressPlaceholder")}
        placeholderTextColor={colors.placeholder}
        value={form.address}
        onChangeText={(v) => set("address", v)}
      />

      <View style={styles.termsRow}>
        <Switch
          accessibilityLabel={t("register.acceptTerms")}
          value={form.acceptTerms}
          onValueChange={(v) => set("acceptTerms", v)}
          trackColor={{ true: colors.leaf, false: colors.line }}
          thumbColor={colors.white}
        />
        <Text style={styles.termsText}>{t("register.acceptTerms")}</Text>
      </View>

      {error ? <Text style={styles.errorText} accessibilityLiveRegion="polite">{error}</Text> : null}

      {notice ? (
        <Text style={styles.noticeText} accessibilityLiveRegion="polite">{notice}</Text>
      ) : (
        <Button label={t("register.registerBtn")} onPress={handleRegister} loading={loading} />
      )}
      <Button
        label={t("register.alreadyHaveAccount")}
        variant="quiet"
        onPress={() => router.push("/(tabs)/profile")}
      />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.paper },
  content: { paddingBottom: 48 },
  header: { alignItems: "center", paddingBottom: 14, backgroundColor: colors.skySoft, overflow: "hidden" },
  intro: { alignItems: "center", padding: 20, paddingBottom: 12 },
  subtitle: { fontFamily: fonts.body, fontSize: 16, color: colors.muted },
  description: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: colors.muted, textAlign: "center" },
  form: { width: "100%", maxWidth: 460, alignSelf: "center", paddingHorizontal: 24, gap: 12 },
  input: {
    borderWidth: 1.5,
    borderColor: colors.line,
    borderRadius: radius.small,
    paddingHorizontal: 18,
    paddingVertical: 14,
    fontFamily: fonts.body,
    fontSize: 16,
    color: colors.ink,
    backgroundColor: colors.card,
  },
  termsRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 4 },
  termsText: { flex: 1, fontFamily: fonts.body, fontSize: 15, color: colors.muted },
  errorText: { fontFamily: fonts.bold, fontSize: 14, color: colors.danger, textAlign: "center" },
  noticeText: { fontFamily: fonts.bold, fontSize: 16, lineHeight: 23, color: colors.leaf, textAlign: "center" },
});
