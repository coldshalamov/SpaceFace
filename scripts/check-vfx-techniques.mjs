#!/usr/bin/env node
// Keeps docs/visual-assets/SOFT_CARD_INVENTORY.json honest.
//
// This is not a taste ban on blur. It is a completeness ratchet: every live Points/Sprite/glow-card
// construction in the scanned trees must be listed, and a new file cannot pick up the N64 card
// without declaring it. New exception ids outside the star-sky allowlist fail.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const INVENTORY_PATH = join(ROOT, 'docs/visual-assets/SOFT_CARD_INVENTORY.json');
const TEXT_EXTS = new Set(['.js', '.mjs', '.ts', '.tsx']);

const inventory = JSON.parse(readFileSync(INVENTORY_PATH, 'utf8'));
assert.equal(inventory.schema, 'spaceface.softCardInventory.v1', 'inventory schema mismatch');
assert.ok(Array.isArray(inventory.entries) && inventory.entries.length > 0, 'inventory has no entries');
assert.ok(Array.isArray(inventory.exceptionIds) && inventory.exceptionIds.length > 0, 'exception allowlist missing');
assert.ok(Array.isArray(inventory.scanRoots) && inventory.scanRoots.length > 0, 'scan roots missing');
assert.ok(Array.isArray(inventory.scanPatterns) && inventory.scanPatterns.length > 0, 'scan patterns missing');

const patterns = inventory.scanPatterns.map((source, index) => {
  try {
    return new RegExp(source);
  } catch (err) {
    throw new Error(`scanPatterns[${index}] is not valid regex: ${source}\n${err}`);
  }
});

const listedFiles = new Set();
const exceptionIds = new Set(inventory.exceptionIds);
const seenIds = new Set();
for (const entry of inventory.entries) {
  assert.ok(entry && entry.id, 'inventory entry missing id');
  // One id, one technique. Retiring a technique means deleting its entry; renaming an entry onto an
  // id that already exists silently destroys the surviving record instead. That happened on
  // 2026-09-04 — `vfx-particle-points` was renamed to `vfx-sprite-puffs` when its point-sprite
  // material was deleted, leaving two entries and a stale description no reviewer could tell apart.
  assert.ok(!seenIds.has(entry.id), `${entry.id}: duplicate inventory id — retire the old entry, do not rename onto it`);
  seenIds.add(entry.id);
  assert.ok(entry.status, `${entry.id}: missing status`);
  assert.ok(Array.isArray(entry.files) && entry.files.length > 0, `${entry.id}: missing files`);
  if (entry.status === 'exception') {
    assert.ok(exceptionIds.has(entry.id), `${entry.id}: exception status is not on the star-sky allowlist`);
  }
  for (const file of entry.files) {
    const abs = join(ROOT, file);
    assert.equal(statSync(abs).isFile(), true, `${entry.id}: listed file missing: ${file}`);
    listedFiles.add(normalize(file));
  }
}

for (const id of inventory.exceptionIds) {
  const hit = inventory.entries.some((entry) => entry.id === id && entry.status === 'exception');
  assert.ok(hit, `exceptionIds lists ${id} but no entry has that id with status exception`);
}

const discovered = new Set();
for (const root of inventory.scanRoots) {
  walk(join(ROOT, root), discovered);
}

const extra = [...discovered].filter((file) => !listedFiles.has(file)).sort();
const stale = [...listedFiles].filter((file) => !discovered.has(file)).sort();

assert.deepEqual(extra, [], `unlisted soft-card constructions (add them to SOFT_CARD_INVENTORY.json as banned-live, or do not add them):\n${extra.join('\n')}`);
assert.deepEqual(stale, [], `inventory lists files with no remaining soft-card marker (remove or update the entry):\n${stale.join('\n')}`);

assertPlayerPlumeConstruction();

console.log(`PASS  check:vfx-techniques  ${inventory.entries.length} entries, ${listedFiles.size} files`);

/**
 * Enforces the mechanically checkable half of the ban list in
 * docs/visual-assets/VFX_TECHNIQUE_STANDARD.md against the live player plume.
 *
 * The standard is only worth writing down if a banned construction fails a gate rather than being
 * caught by the owner in a screenshot. Three thruster passes were rejected for exactly the failures
 * asserted here, and each time the code looked reasonable in review.
 */
