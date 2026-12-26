import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyReport,
  loadBins,
  OFFICIAL_BINS,
  removeBinFromDatabase,
  subscribeToBinsRealtimeUpdates,
  withOfficialBins,
} from "../bins";
import { clearMockAsyncStorage } from "./setup";

const mocks = vi.hoisted(() => ({ from: vi.fn(), select: vi.fn(), channel: vi.fn(), removeChannel: vi.fn() }));
vi.mock("../supabase", () => ({ supabase: mocks }));

const legacyRow = {
  id: "bin-1",
  latitude: 42.65,
  longitude: 21.15,
  source: "manual",
  current_status: "full",
  status_updated_at: "2026-12-22T10:00:00Z",
};

beforeEach(() => {
  clearMockAsyncStorage();
  mocks.from.mockReset().mockReturnValue({ select: mocks.select });
  mocks.select.mockReset();
});

describe("official bins", () => {
  it("ships unique, locked bins that are all around Prishtina", () => {
    expect(OFFICIAL_BINS.length).toBeGreaterThan(50);
    expect(new Set(OFFICIAL_BINS.map((bin) => bin.id)).size).toBe(OFFICIAL_BINS.length);
    for (const bin of OFFICIAL_BINS) {
      expect(bin.isOfficial).toBe(true);
      expect(bin.latitude).toBeGreaterThan(42.5);
      expect(bin.latitude).toBeLessThan(42.8);
      expect(bin.longitude).toBeGreaterThan(21.0);
      expect(bin.longitude).toBeLessThan(21.4);
    }
  });

  it("can't be removed, and the database isn't even asked", async () => {
    expect(await removeBinFromDatabase(OFFICIAL_BINS[0].id)).toBe(false);
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it("prefers the database's copy, which knows the fill level", () => {
    const fromDatabase = { ...OFFICIAL_BINS[0], fillPercent: 50 };
    const merged = withOfficialBins([fromDatabase]);
    expect(merged).toHaveLength(OFFICIAL_BINS.length);
    expect(merged.find((bin) => bin.id === fromDatabase.id)?.fillPercent).toBe(50);
  });
});

describe("loadBins", () => {
  it("still works on a database without migration 0010", async () => {
    mocks.select
      .mockResolvedValueOnce({ data: null, error: { code: "42703" } })
      .mockResolvedValueOnce({ data: [legacyRow], error: null });

    const bins = await loadBins();
    expect(bins).toHaveLength(OFFICIAL_BINS.length + 1);
    expect(bins[0]).toMatchObject({ id: "bin-1", isOfficial: false, fillPercent: 100 });
  });

  it("falls back to the last known bins when offline", async () => {
    mocks.select.mockResolvedValueOnce({ data: [legacyRow], error: null });
    await loadBins();
    mocks.select.mockRejectedValueOnce(new Error("offline"));
    expect((await loadBins())[0].id).toBe("bin-1");
  });
});

describe("subscribeToBinsRealtimeUpdates", () => {
  function subscribe() {
    let change = () => {};
    let setStatus: (status: string) => void = () => {};
    const channel = {
      on: vi.fn((_type, _filter, callback) => ((change = callback), channel)),
      subscribe: vi.fn((callback) => ((setStatus = callback), channel)),
    };
    mocks.channel.mockReturnValue(channel);
    const onUpdate = vi.fn();
    const unsubscribe = subscribeToBinsRealtimeUpdates(onUpdate);
    return { onUpdate, unsubscribe, change: () => change(), setStatus: (status: string) => setStatus(status) };
  }
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

  it("catches up on what changed while it was connecting", async () => {
    mocks.select.mockResolvedValue({ data: [legacyRow], error: null });
    const { onUpdate, setStatus, unsubscribe } = subscribe();
    setStatus("SUBSCRIBED");
    await flush();
    expect(onUpdate.mock.calls[0][0][0].id).toBe("bin-1");
    unsubscribe?.();
  });

  it("keeps what is on screen when reloading fails", async () => {
    mocks.select.mockRejectedValue(new Error("offline"));
    const { change, onUpdate, unsubscribe } = subscribe();
    change();
    await flush();
    expect(onUpdate).not.toHaveBeenCalled();
    unsubscribe?.();
  });

  it("ignores a slow answer that a newer one has overtaken", async () => {
    let answerFirst: (value: unknown) => void = () => {};
    mocks.select
      .mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)))
      .mockResolvedValueOnce({ data: [{ ...legacyRow, current_status: null }], error: null });
    const { change, onUpdate, unsubscribe } = subscribe();
    change();
    change();
    await flush();
    answerFirst({ data: [legacyRow], error: null });
    await flush();
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(onUpdate.mock.calls[0][0][0].currentStatus).toBeNull();
    unsubscribe?.();
  });
});

describe("applyReport", () => {
  const bin = { ...OFFICIAL_BINS[0], currentStatus: "damaged" as const };
  const at = "2026-12-22T12:00:00Z";

  it("sets the level each report stands for", () => {
    expect(applyReport(bin, "clean", at)).toMatchObject({ fillPercent: 0, currentStatus: null });
    expect(applyReport(bin, "full", at)).toMatchObject({ fillPercent: 100, currentStatus: "full" });
  });

  it("keeps a damaged bin damaged when it's reported half full", () => {
    expect(applyReport(bin, "half", at)).toMatchObject({ fillPercent: 50, currentStatus: "damaged" });
  });

  it("doesn't touch the level when a bin is reported damaged", () => {
    expect(applyReport({ ...bin, fillPercent: 50 }, "damaged", at).fillPercent).toBe(50);
  });
});
