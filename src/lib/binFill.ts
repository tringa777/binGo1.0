import type { BinMarker } from "./bins";
import { distanceInMeters } from "./geo";

/**
 * How full a bin is, estimated from what people report and log in the app.
 * There are no sensors: a report sets the level (empty 0, half 50, full 100)
 * and every item logged afterwards adds its volume. The same rules run in
 * the database, see supabase/migrations/0010_bin_fill_and_official_bins.sql.
 */
export type FillLevel = "empty" | "half" | "full" | "unknown";

/** A street basket. Used when a bin's real capacity isn't recorded. */
export const DEFAULT_CAPACITY_LITERS = 50;

/**
 * Bin space one uncrushed item takes, air gaps included: a 0.5 L PET bottle
 * displaces about 0.55 L, a 0.33 L can about 0.37 L, and loose items fill
 * roughly 60% of the space they are thrown into.
 */
export const LITERS_PER_BOTTLE = 0.9;
export const LITERS_PER_CAN = 0.6;

export const HALF_FROM_PERCENT = 35;
export const FULL_FROM_PERCENT = 85;

/** Bins get emptied, so an old report no longer says anything. */
export const FILL_STALE_AFTER_MS = 48 * 60 * 60 * 1000;

type FillSource = Pick<BinMarker, "fillPercent" | "fillUpdatedAt">;
type CapacitySource = FillSource & Pick<BinMarker, "capacityLiters">;

/** The estimated percentage, or null when nothing recent is known. */
export function getFillPercent(bin: FillSource, now = Date.now()): number | null {
  if (bin.fillPercent === null || !bin.fillUpdatedAt) return null;
  if (now - new Date(bin.fillUpdatedAt).getTime() > FILL_STALE_AFTER_MS) return null;
  return Math.round(Math.max(0, Math.min(100, bin.fillPercent)));
}

export function getFillLevel(bin: FillSource, now = Date.now()): FillLevel {
  const percent = getFillPercent(bin, now);
  if (percent === null) return "unknown";
  if (percent >= FULL_FROM_PERCENT) return "full";
  if (percent >= HALF_FROM_PERCENT) return "half";
  return "empty";
}

/** Rounds down to a number that doesn't pretend to be exact. */
function roundEstimate(count: number): number {
  if (count >= 100) return Math.floor(count / 10) * 10;
  return Math.floor(count);
}

/** Bottles or cans that still fit. An unknown level counts as an empty bin. */
export function getRoomFor(bin: CapacitySource, now = Date.now()) {
  const capacity = bin.capacityLiters ?? DEFAULT_CAPACITY_LITERS;
  const free = capacity * (1 - (getFillPercent(bin, now) ?? 0) / 100);
  return {
    capacityLiters: capacity,
    bottles: roundEstimate(free / LITERS_PER_BOTTLE),
    cans: roundEstimate(free / LITERS_PER_CAN),
  };
}

export function addItemsToFill(bin: CapacitySource, items: number): number | null {
  if (bin.fillPercent === null) return null;
  const capacity = bin.capacityLiters ?? DEFAULT_CAPACITY_LITERS;
  return Math.min(100, bin.fillPercent + (100 * items * LITERS_PER_BOTTLE) / capacity);
}

/**
 * The closest bin worth walking to: full and damaged bins are skipped, unless
 * there is nothing else.
 */
export function pickBestBin<T extends BinMarker>(
  bins: T[],
  from: { latitude: number; longitude: number },
  now = Date.now(),
): T | null {
  const nearest = (list: T[]) => {
    let best: T | null = null;
    let bestDistance = Infinity;
    for (const bin of list) {
      const distance = distanceInMeters(from.latitude, from.longitude, bin.latitude, bin.longitude);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = bin;
      }
    }
    return best;
  };

  const usable = bins.filter((bin) => bin.currentStatus !== "damaged" && getFillLevel(bin, now) !== "full");
  return nearest(usable) ?? nearest(bins);
}
