import type { Prediction } from "./types";

/** Slow phones need a few seconds, more for the first photo. */
const TIMEOUT_MS = 20000;

type Waiting = { script: string; resolve: (prediction: Prediction) => void; reject: (error: Error) => void };

const waiting = new Map<number, Waiting>();
let lastId = 0;
let runInPage: ((script: string) => void) | null = null;

/**
 * Called by ClassifierHost once its page is ready, and with null when it goes away.
 * A new page gets every photo still waiting, including any its predecessor died with.
 */
export function connectPage(run: ((script: string) => void) | null): void {
  runInPage = run;
  if (run) waiting.forEach(({ script }) => run(script));
}

/** Called by ClassifierHost with each answer from the page. */
export function receiveAnswer(answer: { id: number; prediction?: Prediction; error?: string }): void {
  const request = waiting.get(answer.id);
  if (!request) return;
  waiting.delete(answer.id);
  if (answer.prediction) request.resolve(answer.prediction);
  else request.reject(new Error(answer.error ?? "The classifier page failed"));
}

/** `photoUrl` must be a data: URL, because the page cannot open the app's files. */
export function classifyOnDevice(photoUrl: string): Promise<Prediction> {
  if (!photoUrl.startsWith("data:")) return Promise.reject(new Error("The on-device classifier needs a data: URL"));
  const id = ++lastId;
  const script = `classifyPhoto(${id}, ${JSON.stringify(photoUrl)}); true;`;
  return new Promise<Prediction>((resolve, reject) => {
    const timeout = setTimeout(
      () => receiveAnswer({ id, error: "The on-device classifier took too long" }),
      TIMEOUT_MS,
    );
    waiting.set(id, {
      script,
      resolve: (prediction) => {
        clearTimeout(timeout);
        resolve(prediction);
      },
      reject: (error) => {
        clearTimeout(timeout);
        reject(error);
      },
    });
    runInPage?.(script);
  });
}
