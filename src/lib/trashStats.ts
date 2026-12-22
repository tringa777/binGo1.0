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
};

export type LeaderboardEntry = {
  rank: number;
  name: string;
  score: number;
};

const STORAGE_KEY_PREFIX = "bingo:capture-records:v2";
const MISSION_BONUS_STORAGE_KEY_PREFIX = "bingo:mission-bonus:v1";
const SYNCED_LOCAL_XP_KEY_PREFIX = "bingo:synced-local-xp:v1";

// Static NPC players for leaderboard benchmarks
const NPC_PLAYERS: LeaderboardEntry[] = [
  { rank: 0, name: "Erina", score: 289200 },
  { rank: 0, name: "Art", score: 253000 },
  { rank: 0, name: "Kenan", score: 250000 },
];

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

async function readRecordsForUser(userKey?: string): Promise<CaptureRecord[]> {
  const storageKey = await getStorageKey(userKey);
  try {
    const raw = await AsyncStorage.getItem(storageKey);
    if (!raw) return [];

    const parsed = JSON.parse(raw) as CaptureRecord[];
    if (!Array.isArray(parsed)) return [];

    return parsed.filter((record) =>
      Boolean(record?.id && record?.uri && record?.category),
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
  await AsyncStorage.setItem(storageKey, JSON.stringify(records));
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

/**
 * Atomically increment the current user's EcoXP via the
 * `increment_leaderboard_score` Postgres RPC (SECURITY DEFINER — see
 * supabase/migrations/0002_security_policies.sql). The client can no longer
 * write leaderboard_scores.total_points directly: RLS denies it. The RPC
 * does a single atomic `total_points = total_points + amount`, so concurrent
 * writes (two devices, retries) can no longer clobber each other, and the
 * server rejects any amount outside 1..MAX_XP_PER_CALL.
 */
async function incrementUserEcoXpInDb(
  amount: number,
  userKey?: string,
): Promise<number | null> {
  if (!supabase || amount <= 0) return null;

  const identity = await getCurrentUserIdentity();
  if (!identity) return null;

  const clamped = Math.min(amount, MAX_XP_PER_CALL);

  try {
    const { data, error } = await supabase.rpc("increment_leaderboard_score", {
      p_amount: clamped,
      p_display_name: identity.displayName,
    });

    if (error) {
      console.error("[XP] increment_leaderboard_score error:", error.message);
      return null;
    }

    const newTotal = Number(data ?? 0);

    // Keep the local "how much have we synced" ledger in step so
    // syncCurrentUserLeaderboardScore() only ever sends the outstanding delta.
    const records = await readRecordsForUser(userKey);
    const missionBonusPoints = await readMissionBonusPoints(userKey);
    const localTotal =
      records.reduce((sum, item) => sum + item.points, 0) + missionBonusPoints;
    await writeSyncedLocalXp(localTotal, userKey);

    return newTotal;
  } catch (ex) {
    console.error("[XP] incrementUserEcoXpInDb exception:", ex);
    return null;
  }
}

/**
 * Catch up any locally-recorded XP that never made it to the server (e.g. a
 * previous increment call failed while offline). Sends the outstanding
 * delta in chunks of at most MAX_XP_PER_CALL through the same atomic,
 * validated RPC as incrementUserEcoXpInDb.
 */
async function syncCurrentUserLeaderboardScore(
  userKey?: string,
): Promise<void> {
  if (!supabase) return;

  const identity = await getCurrentUserIdentity();
  if (!identity) return;

  const records = await readRecordsForUser(userKey);
  const missionBonusPoints = await readMissionBonusPoints(userKey);
  const localTotal =
    records.reduce((sum, item) => sum + item.points, 0) + missionBonusPoints;

  const syncedLocalXp = await readSyncedLocalXp(userKey);
  let outstanding = Math.max(0, localTotal - syncedLocalXp);
  if (outstanding <= 0) return;

  try {
    let synced = syncedLocalXp;
    while (outstanding > 0) {
      const chunk = Math.min(outstanding, MAX_XP_PER_CALL);
      const { error } = await supabase.rpc("increment_leaderboard_score", {
        p_amount: chunk,
        p_display_name: identity.displayName,
      });

      if (error) {
        console.error("[XP] sync increment error:", error.message);
        break;
      }

      synced += chunk;
      outstanding -= chunk;
      await writeSyncedLocalXp(synced, userKey);
    }
  } catch (ex) {
    console.error("[XP] syncCurrentUserLeaderboardScore exception:", ex);
  }
}

/**
 * Fetch authoritative EcoXP for a user from the DB.
 * Reads `display_exp` first (UNRESTRICTED, no RLS), falls back to
 * `leaderboard_scores` so older users without a display_exp row still work.
 */
export async function fetchUserEcoXpFromDb(userId: string): Promise<number> {
  if (!supabase) return 0;

  try {
    // Primary: display_exp (UNRESTRICTED – always readable)
    const { data: displayRow } = await supabase
      .from("display_exp")
      .select("ecoxp")
      .eq("user_id", userId)
      .maybeSingle();

    const displayXp = Number(displayRow?.ecoxp ?? 0);
    if (displayXp > 0) return displayXp;

    // Fallback: leaderboard_scores
    const { data: lbRow } = await supabase
      .from("leaderboard_scores")
      .select("total_points")
      .eq("user_id", userId)
      .maybeSingle();

    return Number(lbRow?.total_points ?? 0);
  } catch {
    return 0;
  }
}

/**
 * Insert one capture into `capture_records` (server-side source of truth
 * for a signed-in user's Profile stats — see 0008_capture_records.sql).
 * No-op for guests (no auth.uid() to attach the row to) or when offline;
 * the local write in saveCaptureRecord() below is what keeps the app usable
 * in both cases.
 */
async function insertCaptureRecordToDb(record: CaptureRecord): Promise<boolean> {
  if (!supabase) return false;

  const identity = await getCurrentUserIdentity();
  if (!identity) return false;

  try {
    // user_id is supplied to satisfy the column's NOT NULL constraint, but
    // the BEFORE INSERT trigger (set_capture_record_user_id) unconditionally
    // overwrites it with auth.uid() — a client can never spoof another
    // user's id here, same guarantee as bins.created_by / bin_reports.reported_by.
    const { error } = await supabase.from("capture_records").insert({
      user_id: identity.id,
      category: record.category,
      confidence: record.confidence,
      points: record.points,
      photo_uri: record.uri || null,
      created_at: new Date(record.createdAt).toISOString(),
    });
    return !error;
  } catch {
    return false;
  }
}

export async function saveCaptureRecord(
  uri: string,
  category: TrashCategory,
  confidence: number,
  userKey?: string,
): Promise<CaptureRecord> {
  const record: CaptureRecord = {
    id: `${Date.now()}-${Math.round(Math.random() * 1_000_000)}`,
    uri,
    category,
    confidence: toConfidence(confidence),
    createdAt: Date.now(),
    points: 100,
  };

  // Local write always happens first — it's the only record a guest ever
  // gets, and it keeps the capture usable immediately even if the DB write
  // below fails (offline, transient error).
  const records = await readRecordsForUser(userKey);
  records.unshift(record);

  const trimmedRecords = records.slice(0, 300);
  await writeRecordsForUser(trimmedRecords, userKey);
  await incrementUserEcoXpInDb(record.points, userKey);
  await insertCaptureRecordToDb(record);

  return record;
}

export async function awardMissionXp(
  points: number,
  userKey?: string,
): Promise<number> {
  const amount = Math.max(0, Number(points) || 0);
  const current = await readMissionBonusPoints(userKey);
  const updated = current + amount;
  await writeMissionBonusPoints(updated, userKey);

  const dbTotal = await incrementUserEcoXpInDb(amount, userKey);
  if (dbTotal === null) {
    await syncCurrentUserLeaderboardScore(userKey);
  }

  return updated;
}

export async function getGlobalLeaderboard(
  limit = 20,
): Promise<LeaderboardEntry[]> {
  if (!supabase) {
    // If no Supabase, return only NPCs with proper ranking
    const sorted = [...NPC_PLAYERS].sort((a, b) => b.score - a.score);
    return sorted.slice(0, limit).map((entry, index) => ({
      ...entry,
      rank: index + 1,
    }));
  }

  try {
    const { data, error } = await supabase
      .from("leaderboard_scores")
      .select("display_name,total_points")
      .order("total_points", { ascending: false })
      .limit(limit * 2); // Fetch extra to account for NPCs

    if (error || !Array.isArray(data)) {
      // If fetch fails, return only NPCs with proper ranking
      const sorted = [...NPC_PLAYERS].sort((a, b) => b.score - a.score);
      return sorted.slice(0, limit).map((entry, index) => ({
        ...entry,
        rank: index + 1,
      }));
    }

    // Convert real users to LeaderboardEntry format
    const realUsers = data
      .map((row) => ({
        rank: 0, // Will be set after sorting
        name: String(row.display_name || "User"),
        score: Number(row.total_points || 0),
      }))
      .filter((row) => row.score >= 0);

    // Combine real users with NPC players
    const combinedList = [...realUsers, ...NPC_PLAYERS];

    // Sort by score descending, then by name for stable ordering
    const sorted = combinedList.sort((a, b) => {
      if (b.score !== a.score) {
        return b.score - a.score;
      }
      return a.name.localeCompare(b.name);
    });

    // Add proper ranking and return top N
    return sorted.slice(0, limit).map((entry, index) => ({
      ...entry,
      rank: index + 1,
    }));
  } catch {
    // On any error, return NPCs with proper ranking
    const sorted = [...NPC_PLAYERS].sort((a, b) => b.score - a.score);
    return sorted.slice(0, limit).map((entry, index) => ({
      ...entry,
      rank: index + 1,
    }));
  }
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

/** One INSERT with multiple rows is a single atomic statement in Postgres. */
async function migrateRecordsToDb(records: CaptureRecord[], userId: string): Promise<void> {
  if (!supabase || records.length === 0) return;

  try {
    await supabase.from("capture_records").insert(
      records.map((record) => ({
        // Satisfies the NOT NULL constraint; the BEFORE INSERT trigger
        // overwrites this with auth.uid() regardless (see insertCaptureRecordToDb).
        user_id: userId,
        category: record.category,
        confidence: record.confidence,
        points: record.points,
        photo_uri: record.uri || null,
        created_at: new Date(record.createdAt).toISOString(),
      })),
    );
  } catch {
    // Best-effort — if this fails, the DB just stays empty and the next
    // getCaptureStats() call retries the same migration.
  }
}

// Guards against Home and Profile both racing to migrate the same local
// history into the DB the moment a user first opens the app post-upgrade.
let migrationInFlight: Promise<void> | null = null;

/**
 * Resolves the record set a signed-in user's stats should be computed from:
 * the DB when reachable, migrating any pre-existing local-only history into
 * it exactly once (so upgrading to this feature doesn't silently zero out
 * a user's real past activity), or the local cache as a last resort when
 * the DB can't be reached at all.
 */
async function getRecordsForSignedInUser(userId: string, userKey?: string): Promise<CaptureRecord[]> {
  const dbRecords = await fetchCaptureRecordsFromDb();
  if (dbRecords === null) {
    return readRecordsForUser(userKey);
  }

  if (dbRecords.length === 0) {
    const localRecords = await readRecordsForUser(userKey);
    if (localRecords.length > 0) {
      if (!migrationInFlight) {
        migrationInFlight = migrateRecordsToDb(localRecords, userId);
      }
      await migrationInFlight;
      return localRecords;
    }
  }

  return dbRecords;
}

function calculateStreak(records: CaptureRecord[]): number {
  if (records.length === 0) return 0;

  const days = new Set(
    records.map((record) => {
      const date = new Date(record.createdAt);
      return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
    }),
  );

  let streak = 0;
  const cursor = new Date();

  while (true) {
    const key = `${cursor.getFullYear()}-${cursor.getMonth()}-${cursor.getDate()}`;
    if (!days.has(key)) break;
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
    ? await getRecordsForSignedInUser(identity.id, userKey)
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
  const startOfWeek = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - now.getDay(),
    0,
    0,
    0,
    0,
  ).getTime();
  const todayCount = records.filter(
    (record) => record.createdAt >= startOfDay,
  ).length;
  const weekCount = records.filter(
    (record) => record.createdAt >= startOfWeek,
  ).length;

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

  const recent = records.filter((record) => record.createdAt >= startOfWeek);

  return {
    total,
    todayCount,
    weekCount,
    missionBonusPoints,
    totalPoints,
    streak: calculateStreak(records),
    weeklyRate: Number((recent.length / 7).toFixed(1)),
    breakdown,
    recentPhotos: records.slice(0, 3),
  };
}
