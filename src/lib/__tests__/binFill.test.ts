import { describe, expect, it } from "vitest";
import { addItemsToFill, FILL_STALE_AFTER_MS, getFillLevel, getRoomFor, pickBestBin } from "../binFill";
import type { BinMarker } from "../bins";

const NOW = Date.parse("2026-12-22T12:00:00Z");
const FRESH = new Date(NOW - 60_000).toISOString();

function makeBin(overrides: Partial<BinMarker> = {}): BinMarker {
  return {
    id: "bin",
    latitude: 42.66,
    longitude: 21.16,
    source: "manual",
    isOfficial: false,
    kind: null,
    name: null,
    capacityLiters: 1100,
    fillPercent: 0,
    fillUpdatedAt: FRESH,
    currentStatus: null,
    statusUpdatedAt: null,
    ...overrides,
  };
}

describe("getFillLevel", () => {
  it.each([
    [0, "empty"],
    [34, "empty"],
    [35, "half"],
    [84, "half"],
    [85, "full"],
    [100, "full"],
  ])("puts %i%% in the %s level", (fillPercent, level) => {
    expect(getFillLevel(makeBin({ fillPercent }), NOW)).toBe(level);
  });

  it("is unknown without a report, and once the last one is stale", () => {
    expect(getFillLevel(makeBin({ fillPercent: null, fillUpdatedAt: null }), NOW)).toBe("unknown");
    const stale = new Date(NOW - FILL_STALE_AFTER_MS - 1).toISOString();
    expect(getFillLevel(makeBin({ fillPercent: 100, fillUpdatedAt: stale }), NOW)).toBe("unknown");
  });
});

describe("getRoomFor", () => {
  it("estimates bottles and cans from the free volume", () => {
    expect(getRoomFor(makeBin(), NOW)).toEqual({ capacityLiters: 1100, bottles: 1220, cans: 1830 });
    expect(getRoomFor(makeBin({ fillPercent: 50 }), NOW).bottles).toBe(610);
    expect(getRoomFor(makeBin({ fillPercent: 100 }), NOW).bottles).toBe(0);
  });

  it("assumes a street basket when the capacity is unknown", () => {
    expect(getRoomFor(makeBin({ capacityLiters: null }), NOW)).toEqual({ capacityLiters: 50, bottles: 55, cans: 83 });
  });
});

describe("addItemsToFill", () => {
  it("adds the volume of the items and stops at 100", () => {
    expect(addItemsToFill(makeBin({ capacityLiters: 50, fillPercent: 50 }), 10)).toBeCloseTo(68);
    expect(addItemsToFill(makeBin({ capacityLiters: 50, fillPercent: 95 }), 50)).toBe(100);
  });

  it("keeps an unknown level unknown", () => {
    expect(addItemsToFill(makeBin({ fillPercent: null }), 5)).toBeNull();
  });
});

describe("pickBestBin", () => {
  const here = { latitude: 42.66, longitude: 21.16 };
  const near = { latitude: 42.6601 };
  const far = { latitude: 42.67 };

  it("skips a full or damaged bin for one further away", () => {
    const open = makeBin({ id: "open", ...far });
    expect(pickBestBin([makeBin({ id: "full", ...near, fillPercent: 100 }), open], here, NOW)?.id).toBe("open");
    expect(pickBestBin([makeBin({ id: "broken", ...near, currentStatus: "damaged" }), open], here, NOW)?.id).toBe("open");
  });

  it("still offers the nearest bin when every bin is full", () => {
    const bins = [makeBin({ id: "far", ...far, fillPercent: 100 }), makeBin({ id: "near", ...near, fillPercent: 100 })];
    expect(pickBestBin(bins, here, NOW)?.id).toBe("near");
  });

  it("returns null without bins", () => {
    expect(pickBestBin([], here, NOW)).toBeNull();
  });
});
