// The deep-sky plate contract, end to end: authored source -> baked plate -> runtime residency.
//
// Three things can silently rot here, and one of them is an art regression rather than a bug:
//
//  1. A plate is mixed across the WHOLE frame. Earlier review rejected exactly that construction
//     when it was a procedural full-field wash, and four sector profiles still carry the comment.
//     So the composition budget is measured HERE, on the shipped PNG bytes — not on a re-render,
//     not on the source, not on the baker's own say-so. A plate that fills the frame, floods the
//     lower-left play corridor, or ends on a hard edge fails this test.
//  2. The runtime budgets memory from a registry of plate sizes. If a re-bake changes a plate and
//     the registry is not updated, every residency number the renderer reports becomes fiction.
//  3. The residency itself must stay bounded and must never upload on a frame that has no room,
//     because a region transition can land in the middle of a fight.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  decodePng, measurePlate, renderDeepSkyPlate, quantisePlate, plateResidentBytes,
  isPowerOfTwo, checkPlateBudget, DEFAULT_BUDGETS, loadSources,
} from '../tools/art/bake_deep_sky_plates.mjs';
import {
  DEEP_SKY_PLATES, DEEP_SKY_MAX_RESIDENT, DeepSkyPlateResidency, deepSkyPeakResidentBytes,
} from '../src/render/deepSkyPlates.js';
import { HEAVY_ADMISSION_EVENTUAL_SKIP } from '../src/render/admissionSliceBudget.js';
import { SpaceBackground } from '../src/render/spaceBackground.js';
import { HELIOS_ORBIT } from '../src/render/deepFieldDesign.js';
import {
  SECTOR_VISUAL_PROFILES, resolveBackgroundPaintedSky, resolveBackgroundSky,
} from '../src/data/sectorVisualProfiles.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(resolve(ROOT, 'assets/background/deep-sky/manifest.json'), 'utf8'));

// Decoding four 2K plates is the expensive part; do it once and share.
const decoded = new Map();
function plateBytes(entry) {
  if (!decoded.has(entry.id)) {
    const bytes = readFileSync(resolve(ROOT, entry.file));
    decoded.set(entry.id, { bytes, image: decodePng(bytes) });
  }
  return decoded.get(entry.id);
}

test('every shipped plate is the one the manifest describes', () => {
  assert.equal(manifest.schema, 'spaceface.deepSkyPlateManifest.v1');
  assert.ok(manifest.plates.length >= 4, 'the four regional plates must all be listed');
  for (const entry of manifest.plates) {
    const { bytes, image } = plateBytes(entry);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), entry.sha256,
      `${entry.id}: shipped PNG does not match its manifest hash — re-run the baker`);
    assert.equal(image.width, entry.width, `${entry.id}: width`);
    assert.equal(image.height, entry.height, `${entry.id}: height`);
    assert.equal(plateResidentBytes(image.width, image.height), entry.residentBytes,
      `${entry.id}: recorded residency must be the exact RGBA8 chain including mips`);
  }
});

test('shipped plate pixels obey the composition budget, so no plate is a full-field wash', () => {
  for (const entry of manifest.plates) {
    const { image } = plateBytes(entry);
    const stats = measurePlate(image.rgb8, image.width, image.height);
    const failures = checkPlateBudget(stats, entry.budgets);
    assert.deepEqual(failures, [], `${entry.id}: ${failures.join('; ')}`);

    // The play corridor is the load-bearing one: the lower-left of the frame is where combat and
    // machinery live, and the sky has to stay out of it. The reviewed reference plate measures
    // 0.0000 here, so this is the accepted standard rather than an invented one.
    assert.ok(stats.corridorCoverage05 <= DEFAULT_BUDGETS.corridorCoverage05,
      `${entry.id}: lower-left play corridor coverage ${stats.corridorCoverage05} is not quiet`);

    // Hierarchy: a plate must have a subject. A flat field would pass a coverage cap while being
    // precisely the thing the cap exists to prevent, so require real separation between the
    // brightest and dimmest quadrants.
    const quads = Object.values(stats.quadrantMean);
    assert.ok(Math.max(...quads) >= Math.min(...quads) * 2.0,
      `${entry.id}: quadrant means ${JSON.stringify(stats.quadrantMean)} are too even to be a composition`);

    // No hard layer edge where the sampler clamps.
    assert.ok(stats.edgeMean <= DEFAULT_BUDGETS.edgeMean,
      `${entry.id}: outer band mean ${stats.edgeMean} would show the plate boundary`);
  }
});

