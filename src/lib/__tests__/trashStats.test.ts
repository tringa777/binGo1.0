import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { clearMockAsyncStorage } from "./setup";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  rpc: vi.fn(),
  from: vi.fn(),
}));

vi.mock("../supabase", () => ({
  supabase: {
    auth: { getSession: mocks.getSession },
    rpc: mocks.rpc,
    from: mocks.from,
  },
}));

function makeQueryBuilder(result: { data: any; error: any }) {
  const builder: any = {
    select: vi.fn(() => builder),
    eq: vi.fn(() => builder),
    gt: vi.fn(() => builder),
    order: vi.fn(() => builder),
    limit: vi.fn(() => builder),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    single: vi.fn(() => Promise.resolve(result)),
    then: (resolve: any, reject: any) => Promise.resolve(result).then(resolve, reject),
  };
  return builder;
}

/** Enough of a server to check what reaches it, and to take it offline. */
function fakeServer() {
  const server = { online: true, xp: 0, rows: new Map<string, any>() };
  const offline = { data: null, error: { message: "Failed to fetch" } };
  mocks.rpc.mockImplementation(async (_name: string, args: any) => {
    if (!server.online) return offline;
    server.xp += args.p_amount;
    return { data: server.xp, error: null };
  });
  mocks.from.mockImplementation((table: string) => {
    if (!server.online) return { ...makeQueryBuilder(offline), upsert: async () => offline };
    if (table === "leaderboard_scores") return makeQueryBuilder({ data: { total_points: server.xp }, error: null });
    return {
      ...makeQueryBuilder({ data: [...server.rows.values()], error: null }),
      upsert: async (rows: any[]) => {
        for (const row of rows) if (!server.rows.has(row.id)) server.rows.set(row.id, row);
        return { error: null };
      },
    };
  });
  return server;
}

const SESSION_USER = {
  data: {
    session: {
      user: { id: "user-1", email: "test@example.com", user_metadata: { name: "Testy" } },
    },
  },
};
const NO_SESSION = { data: { session: null } };

beforeEach(() => {
  clearMockAsyncStorage();
  mocks.getSession.mockReset();
  mocks.rpc.mockReset();
  mocks.from.mockReset();
});

