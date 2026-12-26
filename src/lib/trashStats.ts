import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "./supabase";

export type TrashCategory =
  | "cardboard"
  | "glass"
  | "metal"
  | "paper"
  | "plastic"
  | "organic"
  | "textile"
  | "ewaste"
  | "trash";

export type CaptureRecord = {
  id: string;
  uri: string;
  category: TrashCategory;
  confidence: number;
  createdAt: number;
  points: number;
  /** Only on this device so far: made as a guest, offline, or still uploading. */
  pending?: boolean;
};

export type LeaderboardEntry = {
  rank: number;
  name: string;
  score: number;
};

const STORAGE_KEY_PREFIX = "bingo:capture-records:v2";
const MISSION_BONUS_STORAGE_KEY_PREFIX = "bingo:mission-bonus:v1";
const SYNCED_LOCAL_XP_KEY_PREFIX = "bingo:synced-local-xp:v1";
const LAST_DB_XP_KEY_PREFIX = "bingo:last-db-xp:v1";
const GUEST_KEY = "guest";
const RECENT_PHOTOS = 3;
/** After this the screens show what the device knows instead of waiting on. */
const SERVER_WAIT_MS = 4000;

/** In the order they are offered to the user. */
export const CATEGORIES: readonly TrashCategory[] = [
  "plastic",
  "paper",
  "cardboard",
  "glass",
  "metal",
  "organic",
  "textile",
  "ewaste",
  "trash",
];

export const CATEGORY_COLORS: Record<
  TrashCategory,
  { text: string; bg: string; border: string }
> = {
  plastic: { text: "#1D627A", bg: "#DCF0F6", border: "#7CC4DC" },
  paper: { text: "#54532E", bg: "#F6F0D4", border: "#D8CC8C" },
  cardboard: { text: "#7A4A1E", bg: "#F6E4CC", border: "#D9A66B" },
  glass: { text: "#1D6636", bg: "#DFF0DC", border: "#57B26A" },
  metal: { text: "#47525E", bg: "#E8ECEF", border: "#A9B5C0" },
  organic: { text: "#4C6410", bg: "#EAF3CF", border: "#A6D86B" },
  textile: { text: "#8C2F5B", bg: "#FADFEA", border: "#E58BB2" },
  ewaste: { text: "#5B3E99", bg: "#EBE3F8", border: "#8E6FCB" },
  trash: { text: "#A53A1D", bg: "#FCE1D8", border: "#EE6C4D" },
};

function toConfidence(value: number): number {
  return Number(Math.max(0, Math.min(1, value)).toFixed(2));
}

function normalizeKeyPart(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "_");
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** Capture ids double as database keys, so a retried upload can't add a second row. */
function createId(): string {
  return "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () =>
    Math.floor(Math.random() * 16).toString(16),
  );
}

let storageQueue: Promise<unknown> = Promise.resolve();

/** One read-then-write of local data at a time, so none overwrites another. */
function withStorageLock<T>(work: () => Promise<T>): Promise<T> {
  const result = storageQueue.then(work);
  storageQueue = result.catch(() => {});
  return result;
}