test('baked plates are power-of-two so the mip chain halves cleanly', () => {
  for (const entry of manifest.plates) {
    assert.ok(isPowerOfTwo(entry.width) && isPowerOfTwo(entry.height),
      `${entry.id}: ${entry.width}x${entry.height} is not power-of-two`);
  }
});

test('the bake is reproducible: the same source renders the same pixels every time', () => {
  const sources = loadSources();
  assert.ok(sources.length >= 3, 'the editable sources must ship beside the plates');
  for (const source of sources) {
    // A proof render, not the full plate: the point is determinism of source -> pixels.
    const a = renderDeepSkyPlate(source, 256, 128);
    const b = renderDeepSkyPlate(source, 256, 128);
    assert.deepEqual(Array.from(quantisePlate(a.rgb, 256, 128)), Array.from(quantisePlate(b.rgb, 256, 128)),
      `${source.id}: the baker is not deterministic — no ambient randomness or wall clock is allowed`);
    // The composition holds at a different resolution too, so the budget is a property of the
    // authored shapes rather than of one pixel grid.
    const stats = measurePlate(quantisePlate(a.rgb, 256, 128), 256, 128);
    assert.ok(stats.corridorCoverage05 <= 0.02,
      `${source.id}: corridor is only quiet at the shipped resolution (${stats.corridorCoverage05})`);
  }
});

test('the runtime registry agrees with the bake manifest', () => {
  for (const entry of manifest.plates) {
    const plate = DEEP_SKY_PLATES[entry.id];
    assert.ok(plate, `${entry.id} is baked but not registered in src/render/deepSkyPlates.js`);
    assert.equal(plate.width, entry.width);
    assert.equal(plate.height, entry.height);
    assert.equal(plate.residentBytes, entry.residentBytes,
      `${entry.id}: the runtime budgets from a stale size`);
    assert.equal(plate.url, `/${entry.file}`,
      `${entry.id}: the runtime URL must be the root-relative path of the shipped file`);
  }
  // Helios's 16:9 painting is a base sky, not a baked accent, so the manifest's peak is the accents' alone.
  const sizes = Object.values(DEEP_SKY_PLATES).map(plate => plate.residentBytes).sort((a, b) => b - a);
  assert.equal(deepSkyPeakResidentBytes(), sizes[0] + sizes[1]);
  assert.ok(manifest.peakResidentBytes <= deepSkyPeakResidentBytes());
});

test('the four Helios bearings fit a single 2K sky allocation, including the mip tail', () => {
  const { width, height, originalHeight, frontHeight, sideHeight } = HELIOS_ORBIT;
  const base = DEEP_SKY_PLATES['sky-helios-sunward-limb'];
  const png = readFileSync(resolve(ROOT, base.url.slice(1)));
  const ktx = readFileSync(resolve(ROOT, base.url.slice(1) + '.ktx2'));
  for (const dims of [[png.readUInt32BE(16), png.readUInt32BE(20)],
    [ktx.readUInt32LE(20), ktx.readUInt32LE(24)], [base.width, base.height]]) {
    assert.deepEqual(dims, [width, height]);
  }
  assert.equal(base.residentBytes, plateResidentBytes(width, height));
  assert.ok(base.residentBytes <= plateResidentBytes(2048, 1024));
  assert.equal(frontHeight, 528, 'the berth window contains only the sunward image');
  assert.equal(height - sideHeight, Math.ceil(originalHeight / 4) * 4);
  assert.equal((width / 2) % 4, 0, 'no compression block straddles the eclipse and drydock');
});

