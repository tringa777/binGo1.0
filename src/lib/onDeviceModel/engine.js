/**
 * Runs the trash classifier (a MobileNetV2) in plain JavaScript, so the app
 * needs no server and photos stay on the device.
 *
 * This file runs in two places: imported directly on the web, and as text in a
 * hidden WebView on phones, where the app's own engine has no JIT and would take
 * far too long. `server/export_app_model.py` writes that text to
 * engineSource.json, so run it after editing. Keep this file free of imports.
 */

const SIZE = 224;
const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];

/** The weights are stored as 16-bit floats to halve the download. */
function decodeWeights(base64) {
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  const halves = new Uint16Array(bytes.buffer);
  const weights = new Float32Array(halves.length);
  for (let i = 0; i < halves.length; i++) {
    const sign = halves[i] & 0x8000 ? -1 : 1;
    const exponent = (halves[i] >> 10) & 31;
    const fraction = halves[i] & 1023;
    weights[i] = sign * (exponent ? 2 ** (exponent - 15) * (1 + fraction / 1024) : 2 ** -14 * (fraction / 1024));
  }
  return weights;
}

/** Adds the 3x3 convolution of one channel to `out`. The input has a 1 px border. */
function addConvolution3x3(input, from, stride, width, height, kernel, k, out, to) {
  const row = width * stride + 2;
  const [a, b, c, d, e, f, g, h, i] = kernel.subarray(k, k + 9);
  for (let y = 0; y < height; y++) {
    let p = from + y * stride * row;
    for (let x = 0; x < width; x++, p += stride, to++) {
      const q = p + row;
      const r = q + row;
      out[to] +=
        a * input[p] + b * input[p + 1] + c * input[p + 2] +
        d * input[q] + e * input[q + 1] + f * input[q + 2] +
        g * input[r] + h * input[r + 1] + i * input[r + 2];
    }
  }
}

function withBorder(input, channels, side) {
  const wide = side + 2;
  const padded = new Float32Array(channels * wide * wide);
  for (let c = 0; c < channels; c++) {
    for (let y = 0; y < side; y++) {
      const from = (c * side + y) * side;
      padded.set(input.subarray(from, from + side), (c * wide + y + 1) * wide + 1);
    }
  }
  return padded;
}

function convolve3x3(input, layer, side, weights) {
  const outSide = side / layer.stride;
  const area = outSide * outSide;
  const paddedArea = (side + 2) * (side + 2);
  const padded = withBorder(input, layer.in, side);
  const out = new Float32Array(layer.out * area);
  const inputsPerOutput = layer.depthwise ? 1 : layer.in;
  for (let o = 0; o < layer.out; o++) {
    out.fill(weights[layer.bias + o], o * area, (o + 1) * area);
    for (let n = 0; n < inputsPerOutput; n++) {
      const channel = layer.depthwise ? o : n;
      const kernel = layer.weight + (o * inputsPerOutput + n) * 9;
      addConvolution3x3(padded, channel * paddedArea, layer.stride, outSide, outSide, weights, kernel, out, o * area);
    }
  }
  return out;
}

/** Every output channel is a weighted sum of the input channels, four at a time for speed. */
function convolve1x1(input, layer, area, weights) {
  const out = new Float32Array(layer.out * area);
  for (let o = 0; o < layer.out; o++) {
    const target = out.subarray(o * area, (o + 1) * area).fill(weights[layer.bias + o]);
    const w = layer.weight + o * layer.in;
    for (let n = 0; n < layer.in; n += 4) {
      const [w0, w1, w2, w3] = [weights[w + n], weights[w + n + 1], weights[w + n + 2], weights[w + n + 3]];
      const p0 = n * area;
      const p1 = p0 + area;
      const p2 = p1 + area;
      const p3 = p2 + area;
      for (let i = 0; i < area; i++) {
        target[i] += w0 * input[p0 + i] + w1 * input[p1 + i] + w2 * input[p2 + i] + w3 * input[p3 + i];
      }
    }
  }
  return out;
}

function clampToSix(values) {
  for (let i = 0; i < values.length; i++) values[i] = values[i] < 0 ? 0 : values[i] > 6 ? 6 : values[i];
}

function averagePerChannel(input, channels, area) {
  const means = new Float32Array(channels);
  for (let c = 0; c < channels; c++) {
    let sum = 0;
    for (let i = c * area; i < (c + 1) * area; i++) sum += input[i];
    means[c] = sum / area;
  }
  return means;
}

const letScreenUpdate = () => new Promise((resolve) => setTimeout(resolve, 0));

async function run(model, weights, input) {
  let values = input;
  let side = SIZE;
  let blockInput = null;
  for (const layer of model.layers) {
    if (layer.startsResidual) blockInput = values;
    if (layer.kernel === 3) {
      values = convolve3x3(values, layer, side, weights);
      side /= layer.stride;
    } else {
      values = convolve1x1(values, layer, side * side, weights);
    }
    if (layer.clamp) clampToSix(values);
    if (layer.endsResidual) for (let i = 0; i < values.length; i++) values[i] += blockInput[i];
    await letScreenUpdate();
  }
  const { in: features, out: classes, weight, bias } = model.output;
  const means = averagePerChannel(values, features, side * side);
  const scores = [];
  for (let o = 0; o < classes; o++) {
    let sum = weights[bias + o];
    for (let n = 0; n < features; n++) sum += weights[weight + o * features + n] * means[n];
    scores.push(sum);
  }
  return scores;
}

/** Channel by channel and normalised, optionally mirrored left to right. */
function toInput(rgba, mirrored) {
  const area = SIZE * SIZE;
  const input = new Float32Array(3 * area);
  for (let i = 0; i < area; i++) {
    const from = 4 * (mirrored ? i - 2 * (i % SIZE) + SIZE - 1 : i);
    for (let c = 0; c < 3; c++) input[c * area + i] = (rgba[from + c] / 255 - MEAN[c]) / STD[c];
  }
  return input;
}

/** Returns `classify(rgba)` for 224x224 RGBA pixels, giving `{ category, confidence }`. */
export function createClassifier(model) {
  const weights = decodeWeights(model.weights);
  return async function classify(rgba) {
    // The photo and its mirror image are averaged, which steadies the answer.
    const plain = await run(model, weights, toInput(rgba, false));
    const mirrored = await run(model, weights, toInput(rgba, true));
    const scores = plain.map((score, i) => (score + mirrored[i]) / 2);
    const top = Math.max(...scores);
    const total = scores.reduce((sum, score) => sum + Math.exp(score - top), 0);
    return { category: model.classes[scores.indexOf(top)], confidence: 1 / total };
  };
}

/** Loads a photo in the browser and squeezes it to 224x224, as in training. */
export async function readPixels(url) {
  const image = new Image();
  // Not image.decode(): it can wait for a screen update, and the phone's page is never drawn.
  await new Promise((resolve, reject) => {
    image.onload = resolve;
    image.onerror = () => reject(new Error("The photo could not be opened"));
    image.src = url;
  });
  let width = image.naturalWidth;
  let height = image.naturalHeight;
  let source = image;
  let context;
  // Halving in steps keeps detail that one big jump would skip over.
  while (width > SIZE || height > SIZE || source === image) {
    width = Math.max(SIZE, Math.ceil(width / 2));
    height = Math.max(SIZE, Math.ceil(height / 2));
    const next = document.createElement("canvas");
    next.width = width;
    next.height = height;
    context = next.getContext("2d");
    context.imageSmoothingQuality = "high";
    context.drawImage(source, 0, 0, width, height);
    source = next;
  }
  return context.getImageData(0, 0, SIZE, SIZE).data;
}
