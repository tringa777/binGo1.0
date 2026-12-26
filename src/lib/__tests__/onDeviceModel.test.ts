import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { classifyOnDevice, connectPage, receiveAnswer } from "../onDeviceModel/classify";
import { createClassifier } from "../onDeviceModel/engine";
import engineSource from "../onDeviceModel/engineSource.json";
import model from "../onDeviceModel/model.json";
import sample from "../onDeviceModel/sample.json";
import { CATEGORIES } from "../trashStats";

const SIZE = 224;
const SQUARE = 32;
const PHOTO = "data:image/jpeg;base64,AAAA";

/** The 7x7 coloured squares that export_app_model.py showed to PyTorch. */
function samplePixels(): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let i = 0; i < SIZE * SIZE; i++) {
    const square = Math.floor(i / SIZE / SQUARE) * 7 + Math.floor((i % SIZE) / SQUARE);
    pixels.set(sample.colors.slice(square * 3, square * 3 + 3), i * 4);
  }
  return pixels;
}

describe("the on-device engine", () => {
  it("gives the same answer as the trained PyTorch model", async () => {
    const { category, confidence } = await createClassifier(model)(samplePixels());
    const expected = Math.max(...sample.probabilities);
    expect(category).toBe(model.classes[sample.probabilities.indexOf(expected)]);
    expect(confidence).toBeCloseTo(expected, 4);
  }, 30000);

  it("knows exactly the app's categories", () => {
    expect([...model.classes].sort()).toEqual([...CATEGORIES].sort());
  });

  it("is the same code on phones: rerun server/export_app_model.py after editing engine.js", () => {
    const source = readFileSync("src/lib/onDeviceModel/engine.js", "utf-8");
    expect(engineSource).toBe(source.replaceAll("\nexport ", "\n"));
  });
});

describe("classifyOnDevice on phones", () => {
  afterEach(() => {
    connectPage(null);
    vi.useRealTimers();
  });

  it("keeps a photo taken before the page is ready and gives each photo its own answer", async () => {
    const early = classifyOnDevice(PHOTO);
    const ids: number[] = [];
    connectPage((script) => ids.push(Number(/classifyPhoto\((\d+)/.exec(script)?.[1])));
    const late = classifyOnDevice(PHOTO);

    receiveAnswer({ id: ids[1], prediction: { category: "glass", confidence: 0.8 } });
    receiveAnswer({ id: ids[0], prediction: { category: "paper", confidence: 0.7 } });

    expect((await early).category).toBe("paper");
    expect((await late).category).toBe("glass");
  });

  it("gives a waiting photo to the new page when the system stops the old one, but not an answered one", async () => {
    connectPage(() => {});
    const answered = classifyOnDevice(PHOTO);
    const interrupted = classifyOnDevice(PHOTO);
    const ids: number[] = [];
    const collect = (script: string) => ids.push(Number(/classifyPhoto\((\d+)/.exec(script)?.[1]));
    connectPage(null);
    connectPage(collect);
    receiveAnswer({ id: ids[0], prediction: { category: "glass", confidence: 0.8 } });
    await answered;
    connectPage(null);
    connectPage(collect);

    expect(ids).toEqual([ids[0], ids[1], ids[1]]);
    receiveAnswer({ id: ids[1], prediction: { category: "paper", confidence: 0.7 } });
    expect((await interrupted).category).toBe("paper");
  });

  it("fails when the page never answers, so the caller can move on", async () => {
    vi.useFakeTimers();
    connectPage(() => {});
    const failed = expect(classifyOnDevice(PHOTO)).rejects.toThrow("too long");
    await vi.advanceTimersByTimeAsync(20000);
    await failed;
  });

  it("refuses a file path, which the page cannot open", async () => {
    await expect(classifyOnDevice("file://photo.jpg")).rejects.toThrow("data:");
  });
});