test('every region binds a plate that exists, and a plateless region costs nothing', () => {
  let plateless = 0;
  for (const profile of Object.values(SECTOR_VISUAL_PROFILES)) {
    const art = resolveBackgroundPaintedSky(profile);
    if (!art) { plateless++; continue; }
    assert.ok(DEEP_SKY_PLATES[art.plate],
      `${profile.id} binds plate "${art.plate}", which is not in the registry`);
    // The clamp is the guard against this layer quietly becoming the rejected full-field wash.
    assert.ok(art.strength > 0 && art.strength <= 0.35,
      `${profile.id}: plate strength ${art.strength} is outside the authored range`);
    assert.ok(art.parallax >= 0 && art.parallax <= 0.02, `${profile.id}: plate parallax out of range`);
  }
  assert.ok(plateless >= 1,
    'at least one region must stay deliberately plateless, or the feature is a uniform veil');
  assert.equal(resolveBackgroundPaintedSky(SECTOR_VISUAL_PROFILES.fringe), null,
    'the fringe is the plateless region: stars and the tidal filament against empty sky');
});

// ---------------------------------------------------------------------------------------------
// Residency: bounded, and never uploading on a frame with no room for it.
// ---------------------------------------------------------------------------------------------

function fakeResidency({ lastPresentDtMs = 10, mode = undefined } = {}) {
  const loads = [];
  const disposed = [];
  const uploaded = [];
  const state = { ...(mode ? { mode } : {}), render: { lastPresentDtMs } };
  const loader = {
    load(url, onLoad, _onProgress, onError) {
      const texture = { url, disposed: false, dispose() { this.disposed = true; disposed.push(url); } };
      loads.push({ url, onLoad, onError, texture });
      return texture;
    },
  };
  const renderer = { initTexture(texture) { uploaded.push(texture.url); } };
  const residency = new DeepSkyPlateResidency({ loader, renderer, state });
  return { residency, loads, disposed, uploaded, state };
}

test('opening sky requires both authored uploads and binds their strengths before flight advances', (t) => {
  const plate = fakeResidency({ mode: 'loading' });
  const base = fakeResidency({ mode: 'loading' });
  const uniforms = { uPaintedSky: {}, uSkyBase: {}, uPaintedSkyStrength: { value: 0 }, uSkyBaseStrength: { value: 0 } };
  const bg = Object.assign(Object.create(SpaceBackground.prototype), {
    deepSkyPlates: plate.residency, deepSkyBases: base.residency, layerMaterial: { uniforms }, layers: [],
  });
  const core = SECTOR_VISUAL_PROFILES.core;
  bg._requestSkyPlate(core);
  assert.equal(bg.completeOpeningSky(), 'pending');
  plate.loads[0].onLoad();
  assert.equal(plate.residency.pump({ beforeFlight: true }), true);
  assert.equal(bg.completeOpeningSky(), 'pending');
  assert.equal(uniforms.uPaintedSkyStrength.value, 0);
  base.loads[0].onLoad();
  assert.equal(base.residency.pump({ beforeFlight: true }), true);
  assert.equal(bg.completeOpeningSky(), 'ready');
  assert.equal(uniforms.uPaintedSky.value, plate.loads[0].texture);
  assert.equal(uniforms.uSkyBase.value, base.loads[0].texture);
  assert.equal(uniforms.uPaintedSkyStrength.value, resolveBackgroundPaintedSky(core).strength);
  assert.equal(uniforms.uSkyBaseStrength.value, resolveBackgroundSky(core).strength);

  bg._requestSkyPlate(SECTOR_VISUAL_PROFILES.fringe);
  t.mock.method(console, 'error', () => {});
  base.loads[1].onError(new Error('fixture decode failure'));
  assert.equal(base.residency.transitioning, false);
  assert.equal(base.residency.readyId, 'sky-core-trade-constellation');
  assert.equal(bg.completeOpeningSky(), 'failed');

  bg._requestSkyPlate(null);
  assert.equal(bg.completeOpeningSky(), 'ready');
  assert.equal(uniforms.uPaintedSkyStrength.value, 0);
  assert.equal(uniforms.uSkyBaseStrength.value, 0);
});

