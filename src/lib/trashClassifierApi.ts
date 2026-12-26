import { Platform } from "react-native";
import Constants from "expo-constants";
import { classifyOnDevice } from "./onDeviceModel/classify";
import { CATEGORIES, type TrashCategory } from "./trashStats";
import { supabase } from "./supabase";

/** Below this the app asks "is it plastic?" instead of saying so. */
export const CONFIDENT_FROM = 0.6;

export type Classification = {
  /** null when nothing could look at the photo: the user picks instead. */
  category: TrashCategory | null;
  confidence: number;
  /** True only for a trained-model prediction at or above CONFIDENT_FROM. */
  isConfident: boolean;
};

const UNAVAILABLE: Classification = { category: null, confidence: 0, isConfident: false };

type ClassifierResponse = {
  category: string;
  confidence: number;
  /** "model" = trained model, "fallback" = the server's color heuristic. */
  mode?: string;
};

/** Long enough to upload a phone photo over mobile data. */
const CLASSIFIER_TIMEOUT_MS = 8000;

let lastWorkingBaseUrl: string | null = null;

/**
 * How the address of the fallback server is resolved, in priority order, and why.
 *
 * 1. `lastWorkingBaseUrl` — whatever answered last time this session.
 *    Cheap and self-correcting; resets on app restart.
 * 2. `Constants.expoConfig.hostUri` — automatic LAN discovery. Expo
 *    populates this with the Metro dev server's own host:port, so this
 *    derives the classifier's address live from wherever the dev machine
 *    currently is on the network, rather than a value someone has to
 *    remember to update by hand. It assumes the classifier runs on the
 *    SAME machine as Metro on port 8000 — true for the normal one-developer
 *    local-dev setup. Only present in Expo Go / a dev client; absent (and
 *    therefore skipped) in any production/standalone build, and in `!__DEV__`
 *    builds this candidate isn't even attempted (see below).
 * 3. `EXPO_PUBLIC_CLASSIFIER_API_URL` (from `.env`, or an EAS build
 *    profile's env in production) — a manual override/fallback. In local
 *    dev you normally don't need to keep this in sync with your current
 *    network at all, since #2 already handles it; this only matters if the
 *    classifier runs on a different machine than Metro. In a PRODUCTION
 *    build, this is the only candidate that runs at all, and it must be a
 *    real deployed HTTPS endpoint, not a LAN IP (a developer's laptop is
 *    never reachable by a real installed app).
 * 4/5. Android emulator loopback / same-device loopback — dev-only,
 *    last-resort candidates for the platforms where they make sense.
 *
 * If every candidate fails, the result has no category and the app asks the
 * user what the item is. It never makes one up.
 */
function getApiBaseUrlCandidates(): string[] {
  const candidates: string[] = [];

  if (lastWorkingBaseUrl) {
    candidates.push(lastWorkingBaseUrl);
  }

  if (__DEV__) {
    const hostUri = Constants.expoConfig?.hostUri;
    const host = hostUri?.split(":")[0];
    if (host) {
      candidates.push(`http://${host}:8000`);
    }
  }

  const envUrl = process.env.EXPO_PUBLIC_CLASSIFIER_API_URL?.trim();
  if (envUrl) {
    candidates.push(envUrl.replace(/\/$/, ""));
  }

  if (__DEV__) {
    if (Platform.OS === "android") {
      candidates.push("http://10.0.2.2:8000");
    }
    candidates.push("http://127.0.0.1:8000");
  }

  return [...new Set(candidates)];
}

async function buildImageFormData(photoUri: string): Promise<FormData> {
  const form = new FormData();
  if (Platform.OS === "web") {
    // Browsers need the real bytes; the {uri} form below only exists in React Native.
    const blob = await (await fetch(photoUri)).blob();
    form.append("image", blob, "capture.jpg");
  } else {
    form.append("image", { uri: photoUri, name: "capture.jpg", type: "image/jpeg" } as any);
  }
  return form;
}

async function getAuthHeader(): Promise<Record<string, string>> {
  const { data } = (await supabase?.auth.getSession()) ?? {};
  const token = data?.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function toClassification(result: { category: string; confidence: number }, trained: boolean): Classification | null {
  const category = CATEGORIES.find((known) => known === result.category);
  if (!category) return null;
  const confidence = Math.max(0, Math.min(1, Number(result.confidence) || 0));
  return { category, confidence, isConfident: trained && confidence >= CONFIDENT_FROM };
}

/**
 * Runs the model on the device. If that fails, asks the classifier server where
 * there is one. `dataUrl` is the photo as a data: URL, needed on phones.
 */
export async function classifyTrashPhotoWithModel(photoUri: string, dataUrl = photoUri): Promise<Classification> {
  try {
    const classification = toClassification(await classifyOnDevice(dataUrl), true);
    if (classification) return classification;
  } catch (error) {
    console.warn("On-device classifier failed, trying the server:", error);
  }
  return classifyOnServer(photoUri);
}

async function classifyOnServer(photoUri: string): Promise<Classification> {
  const headers = await getAuthHeader();

  for (const baseUrl of getApiBaseUrlCandidates()) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), CLASSIFIER_TIMEOUT_MS);

    try {
      const response = await fetch(`${baseUrl}/classify`, {
        method: "POST",
        headers,
        body: await buildImageFormData(photoUri),
        signal: controller.signal,
      });
      if (!response.ok) continue;

      const result = (await response.json()) as ClassifierResponse;
      const classification = toClassification(result, result.mode === "model");
      if (!classification) continue;

      lastWorkingBaseUrl = baseUrl;
      return classification;
    } catch {
      // Unreachable or too slow: try the next candidate.
    } finally {
      clearTimeout(timeout);
    }
  }

  return UNAVAILABLE;
}
