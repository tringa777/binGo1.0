import { beforeEach, describe, expect, it, vi } from "vitest";
import { applyReport, loadBins, OFFICIAL_BINS, removeBinFromDatabase, withOfficialBins } from "../bins";
import { clearMockAsyncStorage } from "./setup";

const mocks = vi.hoisted(() => ({ from: vi.fn(), select: vi.fn() }));
vi.mock("../supabase", () => ({ supabase: { from: mocks.from } }));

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
