// Compare visible RGBA. Ignore <=4/255 per channel, allow <=0.1% changed
// overall and <=1% in each roughly 16x16 tile of the selected region.
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';

const delta = 4, frameLimit = 0.001, tileLimit = 0.01, tileSize = 16;
const usage = 'node scripts/engine/render-port/pixels.mjs before.png after.png [--roi=x,y,w,h]';

function differs(a, i, b, j) {
  // Premultiply before comparing so invisible RGB cannot create a difference.
  const aa = a[i + 3], ba = b[j + 3];
  return Math.abs(aa - ba) > delta ||
    Math.abs(a[i] * aa - b[j] * ba) > delta * 255 ||
    Math.abs(a[i + 1] * aa - b[j + 1] * ba) > delta * 255 ||
    Math.abs(a[i + 2] * aa - b[j + 2] * ba) > delta * 255;
}

function compare([before, after, option, ...extra]) {
  const roi = option?.match(/^--roi=(\d+),(\d+),(\d+),(\d+)$/);
  if (!before || !after || extra.length || (option !== undefined && !roi)) throw Error(usage);
  const { width, height, data: a } = PNG.sync.read(readFileSync(before));
  const { width: bw, height: bh, data: b } = PNG.sync.read(readFileSync(after));
  if (width !== bw || height !== bh) throw Error(`size mismatch ${width}x${height} vs ${bw}x${bh}`);
  const [x, y, w, h] = roi ? roi.slice(1).map(Number) : [0, 0, width, height];
  if (!w || !h || x + w > width || y + h > height) throw Error(`invalid ROI for ${width}x${height}`);

  // Split evenly so an odd image size never leaves a one-pixel edge tile.
  const cols = Math.max(1, Math.round(w / tileSize)), rows = Math.max(1, Math.round(h / tileSize));
  const first = 4 * (y * width + x);
  let variedA = false, variedB = false, changed = 0, worst = 0, where = '';
  for (let row = 0; row < rows; row++) {
    const top = y + Math.floor(row * h / rows), bottom = y + Math.floor((row + 1) * h / rows);
    for (let col = 0; col < cols; col++) {
      const left = x + Math.floor(col * w / cols), right = x + Math.floor((col + 1) * w / cols);
      let count = 0;
      for (let py = top; py < bottom; py++) {
        for (let i = 4 * (py * width + left), end = i + 4 * (right - left); i < end; i += 4) {
          variedA ||= differs(a, first, a, i);
          variedB ||= differs(b, first, b, i);
          if (differs(a, i, b, i)) count++;
        }
      }
      changed += count;
      const ratio = count / ((right - left) * (bottom - top));
      if (ratio > worst) {
        worst = ratio;
        where = `@${left},${top}`;
      }
    }
  }
  if (!variedA || !variedB) throw Error(`blank ${!variedA ? 'before' : 'after'} frame or ROI`);
  const ratio = changed / (w * h);
  const fail = ratio > frameLimit || worst > tileLimit;
  const region = roi ? option.slice(2) : `${width}x${height}`;
  console.log(`${fail ? 'FAIL' : 'PASS'} pixels ${region} delta>${delta}/255` +
    ` changed=${(ratio * 100).toFixed(4)}%/${frameLimit * 100}% worst=${(worst * 100).toFixed(2)}%/${tileLimit * 100}%${where}`);
  return fail ? 1 : 0;
}

try {
  process.exitCode = compare(process.argv.slice(2));
} catch (error) {
  console.error('ERROR pixels', String(error.message).replace(/\s+/g, ' ').slice(0, 180));
  process.exitCode = 2;
}