test('residency never holds more than one active plate plus one incoming', () => {
  const { residency, loads } = fakeResidency();
  const order = ['sky-helios-sunward-limb', 'core-lantern-shelf', 'belt-ochre-shoal', 'anomaly-cold-halo'];
  for (const id of order) {
    residency.request(id);
    assert.ok(residency.residentCount <= DEEP_SKY_MAX_RESIDENT,
      `holding ${residency.residentCount} plates while switching to ${id}`);
    loads[loads.length - 1].onLoad();
    residency.pump();
    assert.ok(residency.residentCount <= DEEP_SKY_MAX_RESIDENT, 'after promotion');
    assert.equal(residency.activeId, id);
  }
  // Four regions visited, and the memory held is one plate, not four.
  assert.equal(residency.residentCount, 1);
  assert.equal(residency.residentBytes, DEEP_SKY_PLATES['anomaly-cold-halo'].residentBytes);

  // A plateless region releases everything rather than keeping the last plate warm.
  residency.request(null);
  assert.equal(residency.residentCount, 0);
  assert.equal(residency.residentBytes, 0);
  assert.equal(residency.readyId, null);
});

test('residency publishes active and incoming textures for context-loss cleanup', () => {
  const { residency, loads } = fakeResidency();
  residency.request('belt-ochre-shoal');
  const incoming = loads[0].texture;
  assert.deepEqual(residency.contextLossResources(), [incoming]);
  loads[0].onLoad();
  assert.equal(residency.pump(), true);
  const active = residency.activeTexture;
  residency.request('core-lantern-shelf');
  assert.deepEqual(residency.contextLossResources(), [active, loads[1].texture]);
});

test('the plate upload waits for a frame with room, and is never skipped forever', () => {
  const { residency, loads, uploaded, state } = fakeResidency({ lastPresentDtMs: 48 });
  residency.request('core-lantern-shelf');
  loads[0].onLoad();

  // A 48 ms present is a frame in trouble. Uploading 10.7 MB into it is the exact hitch this gate
  // exists to prevent, and until the upload happens the plate must not be reported as live.
  for (let frame = 0; frame < HEAVY_ADMISSION_EVENTUAL_SKIP - 1; frame++) {
    assert.equal(residency.pump(), false, `uploaded during a late frame (${frame})`);
    assert.equal(uploaded.length, 0);
    assert.equal(residency.readyId, null, 'a plate must not go live before its upload');
  }

  // Frames recover: the upload lands on the first one that has room.
  state.render.lastPresentDtMs = 9;
  assert.equal(residency.pump(), true);
  assert.deepEqual(uploaded, ['/assets/background/deep-sky/core-lantern-shelf.png']);
  assert.equal(residency.readyId, 'core-lantern-shelf',
    'only after initTexture may the sky start blending the plate in');
  assert.equal(residency.stats().uploads, 1);
});

