import { readFileSync, statSync } from 'node:fs';
import { PNG } from 'pngjs';

// A screen's first frame can be a perfectly valid PNG with no game in it, as Run Over was
// before its words and painting arrived. Rounding between layers moves a flat backing a level or
// two, so a few levels still count as one color. Dark space with a HUD has far more.
const FLAT = 3;
// Bound the decode for old archives too. The boot header is 1280 by 720.
export function flightPictureIssue(path) {
  try {
    if (statSync(path).size > 16 * 1024 * 1024) return 'oversized';
    const image = readFileSync(path);
    if (image.readUInt32BE(16) * image.readUInt32BE(20) > 4096 * 2160) return 'oversized';
    const { data } = PNG.sync.read(image);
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
