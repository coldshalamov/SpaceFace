// Turn captured frames into review evidence for the material-pass scoreboard.
//
// The audit (`scripts/audit-visual-verification.mjs`) counts a package as visually proven only when
// a PNG listed in its event's `evidence` is newer than the package bytes. A capture that writes
// frames without recording them proves nothing, so this reads a capture report, matches each frame
// to its package, and writes the event's evidence list plus the rule answers that the bytes can
// settle.
//
// It preserves what a human wrote: `reviewed`, `changes`, `remaining` and `performance` are kept and
// extended, never replaced, because those fields record judgement this script cannot make.
//
//   node scripts/fleet/record-material-pass.mjs --report=.devshots/material-pass-capture/capture-report.json
//   node scripts/fleet/record-material-pass.mjs --report=... --dry-run
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const ROOT = process.cwd();
const PASS = 'design/program/fleet/graphics-asset-review/material-pass';
const reportArg = process.argv.find((a) => a.startsWith('--report='));
const DRY = process.argv.includes('--dry-run');
if (!reportArg) throw new Error('Usage: node scripts/fleet/record-material-pass.mjs --report=<capture report.json> [--dry-run]');
const reportPath = path.resolve(ROOT, reportArg.slice(9));
const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));

// Windows surfaces an antivirus/indexer scan of a freshly written event file as UNKNOWN/EPERM/EBUSY.
// The render-package compiler retries the same codes for the same reason; a bounded retry keeps a
// whole batch from failing at one file while a non-transient code still throws immediately.
const RETRYABLE_WRITE_CODES = new Set(['UNKNOWN', 'EPERM', 'EBUSY', 'EACCES']);
function writeFileWithRetry(file, contents) {
  for (let attempt = 0; ; attempt++) {
    try { fs.writeFileSync(file, contents); return; } catch (error) {
      if (!RETRYABLE_WRITE_CODES.has(error.code) || attempt >= 8) throw error;
      const until = Date.now() + 50 * (attempt + 1);
      while (Date.now() < until) { /* wait out the scanner */ }
    }
  }
}
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const packages = fs.readFileSync(path.join(ROOT, PASS, 'packages.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
const packageByKey = new Map(packages.map((p) => [p.key, p]));

// What the shipped bytes say about the rule set, for the rules bytes can settle. Anything needing a
// camera (silhouette, faceting, z-fighting, detail at distance) is left to the frame and to a human.
function byteAnswers(pkgKey) {
  const pkg = packageByKey.get(pkgKey);
  if (!pkg) return null;
  const abs = path.join(ROOT, pkg.package);
  if (!fs.existsSync(abs)) return null;
  const bytes = fs.readFileSync(abs);
  const jsonLength = bytes.readUInt32LE(12);
  const json = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString('utf8'));
  const materials = json.materials || [];

  const textureToImage = new Map();
  (json.textures || []).forEach((texture, index) => {
    textureToImage.set(index, texture.source ?? texture.extensions?.KHR_texture_basisu?.source ?? null);
  });
  const imageSizes = [];
  for (const [index, imageIndex] of textureToImage) {
    void index;
    const image = json.images?.[imageIndex];
    if (!image || image.bufferView === undefined) continue;
    const view = json.bufferViews[image.bufferView];
    const start = 20 + (jsonLength % 4 === 0 ? jsonLength : Math.ceil(jsonLength / 4) * 4) + 8 + (view.byteOffset || 0);
    const header = bytes.subarray(start, start + 28);
    if (header[0] === 0xab && header[1] === 0x4b) {
      imageSizes.push({ name: image.name || '', width: header.readUInt32LE(20), height: header.readUInt32LE(24) });
    }
  }

  const bare = [];
  const reliefless = [];
  const tinted = [];
  const emissiveWithMaps = [];
  for (const material of materials) {
    const name = material.name || '(unnamed)';
    const pbr = material.pbrMetallicRoughness || {};
    const hasAlbedo = Boolean(pbr.baseColorTexture);
    const hasNormal = Boolean(material.normalTexture);
    const emissive = (material.emissiveFactor || []).some((v) => v > 0);
    const exempt = /canopy|glass|emissive|glow|_light_|^Material_slit|^Material_lamp|__dead$|hazard|solar_cell|deck_grate|VoidDisc|FractureMouth/i.test(name);
    if (!emissive && !exempt) {
      if (!hasAlbedo) bare.push(name);
      else if (!hasNormal) reliefless.push(name);
    }
    const factor = pbr.baseColorFactor || [1, 1, 1, 1];
    if (hasAlbedo && Math.max(factor[0], factor[1], factor[2]) < 0.8) {
      tinted.push(`${name} ${factor.slice(0, 3).map((v) => v.toFixed(2)).join('/')}`);
    }
    if (emissive && (hasAlbedo || hasNormal)) emissiveWithMaps.push(name);
  }

  return {
    sha256: sha256(bytes),
    bytes: bytes.length,
    materials: materials.length,
    images: imageSizes,
    bare,
    reliefless,
    tinted,
    emissiveWithMaps,
    uncompressedViews: (json.bufferViews || []).filter((v) => !v.extensions?.EXT_meshopt_compression
      && !v.extensions?.KHR_meshopt_compression).length,
  };
}

const recorded = [];
const skipped = [];
for (const capture of report.captured || []) {
  const pkg = packageByKey.get(capture.key);
  if (!pkg) { skipped.push({ key: capture.key, why: 'not a material-pass package' }); continue; }
  const capturedSha256 = capture.packageSha256;
  if (!/^[a-f0-9]{64}$/.test(capturedSha256 || '')) {
    skipped.push({ key: capture.key, why: 'capture has no package hash' });
    continue;
  }

  // The capture report's image paths are relative to the repo when written by the fleet script and
  // absolute for some older harnesses; accept both.
  const frames = (capture.views || [])
    .map((view) => {
      if (view.sha256 !== capturedSha256) return null;
      const candidate = path.isAbsolute(view.image) ? view.image : path.resolve(ROOT, view.image);
      return fs.existsSync(candidate) ? { view: view.view, file: candidate, draws: view.draws } : null;
    })
    .filter(Boolean);
  if (!frames.length) { skipped.push({ key: capture.key, why: 'no matching frame on disk' }); continue; }

  const eventPath = path.join(ROOT, PASS, 'events', `${pkg.key}.json`);
  let event = {};
  try { event = JSON.parse(fs.readFileSync(eventPath, 'utf8')); } catch { /* new event */ }

  const answers = byteAnswers(pkg.key);
  if (!answers) { skipped.push({ key: pkg.key, why: 'package bytes unreadable' }); continue; }
  if (answers.sha256 !== capturedSha256) {
    skipped.push({ key: pkg.key, why: 'served package hash differs from current package' });
    continue;
  }
  const samePackage = event.packageSha256 === answers.sha256;

  const relativeFrames = frames.map((frame) => path.relative(ROOT, frame.file).replace(/\\/g, '/'));
  const evidence = [...new Set([...(event.evidence || []), ...relativeFrames])];
  const viewText = frames.map((f) => `${f.view} (${f.draws ?? '?'} draws)`).join(', ');
  const drawViews = frames.filter((frame) => Number.isInteger(frame.draws))
    .map((frame) => `${frame.draws} draws in the ${frame.view} view`);
  const captureCost = drawViews.length ? `Packaged preview submitted ${drawViews.join(', ')}.` : '';
  const performance = event.performance || '';

  const ruleLines = [];
  ruleLines.push(`R1/R2 ${answers.bare.length ? `untextured ${answers.bare.join(', ')}` : 'every structural surface carries albedo'}`
    + (answers.reliefless.length ? `; albedo without relief on ${answers.reliefless.join(', ')}` : '; every mapped structural surface carries relief'));
  ruleLines.push(`R4 ${answers.tinted.length ? `tinted albedo on ${answers.tinted.join(', ')}` : 'albedo factors are near-white'}`);
  ruleLines.push(`R13 ${answers.emissiveWithMaps.length ? `emissive also binds ${answers.emissiveWithMaps.join(', ')}` : 'emissive materials bind no albedo or normal'}`);
  ruleLines.push(`R14/15 ${answers.materials} materials${drawViews.length ? `, ${drawViews.join(', ')}` : ''}`);
  ruleLines.push(`R22 ${answers.uncompressedViews === 0 ? 'every buffer view is meshopt-compressed' : `${answers.uncompressedViews} uncompressed buffer views`}`);
  const sizes = [...new Set(answers.images.map((i) => `${i.width}x${i.height}`))].join(', ');
  ruleLines.push(`R5/R6 map sizes in use: ${sizes || 'none'}`);

  const captureReview = `Packaged preview of ${answers.sha256.slice(0, 12)} at ${viewText}.`;
  const reviewed = event.reviewed?.includes(captureReview)
    ? event.reviewed : [event.reviewed, captureReview].filter(Boolean).join(' | ');

  const next = {
    ...event,
    packageKey: pkg.key,
    packageSha256: answers.sha256,
    status: (samePackage && event.status) || 'needs follow-up',
    reviewed,
    changes: event.changes || 'None.',
    ruleAnswers: (samePackage && event.ruleAnswers) || ruleLines,
    evidence,
    remaining: event.remaining || 'Inspect the ordinary player route and measure gameplay cost.',
    performance: performance.includes(captureCost) ? performance : [performance, captureCost].filter(Boolean).join(' '),
    ...(!samePackage && event.packageSha256 ? { previousVerifiedSha256: event.packageSha256 } : {}),
  };

  if (!DRY) writeFileWithRetry(eventPath, `${JSON.stringify(next, null, 2)}\n`);
  recorded.push({ key: pkg.key, frames: relativeFrames.length, draws: frames[0]?.draws ?? null, sha256: answers.sha256.slice(0, 12) });
}

console.log(`recorded ${recorded.length} packages; skipped ${skipped.length}`);
for (const row of recorded) console.log(`  ${row.key.padEnd(40)} ${row.frames} frame(s) ${row.draws} draws sha ${row.sha256}`);
for (const row of skipped) console.log(`  SKIP ${row.key}: ${row.why}`);
if (DRY) console.log('\n(dry run: no event files written)');