describe("awardMissionXp", () => {
  it("sends the reward amount to the atomic RPC with the user's display name", async () => {
    mocks.getSession.mockResolvedValue(SESSION_USER);
    mocks.rpc.mockResolvedValue({ data: 220, error: null });
    mocks.from.mockReturnValue(makeQueryBuilder({ data: [], error: null }));

    const { awardMissionXp } = await import("../trashStats");
    await awardMissionXp(120, "user-1");

    expect(mocks.rpc).toHaveBeenCalledWith("increment_leaderboard_score", {
      p_amount: 120,
      p_display_name: "Testy",
    });
  });

  it("never sends more than MAX_XP_PER_CALL (2000) in one RPC call, even if asked to", async () => {
    mocks.getSession.mockResolvedValue(SESSION_USER);
    mocks.rpc.mockResolvedValue({ data: 2000, error: null });
    mocks.from.mockReturnValue(makeQueryBuilder({ data: [], error: null }));

    const { awardMissionXp } = await import("../trashStats");
    await awardMissionXp(999999, "user-1");

    const call = mocks.rpc.mock.calls[0];
    expect(call[1].p_amount).toBeLessThanOrEqual(2000);
  });

  it("does not call the RPC at all when there is no session (guest)", async () => {
    mocks.getSession.mockResolvedValue(NO_SESSION);

    const { awardMissionXp } = await import("../trashStats");
    await awardMissionXp(100, "guest");

    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

describe("fetchUserEcoXpFromDb", () => {
  it("returns the server's total", async () => {
    mocks.from.mockReturnValue(makeQueryBuilder({ data: { total_points: 777 }, error: null }));

    const { fetchUserEcoXpFromDb } = await import("../trashStats");
    expect(await fetchUserEcoXpFromDb("user-1")).toBe(777);
  });
});

describe("getGlobalLeaderboard", () => {
  it("ranks the players the server returns, and nobody else", async () => {
    mocks.from.mockReturnValue(
      makeQueryBuilder({
        data: [
          { display_name: "Arta", total_points: 500 },
          { display_name: "Blerim", total_points: 100 },
        ],
        error: null,
      }),
    );

    const { getGlobalLeaderboard } = await import("../trashStats");
    expect(await getGlobalLeaderboard(10)).toEqual([
      { rank: 1, name: "Arta", score: 500 },
      { rank: 2, name: "Blerim", score: 100 },
    ]);
  });

  it("fails when the scores can't be loaded, so the screen can say so", async () => {
    mocks.from.mockReturnValue(makeQueryBuilder({ data: null, error: new Error("boom") }));

    const { getGlobalLeaderboard } = await import("../trashStats");
    await expect(getGlobalLeaderboard(10)).rejects.toThrow("boom");
  });
});

describe("captures", () => {
  const load = async (userKey = "user-1") => {
    const { fetchUserEcoXpFromDb, getCaptureStats } = await import("../trashStats");
    const xp = userKey === "guest" ? undefined : await fetchUserEcoXpFromDb(userKey);
    return getCaptureStats(userKey, xp);
  };

  it("keeps offline captures and sends each of them once when back online", async () => {
    mocks.getSession.mockResolvedValue(SESSION_USER);
    const server = fakeServer();
    const { saveCaptureRecord } = await import("../trashStats");

    await saveCaptureRecord("file://1", "plastic", 0.9, "user-1");
    expect(await load()).toMatchObject({ total: 1, totalPoints: 100 });

    server.online = false;
    await saveCaptureRecord("file://2", "glass", 0.8, "user-1");
    expect(await load()).toMatchObject({ total: 2, totalPoints: 200, todayCount: 2 });
    expect(server.xp).toBe(100);

    server.online = true;
    await saveCaptureRecord("file://3", "ewaste", 1, "user-1");
    expect(await load()).toMatchObject({ total: 3, totalPoints: 300 });
    await load();
    expect(server.xp).toBe(300);
    expect(server.rows.size).toBe(3);
  });

  it("moves guest captures and mission XP into the account once", async () => {
    mocks.getSession.mockResolvedValue(NO_SESSION);
    const server = fakeServer();
    const { saveCaptureRecord, awardMissionXp } = await import("../trashStats");
    await saveCaptureRecord("file://1", "paper", 0.9, "guest");
    await awardMissionXp(120, "guest");
    expect(await load("guest")).toMatchObject({ total: 1, totalPoints: 220 });
    expect(server.xp).toBe(0);

    mocks.getSession.mockResolvedValue(SESSION_USER);
    expect(await load()).toMatchObject({ total: 1, totalPoints: 220 });
    await load();
    expect(server.xp).toBe(220);
    expect(server.rows.size).toBe(1);

    mocks.getSession.mockResolvedValue(NO_SESSION);
    expect(await load("guest")).toMatchObject({ total: 0, totalPoints: 0 });
  });

  it("never sends a browser photo to the database, and stores only the newest", async () => {
    mocks.getSession.mockResolvedValue(SESSION_USER);
    const server = fakeServer();
    const { saveCaptureRecord } = await import("../trashStats");
    for (let i = 0; i < 5; i++) await saveCaptureRecord("data:image/jpeg;base64,AAAA", "metal", 1, "user-1");

    const stats = await load();
    expect(stats.total).toBe(5);
    expect(stats.recentPhotos).toHaveLength(3);
    expect([...server.rows.values()].every((row) => row.photo_uri === null)).toBe(true);
  });

  it("tells the caller when the device can't store the capture", async () => {
    mocks.getSession.mockResolvedValue(NO_SESSION);
    const { default: AsyncStorage } = await import("@react-native-async-storage/async-storage");
    vi.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error("full")).mockRejectedValueOnce(new Error("full"));
    const { saveCaptureRecord } = await import("../trashStats");
    await expect(saveCaptureRecord("file://1", "paper", 1, "guest")).rejects.toThrow("full");
  });
});

describe("weeks and streaks", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("counts Monday to Sunday, and keeps a streak alive until the day is over", async () => {
    mocks.getSession.mockResolvedValue(NO_SESSION);
    vi.useFakeTimers({ toFake: ["Date"] });
    const { saveCaptureRecord, getCaptureStats } = await import("../trashStats");

    vi.setSystemTime(new Date(2026, 11, 25, 12)); // Friday
    await saveCaptureRecord("file://1", "paper", 1, "guest");
    vi.setSystemTime(new Date(2026, 11, 26, 12));
    await saveCaptureRecord("file://2", "paper", 1, "guest");

    vi.setSystemTime(new Date(2026, 11, 27, 12)); // Sunday, nothing scanned yet
    expect(await getCaptureStats("guest")).toMatchObject({ weekCount: 2, todayCount: 0, streak: 2 });
    await saveCaptureRecord("file://3", "paper", 1, "guest");

    vi.setSystemTime(new Date(2026, 11, 28, 12)); // Monday
    expect(await getCaptureStats("guest")).toMatchObject({ weekCount: 0, streak: 3 });
    vi.setSystemTime(new Date(2026, 11, 29, 12));
    expect(await getCaptureStats("guest")).toMatchObject({ streak: 0 });
  });
});
