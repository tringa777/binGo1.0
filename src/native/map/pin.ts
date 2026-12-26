import type { FillLevel } from "../../lib/binFill";
import { FILL_LOOK } from "../fill";

/** Pin geometry on a 44 x 54 grid, shared by the native and the web map. */
export const PIN = {
  width: 44,
  height: 54,
  viewBox: "0 0 44 54",
  drop: "M22 52 C22 52 4 35 4 21 A18 18 0 1 1 40 21 C40 35 22 52 22 52 Z",
  lid: "M13 14.500 H31 M19 11.500 H25",
  bin: "M15 17.500 H29 L28 31 H16 Z",
  question: "M19 22 Q19 19.500 22 19.500 Q25 19.500 25 22 Q25 24 22 24.800 V26 M22 29 V29.100",
  waste: {
    empty: null,
    half: "M15.600 25 H28.400 L28 31 H16 Z",
    full: "M15 17.500 H29 L28 31 H16 Z",
    unknown: null,
  } satisfies Record<FillLevel, string | null>,
};

/** The same pin as an SVG string, for Leaflet. */
export function pinSvg(level: FillLevel, damaged: boolean, scale: number): string {
  const { color } = FILL_LOOK[level];
  const waste = PIN.waste[level];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${PIN.width * scale}" height="${PIN.height * scale}" viewBox="${PIN.viewBox}" aria-hidden="true">
<path d="${PIN.drop}" fill="${color}" stroke="#fff" stroke-width="2.500"/>
<path d="${PIN.lid}" stroke="#fff" stroke-width="2.500" stroke-linecap="round"/>
<path d="${PIN.bin}" fill="${color}" stroke="#fff" stroke-width="2.200" stroke-linejoin="round"/>
${waste ? `<path d="${waste}" fill="#fff"/>` : ""}
${level === "unknown" ? `<path d="${PIN.question}" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/>` : ""}
${damaged ? `<circle cx="36" cy="9" r="7.500" fill="#17352A" stroke="#fff" stroke-width="2"/><path d="M36 5.500 V9.500 M36 12.300 V12.400" stroke="#fff" stroke-width="2" stroke-linecap="round"/>` : ""}
</svg>`;
}
