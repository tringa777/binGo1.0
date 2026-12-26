import type { Prediction } from "./types";

export function createClassifier(model: unknown): (rgba: Uint8ClampedArray) => Promise<Prediction>;
export function readPixels(url: string): Promise<Uint8ClampedArray>;
