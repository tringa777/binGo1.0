import { createClassifier, readPixels } from "./engine";
import type { Prediction } from "./types";

let classifier: Promise<ReturnType<typeof createClassifier>> | null = null;

/** The model is a separate 6 MB download, fetched once and only when needed. */
export function prepareClassifier(): Promise<ReturnType<typeof createClassifier>> {
  classifier ??= import("./model.json").then(
    ({ default: model }) => createClassifier(model),
    (error) => {
      classifier = null; // so the next photo tries the download again
      throw error;
    },
  );
  return classifier;
}

export async function classifyOnDevice(photoUrl: string): Promise<Prediction> {
  const [classify, pixels] = await Promise.all([prepareClassifier(), readPixels(photoUrl)]);
  return classify(pixels);
}
