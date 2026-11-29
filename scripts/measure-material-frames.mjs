// Measure every captured material-pass frame so "reads flat / muddy / washed out" becomes numbers.
//
// The rule set asks for judgements that a picture carries: does the object separate from black space
// (rule 26), does the surface show relief or read as plastic (rules 2, 27), is the value range wide
// enough to see form, is one member of a family obviously cheaper than its siblings (rule 32).
// Measuring the subject region - not the starfield - answers those consistently across 422 frames.
//
//   node scripts/measure-material-frames.mjs [--json=out.json] [--family=<prefix>]
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = process.cwd();
const FRAMES = '.devshots/material-pass-capture/frames';
const jsonArg = process.argv.find((a) => a.startsWith('--json='));

// Frames with this many subjects are noise; the measurement is of the object, not the sky.
function analyse(data, width, height) {
  // Luminance histogram and a mask of "object" pixels. Space is near-black and near-uniform, so a
  // pixel counting as subject requires either meaningful brightness or a local gradient - a
  // starfield is bright points on flat black, so gradients alone would pick up stars. Require the
  // pixel to sit in the interior of the silhouette by flood-testing from the border.
  const lum = new Float32Array(width * height);
  for (let i = 0, p = 0; i < data.length; i += 3, p++) {
    lum[p] = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
  }
  // Background model: the median of the border ring, and how dark it is.
  const border = [];
  for (let x = 0; x < width; x++) { border.push(lum[x], lum[(height - 1) * width + x]); }
  for (let y = 0; y < height; y++) { border.push(lum[y * width], lum[y * width + width - 1]); }
  border.sort((a, b) => a - b);
  const background = border[Math.floor(border.length / 2)];
  const backgroundSpread = border[Math.floor(border.length * 0.9)] - border[Math.floor(border.length * 0.1)];

  // Subject mask: bright enough to be geometry rather than sky, ignoring isolated star pixels by
  // requiring a 3x3 neighbourhood that is also above the threshold.
  const threshold = Math.max(background + 14, 18);
  const mask = new Uint8Array(width * height);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const p = y * width + x;
      if (lum[p] <= threshold) continue;
      let neighbours = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (lum[(y + dy) * width + (x + dx)] > threshold) neighbours++;
      }
      if (neighbours >= 7) mask[p] = 1;
    }
  }

  const values = [];
  let minX = width, maxX = 0, minY = height, maxY = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      if (!mask[p]) continue;
      values.push(lum[p]);
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (values.length < 500) {
    return { subjectPixels: values.length, covered: false };
  }

  values.sort((a, b) => a - b);
  const at = (q) => values[Math.min(values.length - 1, Math.floor(values.length * q))];
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  const variance = values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length;

  // Local contrast: how much the surface varies between neighbouring pixels, which is what relief
  // and panel detail look like numerically. A flat-shaded blob has a high global range but almost no
  // local variation inside a face.
  let localSum = 0, localCount = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const p = y * width + x;
      if (!mask[p] || !mask[p - 1] || !mask[p + 1]) continue;
      const gx = lum[p + 1] - lum[p - 1];
      const gy = lum[(y + 1) * width + x] - lum[(y - 1) * width + x];
      localSum += Math.hypot(gx, gy);
      localCount++;
    }
  }

  const coverage = ((maxX - minX + 1) * (maxY - minY + 1)) / (width * height);
  return {
    subjectPixels: values.length,
    covered: true,
    background: Number(background.toFixed(1)),
    backgroundSpread: Number(backgroundSpread.toFixed(1)),
    mean: Number(mean.toFixed(1)),
    sd: Number(Math.sqrt(variance).toFixed(1)),
    p05: Number(at(0.05).toFixed(1)),
    p50: Number(at(0.5).toFixed(1)),
    p95: Number(at(0.95).toFixed(1)),
    // Contrast ratio between the silhouette and the space behind it (rule 26).
    separation: background > 0 ? Number((mean / background).toFixed(2)) : null,
    // Mean gradient magnitude inside the subject: relief, panels, wear (rules 2, 27, 29).
    localContrast: localCount ? Number((localSum / localCount).toFixed(3)) : 0,
    coverage: Number(coverage.toFixed(3)),
    silhouette: { width: maxX - minX + 1, height: maxY - minY + 1 },
  };
}

const files = fs.readdirSync(path.join(ROOT, FRAMES)).filter((f) => f.endsWith('.png')).sort();
const rows = [];
for (const file of files) {
  const key = file.replace(/-inspect\.png$|-place\.png$/, '');
  const view = file.includes('-place.png') ? 'place' : 'inspect';
  const full = path.join(ROOT, FRAMES, file);
  let stats;
  try {
    const { data, info } = await sharp(full).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    stats = analyse(data, info.width, info.height);
  } catch (error) {
    stats = { error: String(error.message).slice(0, 120) };
  }
  rows.push({ key, view, file: path.join(FRAMES, file).replace(/\\/g, '/'), bytes: fs.statSync(full).size, ...stats });
}

const measured = rows.filter((r) => r.covered);
console.log(`frames: ${rows.length} | measured: ${measured.length} | unmeasurable: ${rows.length - measured.length}`);
const stat = (list, field) => {
  const values = list.map((r) => r[field]).filter((v) => typeof v === 'number').sort((a, b) => a - b);
  if (!values.length) return null;
  return { p05: values[Math.floor(values.length * 0.05)], median: values[Math.floor(values.length / 2)], p95: values[Math.floor(values.length * 0.95)] };
};
for (const field of ['mean', 'sd', 'localContrast', 'separation', 'coverage']) {
  const s = stat(measured, field);
  if (!s) continue;
  console.log(`  ${field.padEnd(14)} p05 ${String(s.p05).padStart(8)}  median ${String(s.median).padStart(8)}  p95 ${String(s.p95).padStart(8)}`);
}

// The tails are the work: the flattest surfaces, and the ones that barely separate from space.
const flattest = [...measured].sort((a, b) => a.localContrast - b.localContrast).slice(0, 20);
console.log('\nflattest surfaces (lowest local contrast):');
for (const r of flattest) console.log(`  ${r.key.padEnd(38)} ${r.view.padEnd(8)} lc=${String(r.localContrast).padStart(6)} sd=${String(r.sd).padStart(5)} mean=${String(r.mean).padStart(5)} sep=${r.separation}`);

const darkest = [...measured].sort((a, b) => a.mean - b.mean).slice(0, 20);
console.log('\ndarkest subjects (lowest subject mean):');
for (const r of darkest) console.log(`  ${r.key.padEnd(38)} ${r.view.padEnd(8)} mean=${String(r.mean).padStart(5)} bg=${String(r.background).padStart(5)} sep=${r.separation} lc=${r.localContrast}`);

if (jsonArg) {
  fs.writeFileSync(jsonArg.slice(7), JSON.stringify({ measuredAt: new Date().toISOString(), rows }, null, 2));
  console.log(`\nwrote ${jsonArg.slice(7)}`);
}
