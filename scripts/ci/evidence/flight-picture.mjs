import { readFileSync, statSync } from 'node:fs';
import { PNG } from 'pngjs';

// A compositor clear can produce a perfectly valid PNG with no game in it.
// Bound the decode for old archives too. The boot header is 1280 by 720.
export function flightPictureIssue(path) {
  try {
    if (statSync(path).size > 16 * 1024 * 1024) return 'oversized';
    const image = readFileSync(path);
    if (image.readUInt32BE(16) * image.readUInt32BE(20) > 4096 * 2160) return 'oversized';
    const { data } = PNG.sync.read(image);
    for (let i = 4; i < data.length; i += 4) {
      if (data[i] !== data[0] || data[i + 1] !== data[1] || data[i + 2] !== data[2]) return null;
    }
    return 'one color';
  } catch { return 'unreadable'; }
}
