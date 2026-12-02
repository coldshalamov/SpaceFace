import { PNG } from 'pngjs';

const SAMPLE_STEP = 4;
const COLOR_DELTA = 20;

function colorDelta(a, i, b, j) {
  return Math.max(Math.abs(a[i] - b[j]), Math.abs(a[i + 1] - b[j + 1]), Math.abs(a[i + 2] - b[j + 2]));
}

// Inspect only the game canvas, with the HUD hidden during capture. Contrast in several
// tiles rules out a flat clear color with an isolated spark. This is a blank-frame check.
export function inspectPlayRouteFrames(before, after) {
  const first = PNG.sync.read(before);
  const last = PNG.sync.read(after);
  const { width, height } = first;
  if (last.width !== width || last.height !== height) throw new Error('Flight canvas changed size during the probe');

  const edges = Array.from({ length: 48 }, () => ({ before: 0, after: 0, samples: 0 }));
  let samples = 0;
  let changed = 0;
  for (let y = 0; y < height; y += SAMPLE_STEP) {
    for (let x = 0; x + SAMPLE_STEP < width; x += SAMPLE_STEP) {
      const pixel = (y * width + x) * 4;
      const neighbor = pixel + SAMPLE_STEP * 4;
      const tile = edges[Math.floor(y * 6 / height) * 8 + Math.floor(x * 8 / width)];
      tile.samples++;
      if (colorDelta(first.data, pixel, first.data, neighbor) >= COLOR_DELTA) tile.before++;
      if (colorDelta(last.data, pixel, last.data, neighbor) >= COLOR_DELTA) tile.after++;
      if (colorDelta(first.data, pixel, last.data, pixel) >= COLOR_DELTA) changed++;
      samples++;
    }
  }

  const texturedBefore = edges.filter(tile => tile.before >= Math.max(4, tile.samples * 0.008)).length;
  const texturedAfter = edges.filter(tile => tile.after >= Math.max(4, tile.samples * 0.008)).length;
  const changedFraction = samples ? changed / samples : 0;
  return {
    texturedBefore, texturedAfter, changedFraction,
    nonblank: texturedBefore >= 3 && texturedAfter >= 3,
    moving: changedFraction >= 0.005,
  };
}