test('jump previews bind only uploaded plates and keep the outgoing texture until promotion', () => {
  const plate = fakeResidency({ mode: 'flight' });
  const base = fakeResidency({ mode: 'flight' });
  const core = resolveBackgroundPaintedSky(SECTOR_VISUAL_PROFILES.core);
  const vesta = resolveBackgroundPaintedSky(SECTOR_VISUAL_PROFILES.vesta_forge);
  const uniforms = {
    uPaintedSky: {}, uPaintedSkyStrength: {}, uPaintedSkyNext: {}, uPaintedSkyBlend: {},
    uSkyBase: {}, uSkyBaseStrength: {},
  };
  const state = plate.state;
  const target = 'sector_vesta_forge';
  state.world = { sectors: { [target]: { id: target } } };
  state.jump = { state: 'JUMPING', blend: 0.5, targetSectorId: target };
  state.settings = { video: { motionReduce: false } };
  const bg = Object.assign(Object.create(SpaceBackground.prototype), {
    state, deepSkyPlates: plate.residency, deepSkyBases: base.residency,
    _paintedSkyArt: core, _paintedSkyStrength: core.strength, _skyBaseStrength: 0,
    layerMaterial: { uniforms }, layers: [],
  });
  plate.residency.request(core.plate);
  plate.loads[0].onLoad();
  assert.equal(plate.residency.pump(), true);
  bg._adoptActiveSkyPlate();
  const outgoing = plate.residency.activeTexture;
  const frame = () => bg._updateSkyPlateTransition(1 / 60, uniforms);

  frame();
  const incoming = plate.loads[1];
  incoming.onLoad();
  state.render.lastPresentDtMs = 48;
  frame();
  assert.equal(uniforms.uPaintedSkyNext.value, outgoing);
  assert.equal(uniforms.uPaintedSkyBlend.value, 0);
  assert.equal(plate.uploaded.length, 1);

  base.residency.request('sky-belt-broken-dust-lane');
  base.loads[0].onLoad();
  state.render.lastPresentDtMs = 9;
  frame();
  assert.deepEqual(plate.uploaded, [outgoing.url, incoming.texture.url]);
  assert.equal(base.uploaded.length, 0, 'both channels share one upload slot');
  assert.equal(uniforms.uPaintedSkyNext.value, incoming.texture);
  assert.equal(uniforms.uPaintedSkyBlend.value, 0.5);
  assert.equal(uniforms.uPaintedSky.value, outgoing);
  assert.equal(plate.residency.residentCount, 2);
  assert.equal(outgoing.disposed, false);

  frame();
  assert.equal(base.uploaded.length, 1);
  state.settings.video.motionReduce = true;
  frame();
  assert.equal(uniforms.uPaintedSkyNext.value, outgoing);
  assert.equal(uniforms.uPaintedSkyBlend.value, 0);

  state.jump.state = 'IDLE';
  bg._paintedSkyArt = vesta;
  bg._paintedSkyStrength = 0;
  frame();
  assert.equal(uniforms.uPaintedSky.value, incoming.texture);
  assert.equal(plate.residency.readyId, vesta.plate);
  assert.equal(outgoing.disposed, true);
  assert.equal(plate.residency.residentCount, 1);
  assert.equal(plate.uploaded.length, 2, 'promoting the prepared plate never reuploads it');
});

test('an unsuccessful GPU upload leaves the incoming sky pending', () => {
  const { residency, loads } = fakeResidency();
  residency.request('belt-ochre-shoal');
  loads[0].onLoad();
  assert.equal(residency.pump(), true);
  const previous = residency.activeTexture;
  const upload = residency.renderer.initTexture;
  residency.request('core-lantern-shelf');
  loads[1].onLoad();
  residency.renderer.initTexture = () => { throw new Error('GPU upload refused'); };
  assert.equal(residency.pump(), false);
  assert.equal(residency.activeTexture, previous);
  assert.equal(residency.readyId, 'belt-ochre-shoal');
  assert.equal(residency.pendingId, 'core-lantern-shelf');
  residency.renderer.initTexture = upload;
  assert.equal(residency.pump(), true);
  assert.equal(residency.readyId, 'core-lantern-shelf');
});

