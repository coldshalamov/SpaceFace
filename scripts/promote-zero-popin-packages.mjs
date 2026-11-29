#!/usr/bin/env node
/**
 * Promote remaining render-package pilots to shared KTX2 externalization (sharedKtx2Hashes)
 * and flight-static-v3 eligibility.
 *
 * Safe by default (--dry-run): prints exact counts & reclaimed MB without modifying
 * assets/ships/render-packages/pilots.json or flight-static-v3.json.
 * Pass --apply only when no other agent is actively editing pilots.json, then run:
 *   node scripts/build-render-package-pilots.mjs --scoped-inputs --only=<keys>
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PILOTS_PATH = path.join(ROOT, 'assets/ships/render-packages/pilots.json');
const FLIGHT_STATIC_PATH = path.join(ROOT, 'assets/ships/render-packages/flight-static-v3.json');
const RP_DIR = path.join(ROOT, 'assets/ships/release/render-packages');

const args = new Set(process.argv.slice(2));
const APPLY = args.has('--apply');
const JSON_OUT = args.has('--json');

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function parseGlbEmbeddedKtx2Hashes(glbPath) {
  if (!fs.existsSync(glbPath)) return [];
  const buf = fs.readFileSync(glbPath);
  if (buf.length < 20 || buf.readUInt32LE(0) !== 0x46546c67) return [];
  const jsonLen = buf.readUInt32LE(12);
  const jsonEnd = 20 + jsonLen;
  const gltf = JSON.parse(buf.subarray(20, jsonEnd).toString('utf8'));
  let binStart = null;
  if (jsonEnd + 8 <= buf.length && buf.readUInt32LE(jsonEnd + 4) === 0x004e4942) {
    binStart = jsonEnd + 8;
  }
  const bufferViews = gltf.bufferViews || [];
  const out = [];
  for (const img of gltf.images || []) {
    if (img.mimeType !== 'image/ktx2') continue;
    if (typeof img.bufferView === 'number' && binStart != null) {
      const bv = bufferViews[img.bufferView];
      if (!bv) continue;
      const start = binStart + (bv.byteOffset || 0);
      const slice = buf.subarray(start, start + bv.byteLength);
      out.push({ hash: sha256(slice), bytes: bv.byteLength, embedded: true });
    } else if (typeof img.uri === 'string') {
      const m = img.uri.match(/([a-f0-9]{64})\.ktx2$/i);
      if (m) out.push({ hash: m[1].toLowerCase(), bytes: 0, embedded: false });
    }
  }
  return out;
}

const pilotsDoc = JSON.parse(fs.readFileSync(PILOTS_PATH, 'utf8'));
const flightStaticDoc = JSON.parse(fs.readFileSync(FLIGHT_STATIC_PATH, 'utf8'));
const existingFlightStatic = new Set(flightStaticDoc.packages || []);

const hashUsage = new Map(); // hash -> Set<pilotKey>
const pilotImages = new Map(); // pilotKey -> Array<{hash, bytes, embedded}>

for (const pilot of pilotsDoc.pilots || []) {
  const glbPath = path.join(ROOT, pilot.outputDir, 'render.glb');
  const imgs = parseGlbEmbeddedKtx2Hashes(glbPath);
  pilotImages.set(pilot.key, imgs);
  for (const img of imgs) {
    let owners = hashUsage.get(img.hash);
    if (!owners) { owners = new Set(); hashUsage.set(img.hash, owners); }
    owners.add(pilot.key);
  }
}

const repeatedHashes = new Set(
  [...hashUsage.entries()].filter(([, owners]) => owners.size >= 2).map(([h]) => h),
);

const ktx2Promotions = [];
let reclaimableBytes = 0;
const newFlightStaticCandidates = [];

for (const pilot of pilotsDoc.pilots || []) {
  const imgs = pilotImages.get(pilot.key) || [];
  const existing = new Set(pilot.sharedKtx2Hashes || []);
  const needed = [...new Set(
    imgs.filter((i) => repeatedHashes.has(i.hash)).map((i) => i.hash),
  )].sort();
  const missing = needed.filter((h) => !existing.has(h));
  if (missing.length > 0) {
    const saved = imgs
      .filter((i) => i.embedded && missing.includes(i.hash))
      .reduce((acc, i) => acc + i.bytes, 0);
    reclaimableBytes += saved;
    ktx2Promotions.push({ key: pilot.key, addCount: missing.length, totalShared: needed.length, savedBytes: saved, hashes: needed });
    if (APPLY) {
      pilot.sharedKtx2Hashes = needed;
    }
  }

  const dyn = Array.isArray(pilot.dynamicNameIncludes) ? pilot.dynamicNameIncludes : [];
  if (dyn.length === 0 && !existingFlightStatic.has(pilot.key)) {
    newFlightStaticCandidates.push(pilot.key);
    if (APPLY) {
      existingFlightStatic.add(pilot.key);
    }
  }
}

if (APPLY) {
  fs.writeFileSync(PILOTS_PATH, `${JSON.stringify(pilotsDoc, null, 2)}\n`, 'utf8');
  flightStaticDoc.packages = [...existingFlightStatic].sort();
  fs.writeFileSync(FLIGHT_STATIC_PATH, `${JSON.stringify(flightStaticDoc, null, 2)}\n`, 'utf8');
}

const report = {
  mode: APPLY ? 'apply' : 'dry-run',
  totalPilots: (pilotsDoc.pilots || []).length,
  repeatedTextureHashes: repeatedHashes.size,
  pilotsToUpdateSharedKtx2: ktx2Promotions.length,
  reclaimableEmbeddedKtx2MB: +(reclaimableBytes / 1048576).toFixed(2),
  existingFlightStaticV3: (flightStaticDoc.packages || []).length - (APPLY ? newFlightStaticCandidates.length : 0),
  newFlightStaticV3Candidates: newFlightStaticCandidates.length,
};

if (JSON_OUT) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`=== ZERO-POPIN PACKAGE PROMOTION (${report.mode.toUpperCase()}) ===`);
  console.log(`Total pilots scanned:             ${report.totalPilots}`);
  console.log(`Repeated KTX2 hashes (>=2 pkgs):  ${report.repeatedTextureHashes}`);
  console.log(`Pilots gaining sharedKtx2Hashes:  ${report.pilotsToUpdateSharedKtx2} (~${report.reclaimableEmbeddedKtx2MB} MB duplicate embedded KTX2 reclaimable)`);
  console.log(`New flight-static-v3 candidates:  ${report.newFlightStaticV3Candidates} (currently ${report.existingFlightStaticV3})`);
  if (!APPLY) {
    console.log('\nDry-run only. Re-run with --apply once no art agent is editing pilots.json, then rebuild render packages.');
  }
}
