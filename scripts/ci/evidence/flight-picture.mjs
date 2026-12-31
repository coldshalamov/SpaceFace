import { readFileSync, statSync } from 'node:fs';
import { PNG } from 'pngjs';

// A screen's first frame can be a perfectly valid PNG with no game in it, as Run Over was
// before its words and painting arrived. Rounding between layers moves a flat backing a level or
// two, so a few levels still count as one color. Dark space with a HUD has far more.
const FLAT = 3;
// A stalled renderer can paint Loading between the scene read and the screenshot.
// Match the meter in menuSlip.js (#sf-world-hold::after) in the screenshot itself.
// At the boot job's 1x scale it has twelve 2px gold marks spaced 12px apart.
// This also checks downloads made before the page started reporting the hold.
function hasHoldMeter({ width, height, data }) {
  if (width < 150 || height < 80) return false;
  const font = Math.min(34, Math.max(22, height * 0.034));
  const y = Math.round((height + font + 18) / 2);
  const start = Math.round(width / 2) - 72;
  let marks = 0;
  for (let x = start; x < start + 144; x += 12) {
    let rows = 0;
    for (let row = y - 3; row < y + 3; row++) {
      const i = (row * width + x) * 4;
      const side = Math.max(data[i - 4], data[i + 8]);
      if (Math.min(data[i], data[i + 4]) > side + 40 && data[i + 1] > data[i + 2] + 15) rows++;
    }
    if (rows >= 5) marks++;
  }
  return marks >= 10;
}

// Bound the decode for old archives too. The boot header is 1280 by 720.
export function flightPictureIssue(path, scene) {
  try {
    if (statSync(path).size > 16 * 1024 * 1024) return 'oversized';
    const image = readFileSync(path);
    if (image.readUInt32BE(16) * image.readUInt32BE(20) > 4096 * 2160) return 'oversized';
    const decoded = PNG.sync.read(image);
    if (scene?.hold || hasHoldMeter(decoded)) return 'world picture held';
    if (scene?.veil) return 'loading veil';
    if (scene?.contextLost) return 'graphics context lost';
    const { data } = decoded;
    const low = [255, 255, 255], high = [0, 0, 0];
    for (let i = 0; i < data.length; i += 4) {
      for (let c = 0; c < 3; c++) {
        const v = data[i + c];
        if (v < low[c]) low[c] = v;
        if (v > high[c]) high[c] = v;
        if (high[c] - low[c] > FLAT) return null;
      }
    }
    return 'one color';
  } catch { return 'unreadable'; }
}
