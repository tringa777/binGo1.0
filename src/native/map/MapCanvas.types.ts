import type { BinMarker } from "../../lib/bins";

export type LatLon = { latitude: number; longitude: number };

export type MapCanvasHandle = {
  focus: (point: LatLon) => void;
  fit: (points: LatLon[]) => void;
};

export type MapCanvasProps = {
  bins: BinMarker[];
  selectedId: string | null;
  location: LatLon | null;
  initialCenter: LatLon;
  route: LatLon[];
  /** What a screen reader says for a pin. */
  describeBin: (bin: BinMarker) => string;
  onSelectBin: (bin: BinMarker) => void;
  /** Set while the user is choosing where a new bin goes. */
  onPickPoint: ((point: LatLon) => void) | null;
};

/** The centre of Prishtina. */
export const PRISHTINA: LatLon = { latitude: 42.6597, longitude: 21.1622 };