test('the opening cook may upload the sky behind the loading shell; flight never skips the frame-room gate', () => {
  // The sky managers only pump in flight, so a plate decoded late used to upload inside the first seconds of
  // flight (81 ms of texSubImage2D in the 2026-10-13 profile). The loading cook passes beforeFlight, which is
  // honoured only while state.mode is 'loading'.
  const loading = fakeResidency({ lastPresentDtMs: 48, mode: 'loading' });
  loading.residency.request('core-lantern-shelf');
  loading.loads[0].onLoad();
  assert.equal(loading.residency.pump(), false, 'without the option a late frame still waits');
  assert.equal(loading.uploaded.length, 0);
  assert.equal(loading.residency.pump({ beforeFlight: true }), true, 'the loading cook uploads behind the shell');
  assert.deepEqual(loading.uploaded, ['/assets/background/deep-sky/core-lantern-shelf.png']);
  assert.equal(loading.residency.readyId, 'core-lantern-shelf');

  const flight = fakeResidency({ lastPresentDtMs: 48, mode: 'flight' });
  flight.residency.request('core-lantern-shelf');
  flight.loads[0].onLoad();
  assert.equal(flight.residency.pump({ beforeFlight: true }), false,
    'in flight the option is ignored: a late frame must still wait');
  assert.equal(flight.uploaded.length, 0);
  assert.equal(flight.residency.readyId, null);
});

test('a sustained run of late frames still admits the plate rather than parking it', () => {
  const { residency, loads, uploaded } = fakeResidency({ lastPresentDtMs: 60 });
  residency.request('belt-ochre-shoal');
  loads[0].onLoad();
  let frames = 0;
  while (uploaded.length === 0 && frames < 64) { residency.pump(); frames++; }
  assert.equal(uploaded.length, 1,
    'a machine that never has a fast frame would otherwise never get its sky');
  assert.ok(frames > 1, 'the first late frame must still have been skipped');
});

test('a plate that fails to load leaves a quiet region, not a broken frame', () => {
  const { residency, loads } = fakeResidency();
  const errors = [];
  const consoleError = console.error;
  console.error = (...args) => errors.push(args[0]);
  try {
    residency.request('core-lantern-shelf');
    loads[0].onLoad = null;
    // Simulate the loader's error path.
    const plate = DEEP_SKY_PLATES['core-lantern-shelf'];
    assert.equal(residency.pendingId, plate.id);
    residency.failedIds.add(plate.id);
    residency._releasePending();
    assert.equal(residency.residentCount, 0);
    assert.equal(residency.readyId, null);
    // A failed plate is not retried on every sector entry.
    assert.equal(residency.request('core-lantern-shelf'), false);
  } finally {
    console.error = consoleError;
  }
});

test('dispose releases every plate it was holding', () => {
  const { residency, loads, disposed } = fakeResidency();
  residency.request('belt-ochre-shoal');
  loads[0].onLoad();
  residency.pump();
  residency.request('core-lantern-shelf');   // active + incoming
  assert.equal(residency.residentCount, 2);
  residency.dispose();
  assert.equal(residency.residentCount, 0);
  assert.equal(disposed.length, 2);
  assert.equal(residency.request('belt-ochre-shoal'), false, 'a disposed residency loads nothing');
});

test('the opening cook uploads the sky behind the shell and fails open at its budget instead of throwing', () => {
  const renderer = readFileSync(resolve(ROOT, 'src/render/renderer.js'), 'utf8').replace(/\r\n/g, '\n');
  const start = renderer.indexOf("if (state.mode === 'loading' && this.spaceBg) {\n        const bg = this.spaceBg;");
  assert.ok(start > 0, 'the loading-shell sky upload block exists in the live-sector cook');
  const block = renderer.slice(start, start + 1800);
  assert.match(block, /lane\.pump\(\{ beforeFlight: true \}\)/, 'plates and bases pump on the cook, not in the first seconds of flight');
  assert.match(block, /skyTimedOut = true; break;/, 'a budget overrun leaves the loop');
  assert.match(block, /SKY_UPLOAD_STEP_BUDGET_MS = 4000/, 'the cosmetic plates have their own few-second step budget');
  assert.match(block, /skyStarted >= SKY_UPLOAD_STEP_BUDGET_MS/, 'and the loop checks it, not only the whole-cook budget');
  assert.doesNotMatch(block, /throw new Error/, 'the budget never rejects the cook: later census, touch and admission steps must still run');
  assert.match(block, /recordOpeningCookStep\(state\.render, 'cook\.skyUpload', skyStarted, 'timeout'\)/, 'the overrun is on the cook ledger');
});