function withTimeout<T, F>(work: Promise<T>, fallback: F): Promise<T | F> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<F>((resolve) => {
    timer = setTimeout(() => resolve(fallback), SERVER_WAIT_MS);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

async function getStorageKey(userKey?: string): Promise<string> {
  if (userKey && userKey.trim()) {
    return `${STORAGE_KEY_PREFIX}:${normalizeKeyPart(userKey)}`;
  }

  if (supabase) {
    try {
      const { data } = await supabase.auth.getSession();
      const user = data.session?.user;
      const candidate = user?.id || user?.email;
      if (candidate) {
        return `${STORAGE_KEY_PREFIX}:${normalizeKeyPart(candidate)}`;
      }
    } catch {
      // Fallback to guest key when session lookup fails.
    }
  }

  return `${STORAGE_KEY_PREFIX}:guest`;
}

const isDataUrl = (uri?: string) => Boolean(uri?.startsWith("data:"));

async function readRecordsForUser(userKey?: string): Promise<CaptureRecord[]> {
  const storageKey = await getStorageKey(userKey);
  try {
    const raw = await AsyncStorage.getItem(storageKey);
    if (!raw) return [];

    const parsed = JSON.parse(raw) as CaptureRecord[];
    if (!Array.isArray(parsed)) return [];

    return parsed.filter((record) =>
      Boolean(record?.id && record?.category),
    );
  } catch {
    return [];
  }
}

async function writeRecordsForUser(
  records: CaptureRecord[],
  userKey?: string,
): Promise<void> {
  const storageKey = await getStorageKey(userKey);
  // In a browser the photo itself is the uri (a data: URL), and a handful of
  // them fill localStorage, so only the ones on show are kept.
  const keepPhotos = (count: number) =>
    JSON.stringify(
      records.map((record, index) =>
        index >= count && isDataUrl(record.uri) ? { ...record, uri: "" } : record,
      ),
    );
  try {
    await AsyncStorage.setItem(storageKey, keepPhotos(RECENT_PHOTOS));
  } catch {
    await AsyncStorage.setItem(storageKey, keepPhotos(0));
  }
}

async function getMissionBonusStorageKey(userKey?: string): Promise<string> {
  if (userKey && userKey.trim()) {
    return `${MISSION_BONUS_STORAGE_KEY_PREFIX}:${normalizeKeyPart(userKey)}`;
  }

  if (supabase) {
    try {
      const { data } = await supabase.auth.getSession();
      const user = data.session?.user;
      const candidate = user?.id || user?.email;
      if (candidate) {
        return `${MISSION_BONUS_STORAGE_KEY_PREFIX}:${normalizeKeyPart(candidate)}`;
      }
    } catch {
      // Fallback to guest key when session lookup fails.
    }
  }

  return `${MISSION_BONUS_STORAGE_KEY_PREFIX}:guest`;
}

async function readMissionBonusPoints(userKey?: string): Promise<number> {
  const storageKey = await getMissionBonusStorageKey(userKey);
  try {
    const raw = await AsyncStorage.getItem(storageKey);
    if (!raw) return 0;

    const parsed = JSON.parse(raw) as { points?: number };
    return Number(parsed?.points || 0);
  } catch {
    return 0;
  }
}

async function writeMissionBonusPoints(
  points: number,
  userKey?: string,
): Promise<void> {
  const storageKey = await getMissionBonusStorageKey(userKey);
  await AsyncStorage.setItem(
    storageKey,
    JSON.stringify({ points, updatedAt: Date.now() }),
  );
}

async function getSyncedLocalXpStorageKey(userKey?: string): Promise<string> {
  if (userKey && userKey.trim()) {
    return `${SYNCED_LOCAL_XP_KEY_PREFIX}:${normalizeKeyPart(userKey)}`;
  }

  if (supabase) {
    try {
      const { data } = await supabase.auth.getSession();
      const user = data.session?.user;
      const candidate = user?.id || user?.email;
      if (candidate) {
        return `${SYNCED_LOCAL_XP_KEY_PREFIX}:${normalizeKeyPart(candidate)}`;
      }
    } catch {
      // Fallback to guest key when session lookup fails.
    }
  }

  return `${SYNCED_LOCAL_XP_KEY_PREFIX}:guest`;
}

async function readSyncedLocalXp(userKey?: string): Promise<number> {
  const storageKey = await getSyncedLocalXpStorageKey(userKey);
  try {
    const raw = await AsyncStorage.getItem(storageKey);
    if (!raw) return 0;

    const parsed = JSON.parse(raw) as { points?: number };
    return Number(parsed?.points || 0);
  } catch {
    return 0;
  }
}

async function writeSyncedLocalXp(
  points: number,
  userKey?: string,
): Promise<void> {
  const storageKey = await getSyncedLocalXpStorageKey(userKey);
  await AsyncStorage.setItem(
    storageKey,
    JSON.stringify({ points, updatedAt: Date.now() }),
  );
}

async function getCurrentUserIdentity() {
  if (!supabase) return null;

  try {
    const { data } = await supabase.auth.getSession();
    const user = data.session?.user;
    if (!user) return null;

    const displayNameFromMeta = user.user_metadata?.name;
    const displayNameFromEmail = user.email?.split("@")[0];
    const displayName =
      String(displayNameFromMeta || displayNameFromEmail || "User").trim() ||
      "User";

    return {
      id: user.id,
      email: user.email ?? "",
      displayName,
    };
  } catch {
    return null;
  }
}

/** Largest single increment the increment_leaderboard_score RPC accepts (must match the SQL function). */
const MAX_XP_PER_CALL = 2000;

/** Moves what was recorded as a guest on this device into the account. */
async function adoptGuestActivity(userId: string): Promise<void> {
  await withStorageLock(async () => {
    const guestRecords = await readRecordsForUser(GUEST_KEY);
    const guestBonus = await readMissionBonusPoints(GUEST_KEY);

    if (guestRecords.length > 0) {
      const own = await readRecordsForUser(userId);
      const ownIds = new Set(own.map((record) => record.id));
      const adopted = guestRecords
        .filter((record) => !ownIds.has(record.id))
        .map((record) => ({ ...record, pending: true }));
      await writeRecordsForUser(
        [...adopted, ...own].sort((a, b) => b.createdAt - a.createdAt),
        userId,
      );
      await AsyncStorage.removeItem(await getStorageKey(GUEST_KEY));
    }

    if (guestBonus > 0) {
      const own = await readMissionBonusPoints(userId);
      await writeMissionBonusPoints(own + guestBonus, userId);
      await AsyncStorage.removeItem(await getMissionBonusStorageKey(GUEST_KEY));
    }
  });
}

/** Uploads captures the database doesn't have yet (see 0008_capture_records.sql). */
async function uploadPendingCaptures(userId: string): Promise<void> {
  if (!supabase) return;

  const pending = await withStorageLock(async () => {
    let records = await readRecordsForUser(userId);
    // Records from older versions of the app have ids the database won't take.
    if (records.some((record) => record.pending && !UUID.test(record.id))) {
      records = records.map((record) =>
        record.pending && !UUID.test(record.id)
          ? { ...record, id: createId() }
          : record,
      );
      await writeRecordsForUser(records, userId);
    }
    return records.filter((record) => record.pending);
  });
  if (pending.length === 0) return;

  const { error } = await supabase.from("capture_records").upsert(
    pending.map((record) => ({
      id: record.id,
      // Satisfies the NOT NULL constraint; the BEFORE INSERT trigger
      // overwrites this with auth.uid(), so it can't be spoofed.
      user_id: userId,
      category: record.category,
      confidence: record.confidence,
      points: record.points,
      photo_uri: isDataUrl(record.uri) ? null : record.uri || null,
      created_at: new Date(record.createdAt).toISOString(),
    })),
    { onConflict: "id", ignoreDuplicates: true },
  );
  if (error) {
    console.error("[Captures] upload error:", error.message);
    return;
  }

  const uploaded = new Set(pending.map((record) => record.id));
  await withStorageLock(async () => {
    const records = await readRecordsForUser(userId);
    await writeRecordsForUser(
      records.map((record) =>
        uploaded.has(record.id) ? { ...record, pending: false } : record,
      ),
      userId,
    );
  });
}

/** XP recorded on this device that the server hasn't been told about. */
async function readOutstandingXp(userId: string): Promise<number> {
  const records = await readRecordsForUser(userId);
  const localTotal =
    records.reduce((sum, item) => sum + item.points, 0) +
    (await readMissionBonusPoints(userId));
  return Math.max(0, localTotal - (await readSyncedLocalXp(userId)));
}

/**
 * Sends outstanding XP through the `increment_leaderboard_score` Postgres RPC
 * (SECURITY DEFINER, see supabase/migrations/0002_security_policies.sql). RLS
 * denies direct writes; the RPC adds atomically and rejects any amount outside
 * 1..MAX_XP_PER_CALL. The local ledger only grows by what the server accepted,
 * so a failed call is retried by the next sync rather than lost.
 */
async function sendOutstandingXp(
  userId: string,
  displayName: string,
): Promise<void> {
  if (!supabase) return;

  let outstanding = await readOutstandingXp(userId);
  while (outstanding > 0) {
    const chunk = Math.min(outstanding, MAX_XP_PER_CALL);
    const { error } = await supabase.rpc("increment_leaderboard_score", {
      p_amount: chunk,
      p_display_name: displayName,
    });
    if (error) {
      console.error("[XP] increment_leaderboard_score error:", error.message);
      return;
    }

    await writeSyncedLocalXp((await readSyncedLocalXp(userId)) + chunk, userId);
    outstanding -= chunk;
  }
}

let syncQueue: Promise<void> = Promise.resolve();

/**
 * Brings the signed-in user's account up to date with this device. No-op for
 * guests. Runs one at a time: two at once would send the same XP twice.
 */
function syncWithServer(): Promise<void> {
  syncQueue = syncQueue
    .then(async () => {
      const identity = await getCurrentUserIdentity();
      if (!identity) return;
      await adoptGuestActivity(identity.id);
      await uploadPendingCaptures(identity.id);
      await sendOutstandingXp(identity.id, identity.displayName);
    })
    .catch((ex) => console.error("[Sync] failed:", ex));
  return syncQueue;
}

/** null = the server couldn't be read. */
async function readEcoXpFromDb(userId: string): Promise<number | null> {
  if (!supabase) return null;

  try {
    const { data, error } = await supabase
      .from("leaderboard_scores")
      .select("total_points")
      .eq("user_id", userId)
      .maybeSingle();
    return error ? null : Number(data?.total_points ?? 0);
  } catch {
    return null;
  }
}

/**
 * A signed-in user's EcoXP: the server's total (the last known one when
 * offline) plus whatever this device hasn't been able to send yet.
 */
export async function fetchUserEcoXpFromDb(userId: string): Promise<number> {
  await withTimeout(syncWithServer(), undefined);

  const cacheKey = `${LAST_DB_XP_KEY_PREFIX}:${normalizeKeyPart(userId)}`;
  const outstanding = await readOutstandingXp(userId);
  const dbXp = await withTimeout(readEcoXpFromDb(userId), null);
  try {
    if (dbXp === null) {
      return Number((await AsyncStorage.getItem(cacheKey)) ?? 0) + outstanding;
    }
    await AsyncStorage.setItem(cacheKey, String(dbXp));
  } catch {
    // The cached total is only a nicety for offline use.
  }
  return (dbXp ?? 0) + outstanding;
}

export async function saveCaptureRecord(
  uri: string,
  category: TrashCategory,
  confidence: number,
  userKey?: string,
): Promise<CaptureRecord> {
  const record: CaptureRecord = {
    id: createId(),
    uri,
    category,
    confidence: toConfidence(confidence),
    createdAt: Date.now(),
    points: 100,
    pending: true,
  };

  // Saved once it's on the device. The upload carries on in the background and
  // is retried by the next sync, so a slow or missing network costs nothing.
  await withStorageLock(async () => {
    const records = await readRecordsForUser(userKey);
    await writeRecordsForUser([record, ...records], userKey);
  });
  void syncWithServer();

  return record;
}

export async function awardMissionXp(
  points: number,
  userKey?: string,
): Promise<number> {
  const amount = Math.max(0, Number(points) || 0);
  const updated = await withStorageLock(async () => {
    const total = (await readMissionBonusPoints(userKey)) + amount;
    await writeMissionBonusPoints(total, userKey);
    return total;
  });
  await syncWithServer();

  return updated;
}

/** The best real players. Throws when the scores can't be loaded. */
export async function getGlobalLeaderboard(limit = 20): Promise<LeaderboardEntry[]> {
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("leaderboard_scores")
    .select("display_name,total_points")
    .gt("total_points", 0)
    .order("total_points", { ascending: false })
    .order("display_name")
    .limit(limit);
  if (error) throw error;

  return data.map((row, index) => ({
    rank: index + 1,
    name: row.display_name || "User",
    score: Number(row.total_points),
  }));
}

const CAPTURE_RECORDS_FETCH_LIMIT = 500;

/**
 * Fetch this signed-in user's capture history from the DB. RLS already
 * scopes `capture_records` to the caller's own rows, so no explicit
 * `user_id` filter is needed (same pattern as mission_claims reads).
 * Returns `null` (not `[]`) when the DB couldn't be reached at all, so the
 * caller can tell "genuinely zero captures" apart from "offline" and fall
 * back to the local cache only for the latter.
 */
async function fetchCaptureRecordsFromDb(): Promise<CaptureRecord[] | null> {
  if (!supabase) return null;

  try {
    const { data, error } = await supabase
      .from("capture_records")
      .select("id,category,confidence,points,photo_uri,created_at")
      .order("created_at", { ascending: false })
      .limit(CAPTURE_RECORDS_FETCH_LIMIT);

    if (error || !Array.isArray(data)) return null;

    return data.map((row) => ({
      id: row.id,
      uri: row.photo_uri ?? "",
      category: row.category as TrashCategory,
      confidence: Number(row.confidence),
      createdAt: new Date(row.created_at).getTime(),
      points: Number(row.points),
    }));
  } catch {
    return null;
  }
}

/**
 * A signed-in user's captures: the database plus anything not uploaded yet, or
 * the local copy when the database can't be reached. History from before
 * captures were stored in the database is queued for upload the first time.
 */
async function getRecordsForSignedInUser(
  userId: string,
): Promise<CaptureRecord[]> {
  // Read before the database: a capture uploaded in between is then in both
  // lists (and dropped from one) rather than in neither.
  const localRecords = await readRecordsForUser(userId);
  const dbRecords = await withTimeout(fetchCaptureRecordsFromDb(), null);
  if (dbRecords === null) return localRecords;

  if (dbRecords.length === 0 && localRecords.length > 0) {
    await withStorageLock(async () => {
      const records = await readRecordsForUser(userId);
      await writeRecordsForUser(
        records.map((record) => ({ ...record, pending: true })),
        userId,
      );
    });
    void syncWithServer();
    return localRecords;
  }

  const dbIds = new Set(dbRecords.map((record) => record.id));
  const localUris = new Map(localRecords.map(({ id, uri }) => [id, uri]));
  return [
    ...localRecords.filter((record) => record.pending && !dbIds.has(record.id)),
    ...dbRecords.map((record) => ({
      ...record,
      uri: record.uri || localUris.get(record.id) || "",
    })),
  ].sort((a, b) => b.createdAt - a.createdAt);
}

function dayKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function calculateStreak(records: CaptureRecord[]): number {
  const days = new Set(
    records.map((record) => dayKey(new Date(record.createdAt))),
  );

  let streak = 0;
  const cursor = new Date();
  // Today isn't over: the streak only breaks after a full day without a capture.
  if (!days.has(dayKey(cursor))) cursor.setDate(cursor.getDate() - 1);

  while (days.has(dayKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  return streak;
}

export async function getCaptureStats(
  userKey?: string,
  leaderboardTotal?: number,
) {
  const identity = await getCurrentUserIdentity();
  const records = identity
    ? await getRecordsForSignedInUser(identity.id)
    : await readRecordsForUser(userKey);
  const total = records.length;
  const capturePoints = records.reduce((sum, record) => sum + record.points, 0);
  const missionBonusPoints = await readMissionBonusPoints(userKey);
  const localPoints = capturePoints + missionBonusPoints;
  const totalPoints =
    typeof leaderboardTotal === "number" && leaderboardTotal >= localPoints
      ? leaderboardTotal
      : localPoints;

  const now = new Date();
  const startOfDay = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    0,
    0,
    0,
    0,
  ).getTime();
  // Monday, like the weekly missions (getPeriodKey in missions.ts).
  const startOfWeek = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - ((now.getDay() + 6) % 7),
    0,
    0,
    0,
    0,
  ).getTime();
  const today = records.filter((record) => record.createdAt >= startOfDay);
  const recent = records.filter((record) => record.createdAt >= startOfWeek);

  const breakdown = CATEGORIES.map((category) => {
    const count = records.filter(
      (record) => record.category === category,
    ).length;
    const percent = total > 0 ? Math.round((count / total) * 100) : 0;

    return {
      category,
      count,
      percent,
      colors: CATEGORY_COLORS[category],
    };
  }).sort((a, b) => b.count - a.count);

  return {
    total,
    todayCount: today.length,
    weekCount: recent.length,
    missionBonusPoints,
    totalPoints,
    streak: calculateStreak(records),
    weeklyRate: Number((recent.length / 7).toFixed(1)),
    breakdown,
    recentPhotos: records.filter((record) => record.uri).slice(0, RECENT_PHOTOS),
  };
}
