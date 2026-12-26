import type { TranslationKey } from "./i18n/I18nContext";

const TEXT_BY_CODE: Record<string, TranslationKey> = {
  email_address_invalid: "register.emailNotAllowed",
  email_address_not_authorized: "register.emailNotAllowed",
  invalid_credentials: "profile.wrongCredentials",
  over_email_send_rate_limit: "profile.tooManyEmails",
  user_already_exists: "register.alreadyHaveAccount",
};

/** What to tell the user about a Supabase sign-in error, or null if it has no text of its own. */
export function authErrorText(error: { code?: string }): TranslationKey | null {
  return TEXT_BY_CODE[error.code ?? ""] ?? null;
}