function assertPlayerPlumeConstruction() {
  const ribbons = readFileSync(join(ROOT, 'src/render/thruster/ribbon/plasmaRibbons.js'), 'utf8');
  const trail = readFileSync(join(ROOT, 'src/render/thruster/ribbon/contrailTrail.js'), 'utf8');
  const envelope = readFileSync(join(ROOT, 'src/render/thruster/ribbon/driveEnvelope.js'), 'utf8');
  const stream = readFileSync(join(ROOT, 'src/render/thruster/systems/plasmaStream.js'), 'utf8');

  // B14 — the jet and the flight history must be different objects. Merging them forces the jet to be
  // as long as the history window, which at cruise is hundreds of world units: a tail welded to the
  // hull, not a plume. Two separate modules, each attached independently.
  assert.match(stream, /new ContrailTrail/, 'B14: the contrail must be its own element, not the plume');
  assert.match(stream, /new PlasmaRibbonPlume/, 'B14: the plume must be its own element');
  // Matched against mechanisms rather than prose: the plume may describe why it holds no history, it
  // just may not have the machinery for one.
  assert.doesNotMatch(
    ribbons,
    /\bPLUME_SECONDS\b|_emitStation|samplePositions|\buEmitTex\b/,
    'B14: the plume must hold no flight history — that belongs to the contrail',
  );

  // B15 — a history trail may only occupy positions the nozzle actually occupied. Any advection along
  // the exhaust axis puts geometry where the ship has never been, which is what made the previous
  // build snap a full-length ribbon into place behind a stationary ship.
  // The recorder also hands the live jet its centre line (writeSpine), which carries on along the bell
  // axis past the recorded points. That is the jet, not the history: set it apart, and it may only read.
  const spine = trail.match(/^ {2}writeSpine\([\s\S]*?^ {2}\}\r?$/m)?.[0];
  assert.ok(spine, 'B15: writeSpine is gone from the contrail recorder; re-aim this check');
  assert.doesNotMatch(
    trail.replace(spine, ''),
    /\baftX\b|\baftZ\b|exhaustSpeed/,
    'B15: the contrail must not advect along the exhaust axis',
  );
  assert.doesNotMatch(
    spine,
    /this\._path(\[[^\]]*\]\s*[-+*/]?=(?!=)|\.(set|fill|copyWithin)\()/,
    'B15: the jet spine reads the recorded history and must never write it',
  );
  assert.match(trail, /MIN_STEP_WU/, 'B15: contrail samples must be gated on real nozzle movement');

  // B9 — an effect that stops where its mesh stops has a flat chopped-off back edge. Every sheet needs
  // its own reach and its material has to reach zero before its geometry does, so the tail is where
  // many sheets independently run out rather than a plane where the mesh ends.
  assert.match(ribbons, /sheetReach/, 'B9: sheets must reach different distances, or the tail is a flat cut');
  assert.match(ribbons, /runout/, 'B9: sheet material must run out before its geometry does');
  // The contrail keeps an immutable world-space history, so its end is two terms: every sample fades
  // with age, and each sheet closes over the last recorded rows at its own seeded length.
  assert.match(
    trail,
    /float runout = smoothstep\([^;]*\bsheetSeed\b[^;]*uTailRow - aSample/,
    'B9: contrail sheets must close before the recorded history ends, each at its own length',
  );
  assert.match(trail, /vRunout = runout\b/, 'B9: the contrail run-out must reach the material');
  assert.match(
    trail,
    /float density = [^;]*\bvRunout\b/,
    'B9: contrail material must run out along the recorded history, not cut at the mesh end',
  );
  assert.match(trail, /float life = [^;]*1\.0 - vAge\b/, 'B9: contrail material must fade with age');
  assert.match(trail, /worldSeed/, 'B9: contrail strands must vary by seed, or the tail is one repeated envelope');

  // The contrail is half of this effect, and it has shipped invisible once — tuned so faint that it was
  // technically present on the play route and could not be seen. Floors here, not taste.
  const trailOpacity = Number((trail.match(/uOpacity:\s*\{\s*value:\s*([\d.]+)/) || [])[1]);
  const trailRadiance = Number((trail.match(/uRadiance:\s*\{\s*value:\s*([\d.]+)/) || [])[1]);
  assert.ok(
    trailOpacity >= 0.02,
    `the contrail must be visible at the gameplay camera, opacity ${trailOpacity}`,
  );
  assert.ok(
    trailRadiance >= 0.3,
    `the contrail must be visible at the gameplay camera, radiance ${trailRadiance}`,
  );

  // B16 — deformation keyed only to state frozen at emission is a still form being translated. The
  // plume's structure has to be a function of time at a fixed pose, or gas never flows through it.
  assert.match(
    ribbons,
    /-\s*uTime\s*\*\s*uFlowRate/,
    'B16: plume structure must ride a travelling wave (position minus time), not frozen emission state',
  );
  assert.match(ribbons, /uFlicker/, 'B16: combustion is rough; a perfectly steady jet reads as a decal');

  // Transparency is material, not an animation channel. Scaling opacity by the drive is the cheat that
  // makes a plume read as a decal fading in rather than as an engine lighting.
  assert.doesNotMatch(
    envelope,
    /out\.opacity\s*=\s*base\.opacity\s*\*/,
    'opacity must not be scaled by the drive; the throttle moves length, heat and reach',
  );
  assert.match(
    envelope,
    /out\.jetLength\s*=/,
    'the throttle must move the jet length, which is what reads as the drive coming up',
  );

  // B7 — a ribbon with no view-dependent term is a strip of plastic tape. The grazing term is the
  // entire reason this construction reads as sheets rather than as wire.
  assert.match(
    ribbons,
    /1\.0\s*\/\s*max\(\s*facing/,
    'B7: the ribbon material must brighten at grazing angles (1/|N·V|)',
  );
  // The cross-section must have interior vertices, or every sheet carries one constant normal and
  // the grazing term above can never vary across a sheet.
  assert.match(ribbons, /RIBBON_ACROSS\s*=\s*([3-9]|\d\d)/, 'B7: sheets need a curved cross-section');

  // B8 — nothing above 1.0 means nothing for bloom to catch.
  assert.match(ribbons, /uRadiance/, 'B8: plume must expose an HDR radiance term');
  assert.match(ribbons, /toneMapped:\s*false/, 'B8: additive HDR plume must opt out of tone mapping');

  // B4/B5 — no point sprites and no bare emissive primitives standing in for the effect.
  assert.doesNotMatch(ribbons, /\bPoints\b|PointsMaterial/, 'B4: no point sprites in the plume');
  assert.doesNotMatch(
    ribbons,
    /SphereGeometry|ConeGeometry|CapsuleGeometry/,
    'B5: no untextured emissive primitives standing in for exhaust',
  );

  // B10 — visual state driven straight off an input pops. Every transition needs an envelope, and
  // release must be slower than attack.
  assert.doesNotMatch(
    stream,
    /Math\.max\(drive,\s*throttle/,
    'B10: plume intensity must come from the smoothed envelope, not a raw max of live inputs',
  );
  assert.match(envelope, /spoolRiseTau/, 'B10: drive needs an explicit spool envelope');
  const rates = {};
  for (const m of envelope.matchAll(/(spoolRiseTau|spoolFallTau|boostFallTau):\s*([\d.]+)/g)) {
    rates[m[1]] = Number(m[2]);
  }
  assert.ok(
    rates.spoolFallTau > rates.spoolRiseTau,
    `B10: the drive must cool slower than it lights (rise ${rates.spoolRiseTau}, fall ${rates.spoolFallTau})`,
  );
  const boostGrowS = Number(envelope.match(/BOOST_GROW_S = ([\d.]+)/)?.[1]);
  assert.ok(
    boostGrowS > 0 && 3 * rates.boostFallTau > boostGrowS,
    `B10: boost must cool slower than it blasts (grows in ${boostGrowS} s, fall tau ${rates.boostFallTau})`,
  );
  // 3 tau reaches ~95%. The earlier owner window was 0.5-0.75s; the owner's own G10 wave
  // (b7d48c6c2, "throttle grows the plume and the engine cue, then goes dark and quiet")
  // retuned the answer to ~120 ms rise and a quarter-second dark. The bounds still fail closed:
  // a zero tau would mean a pop, a slow tau would mean the limp spool the owner rejected.
  const spoolS = rates.spoolRiseTau * 3;
  assert.ok(
    spoolS > 0.04 && spoolS < 0.25,
    `B10: spool-to-full should land near 0.1-0.2s (G10 throttle answer), computed ${spoolS.toFixed(2)}s`,
  );
  const darkS = rates.spoolFallTau * 3;
  assert.ok(
    darkS < 0.5,
    `B10: releasing the throttle should go dark inside about a quarter second, computed ${darkS.toFixed(2)}s`,
  );

  // B11 — the flight history must be laid down in world space and left there. The jet is allowed to be
  // nozzle-local, because a real jet genuinely does stand still relative to its bell; the trail is not.
  assert.match(
    trail,
    /uPathTex|_path\b/,
    'B11: the contrail must record world-space positions rather than inherit the current pose',
  );
}

function normalize(file) {
  return file.replace(/\\/g, '/');
}

function walk(dir, out) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch (err) {
    if (err && err.code === 'ENOENT') return;
    throw err;
  }
  for (const entry of entries) {
    const abs = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      walk(abs, out);
      continue;
    }
    if (!entry.isFile() || !TEXT_EXTS.has(extname(entry.name))) continue;
    // Baked from live shaders, whose sources are scanned here; a re-bake would move any listing.
    if (entry.name.endsWith('.generated.js')) continue;
    const text = readFileSync(abs, 'utf8');
    if (!patterns.some((pattern) => pattern.test(text))) continue;
    out.add(normalize(relative(ROOT, abs)));
  }
}
