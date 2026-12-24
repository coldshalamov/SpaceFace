import { leanFlightAdmission } from '../src/render/contentManifest.js';
// LEAN PASSES C2: everything a run can draw is proven behind the loading shell; in lean flight a
// proven body owes no compile slice and no residency poll, and a miss is recorded (strict: thrown).
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { BOSS_HULL_BY_DRESSING_KIND } from '../src/data/wholeShipVisualIdentity.js';
import { ENEMY_TYPES } from '../src/data/enemies.js';
import { SECTORS } from '../src/data/sectors.js';
import { createUnreadyDrawableGuard } from '../src/render/pipelineReadiness.js';
import {
  LEAN_PASS_OFFSCREEN,
  LEAN_PASS_SCREEN,
  invalidateLeanProofs,
  leanProofEpoch,
  proveDrawable,
  readLeanPassStats,
} from '../src/render/leanDrawProof.js';
import {
  MANIFEST_BODY_FAMILY_FEEDER,
  MANIFEST_FAMILY_FEEDERS,
  MANIFEST_OWN_LANE_FAMILIES,
  MANIFEST_PASS_OFFSCREEN,
  MANIFEST_PASS_SCREEN,
  adventureSectorManifest,
  createManifestProofLedger,
  manifestEntryId,
  manifestEntryIdsForBody,
  manifestFamiliesForFeeder,
  manifestFamiliesWithoutFeeder,
  manifestProofIdsForWarmedBody,
  manifestProofLedger,
  manifestRoutedFamilies,
  manifestStrict,
  noteUnmanifestedFamily,
  setManifestStrict,
  swarmContentManifest,
} from '../src/render/contentManifest.js';
import {
  allShipSpecsForPrecompile,
  feedManifestProofFromPrecompile,
  invalidatePrecompileState,
  manifestProofContextFor,
  manifestProofPassesFor,
} from '../src/render/precompile.js';
import {
  LEAN_RESIDENCY_HEARTBEAT_MS, createResidencyManager, leanResidencyServiceDue,
} from '../src/render/residencyManager.js';
import { invalidateResidencyContextGeneration, stampGeometryGpuResident } from '../src/render/gpuResidency.js';
import {
  LEAN_LINKED_COMPILE_RESULT,
  compileSubjectsAcrossPresents,
  leanSubjectProgramsLinked,
} from '../src/render/compilePresentSlice.js';
import { assertCompleteAppearanceAdmission } from '../src/render/appearanceAdmissionReceipt.js';
import {
  leanResidencyProofCurrent,
  prepareStartupGpuResidency,
} from '../src/render/residencyManager.js';
import { currentResidencyContextGeneration } from '../src/render/gpuResidency.js';

const swarm = swarmContentManifest();
const enemy = (id) => ({ type: 'ship', data: { lootTableId: id, defId: ENEMY_TYPES.find((e) => e.id === id)?.shipId } });

/** Run `fn` with strict set to `on`, restoring whatever it was (node --test defaults it on). */
function withStrict(on, fn) {
  const was = manifestStrict();
  setManifestStrict(on);
  try { return fn(); } finally { setManifestStrict(was); }
}

test('node --test runs the manifest strict: a missing family is a test failure, not a warning', () => {
  assert.equal(typeof process.env.NODE_TEST_CONTEXT, 'string', 'this file runs under node --test');
  assert.equal(manifestStrict(), true);
});

test('every family flight reads names a load-time feeder; every other family is an own lane', () => {
  // The routed families and the fed families are the same set: a proof for a family flight never
  // reads would vouch for nothing, and a routed family without a feeder would miss forever.
  assert.deepEqual(Object.keys(MANIFEST_FAMILY_FEEDERS).sort(), manifestRoutedFamilies());
  const families = new Set(swarm.entries.map((entry) => entry.family));
  for (const sector of SECTORS) for (const entry of adventureSectorManifest(sector).entries) families.add(entry.family);
  families.add('player-hull');
  const own = new Set(MANIFEST_OWN_LANE_FAMILIES);
  const unaccounted = [...families].filter((family) => !MANIFEST_FAMILY_FEEDERS[family] && !own.has(family)).sort();
  assert.deepEqual(unaccounted, [], `families neither fed nor own-lane: ${unaccounted.join(', ')}`);
  for (const family of own) assert.equal(MANIFEST_FAMILY_FEEDERS[family], undefined, `${family} is own-lane and fed`);
  assert.deepEqual(manifestFamiliesWithoutFeeder(swarm), []);
  assert.deepEqual(manifestFamiliesWithoutFeeder({ entries: [{ family: 'mystery', id: 'x' }] }), ['mystery']);
  // Every feeder named owns at least one family.
  for (const feeder of new Set(Object.values(MANIFEST_FAMILY_FEEDERS))) {
    assert.ok(manifestFamiliesForFeeder(feeder).length > 0, feeder);
  }
});

test('ledger: proofs are per context and per variant, misses latch until consumed, the receipt names what is unproven', () => {
  const ledger = createManifestProofLedger();
  ledger.begin(swarm, { context: 'r1:g0' });
  const hull = swarm.entries.find((entry) => entry.family === 'enemy-hull');
  const id = manifestEntryId(hull.family, hull.id);
  assert.equal(ledger.isProven(id), false);
  ledger.noteProven(hull.family, hull.id, [MANIFEST_PASS_SCREEN], 'r1:g0');
  assert.equal(ledger.isProven(id), true);
  assert.equal(ledger.isProven(id, { pass: MANIFEST_PASS_SCREEN }), true);
  assert.equal(ledger.isProven(id, { pass: MANIFEST_PASS_OFFSCREEN }), false, 'only the variant compiled');
  assert.equal(ledger.isProven(id, { context: 'r1:g1' }), false, 'another context reads unproven');

  const receipt = ledger.receipt();
  const routed = swarm.entries.filter((entry) => MANIFEST_FAMILY_FEEDERS[entry.family]);
  assert.equal(receipt.entries, routed.length, 'only the entries flight reads are counted');
  assert.equal(receipt.proven, 1);
  assert.equal(receipt.complete, false);
  const otherHull = swarm.entries.filter((entry) => entry.family === 'enemy-hull')[1];
  assert.ok(receipt.missing.includes(manifestEntryId('enemy-hull', otherHull.id)));
  assert.ok(receipt.ownLaneFamilies.includes('pickup'), 'drops have no per-id load completion: own lane');
  assert.ok(!receipt.missing.some((entryId) => entryId.startsWith('pickup|')), 'a drop is never reported missing');
  assert.ok(receipt.ownLaneFamilies.includes('weapon-projectile'), 'own-lane families are listed apart');
  assert.ok(!receipt.missing.some((entryId) => entryId.startsWith('weapon-projectile|')), 'never reported missing');
  assert.equal(ledger.receipt({ pass: MANIFEST_PASS_OFFSCREEN }).proven, 0, 'the screen-only proof is not the flight variant');

  // A write under a new context (context loss + restore) starts over.
  ledger.noteProven('pickup', 'x', undefined, 'r1:g1');
  assert.equal(ledger.isProven(id), false);
  assert.equal(ledger.context(), 'r1:g1');

  // Misses latch on every call and stay latched until the residency service consumes them: a miss
  // raised inside the service's own mesh-build drain must survive to wake the next run.
  assert.equal(ledger.missPending(), false);
  ledger.noteMiss('enemy-hull|a');
  ledger.noteMiss('enemy-hull|a');
  assert.equal(ledger.missPending(), true, 'the same key latches again: no once-only dedupe');
  assert.equal(ledger.missPending(), true, 'reading does not clear it');
  assert.equal(ledger.consumeMisses(), 2);
  assert.equal(ledger.missPending(), false, 'consumed by the service run');
  assert.equal(ledger.receipt().missRows['unproven:enemy-hull|a'], 2);

  ledger.invalidate();
  assert.equal(ledger.context(), null);
  assert.equal(ledger.isProven(manifestEntryId('pickup', 'x')), false);
});

test('lean in-flight decision: proven owes nothing, a miss is recorded, legacy is untouched', () => {
  const ledger = createManifestProofLedger();
  ledger.begin(swarm, { context: 'c' });
  const [first, second, third] = swarm.enemyIds;
  ledger.noteProven('enemy-hull', first, undefined, 'c');
  ledger.noteProven('enemy-hull', third, [MANIFEST_PASS_SCREEN], 'c');

  assert.deepEqual(leanFlightAdmission(enemy(first), { lean: false, ledger }), { owed: true, reason: 'legacy' });
  assert.equal(ledger.missPending(), false, 'legacy records nothing');

  const proven = leanFlightAdmission(enemy(first), { lean: true, ledger });
  assert.equal(proven.owed, false);
  assert.equal(proven.reason, 'proven');
  assert.equal(ledger.missPending(), false);

  // The flight world draws the off-screen variant: a screen-only proof (the title-dwell warm)
  // does not vouch for it, unless the caller says its route draws to the screen.
  assert.equal(leanFlightAdmission(enemy(third), { lean: true, ledger }).reason, 'unproven');
  assert.equal(leanFlightAdmission(enemy(third), { lean: true, ledger, pass: MANIFEST_PASS_SCREEN }).owed, false);
  ledger.consumeMisses();

  const unproven = leanFlightAdmission(enemy(second), { lean: true, ledger });
  assert.deepEqual([unproven.owed, unproven.reason], [true, 'unproven']);
  assert.equal(ledger.missPending(), true, 'an unproven family wakes the residency service');

  ledger.consumeMisses();
  const gap = withStrict(false, () => leanFlightAdmission({ type: 'ship', data: { lootTableId: 'no_such_hull' } }, { lean: true, ledger }));
  assert.deepEqual([gap.owed, gap.reason], [true, 'unmanifested']);
  assert.equal(ledger.missPending(), true);

  // A body another mode's manifest names (an Adventure law hull in a Swarm run that never fields
  // it) is unproven for this run, never a manifest gap: strict mode must not throw on it.
  const adventureOnly = adventureSectorManifest(SECTORS[0]).enemyIds.find((id) => !swarm.enemyIds.includes(id));
  if (adventureOnly) {
    withStrict(true, () => {
      assert.equal(leanFlightAdmission(enemy(adventureOnly), { lean: true, ledger }).reason, 'unproven');
    });
  }

  // Swarm drops: the kind is generic, the drop id names the manifest entry for coverage, so
  // strict mode never throws on a real drop. Drops are an own lane (no per-drop load outcome):
  // the lean decision leaves them on today's path without a miss.
  const drop = { type: 'pickup', data: { kind: 'swarm_drop', dropId: swarm.entries.find((e) => e.family === 'pickup').id } };
  withStrict(false, () => {
    assert.equal(noteUnmanifestedFamily('pickup|swarm_drop', drop, () => { throw new Error('warned'); }), false);
  });
  ledger.consumeMisses();
  withStrict(true, () => {
    assert.equal(leanFlightAdmission(drop, { lean: true, ledger }).reason, 'no-family');
    assert.equal(noteUnmanifestedFamily('pickup|swarm_drop', drop), false);
  });
  assert.equal(ledger.missPending(), false, 'a drop never latches a miss');

  // Projectiles have no per-weapon route (the manifest names only hostile weapons): a player
  // shot never reads as a miss, per shot.
  ledger.consumeMisses();
  assert.equal(leanFlightAdmission({ type: 'projectile', data: { weaponId: 'player_only_gun' } }, { lean: true, ledger }).reason, 'no-family');
  assert.equal(ledger.missPending(), false);

  assert.equal(leanFlightAdmission({ type: 'asteroid', data: {} }, { lean: true, ledger }).reason, 'no-family');
  assert.equal(leanFlightAdmission(enemy(first), { lean: true, ledger, context: 'other' }).owed, true,
    'a proof from another GPU context never vouches');

  // The enemy's own hull decides, never a traffic hull sharing its ship id.
  assert.deepEqual(manifestEntryIdsForBody(enemy(first)).slice(0, 1), [manifestEntryId('enemy-hull', first)]);
  assert.deepEqual(manifestEntryIdsForBody({ type: 'pickup', data: { kind: 'swarm_drop', dropId: 'magnet' } }), []);
});

test('strict manifest: an unmanifested family in flight is a test failure, never paced in', () => {
  const ledger = createManifestProofLedger();
  ledger.begin(swarm, { context: 'c' });
  withStrict(true, () => {
    assert.throws(() => noteUnmanifestedFamily('ship|no_such_hull', { data: { lootTableId: 'no_such_hull' } }, () => {}),
      /not in the content manifest \(strict\)/);
    assert.throws(() => leanFlightAdmission({ type: 'ship', data: { lootTableId: 'no_such_hull' } }, { lean: true, ledger }),
      /strict/);
    // A manifest body never throws.
    assert.equal(noteUnmanifestedFamily('ship|x', { data: { lootTableId: 'wasp_swarmer' } }, () => {}), false);
  });
});

test('every unmanifested body sighting records a miss', () => {
  const ledger = manifestProofLedger();
  const gap = { data: { lootTableId: 'no_such_hull' } };
  withStrict(false, () => {
    ledger.consumeMisses();
    noteUnmanifestedFamily('ship|gap', gap, () => {});
    noteUnmanifestedFamily('ship|gap', gap, () => {});
    assert.equal(ledger.consumeMisses(), 2, 'every repeat latches: the warn-once dedupe never hides a miss');
  });
});

test('precompile proves roster hulls and leaves dedicated arena models to their own loader', () => {
  const renderer = { name: 'fake-renderer' };
  const ledger = createManifestProofLedger();
  const context = manifestProofContextFor(renderer);
  assert.equal(context, manifestProofContextFor(renderer), 'stable per renderer and context');
  assert.notEqual(context, manifestProofContextFor({ name: 'other' }), 'another renderer is another context');
  ledger.begin(swarm, { context });
  const compiledShipKeys = new Set(allShipSpecsForPrecompile().map((spec) => spec.key));
  const fed = feedManifestProofFromPrecompile(renderer, { compiledShipKeys, ledger });
  assert.ok(fed.hulls > 0);
  assert.equal(fed.families, undefined, 'the global group proves no own-lane family');

  const receipt = ledger.receipt();
  // A room-specific GLB must never borrow the generic roster hull's proof.
  const dedicated = swarm.entries.filter(entry => entry.family === 'enemy-hull'
    && Object.hasOwn(BOSS_HULL_BY_DRESSING_KIND, entry.id)).map(entry => manifestEntryId(entry.family, entry.id));
  assert.deepEqual(receipt.missing.filter(id => id.startsWith('enemy-hull|')).sort(), dedicated.sort());
  const unprovenFamilies = new Set(receipt.missing.filter(id => !dedicated.includes(id))
    .map(id => id.slice(0, id.indexOf('|'))));
  // What is still open belongs only to the renderer's run-manifest cook.
  for (const family of unprovenFamilies) {
    assert.equal(MANIFEST_FAMILY_FEEDERS[family], MANIFEST_BODY_FAMILY_FEEDER, `${family} is unproven but not renderer-fed`);
  }
  for (const id of swarm.enemyIds) {
    assert.equal(leanFlightAdmission(enemy(id), { lean: true, ledger }).owed, false, `${id} owes flight work`);
  }

  // A context loss: the residency generation moves, the old proofs no longer vouch.
  invalidateResidencyContextGeneration();
  assert.notEqual(manifestProofContextFor(renderer), context);
  assert.equal(leanFlightAdmission(enemy(swarm.enemyIds[0]), { lean: true, ledger, context: manifestProofContextFor(renderer) }).owed, true);
});

test('a precompile run records only the variants it linked', () => {
  assert.deepEqual(manifestProofPassesFor({}), [MANIFEST_PASS_SCREEN, MANIFEST_PASS_OFFSCREEN],
    'own compile: screen plus the linear off-screen workspace variant');
  assert.deepEqual(manifestProofPassesFor({ incremental: true, preparePipelines: async () => {} }), [MANIFEST_PASS_SCREEN],
    'the title-dwell host compile links the null (screen) target only');
  assert.deepEqual(manifestProofPassesFor({ preparePipelines: async () => {}, proofPasses: [MANIFEST_PASS_OFFSCREEN] }),
    [MANIFEST_PASS_OFFSCREEN], 'a host that says what it linked is believed');

  const renderer = { name: 'screen-only' };
  const ledger = createManifestProofLedger();
  const context = manifestProofContextFor(renderer);
  ledger.begin(swarm, { context });
  feedManifestProofFromPrecompile(renderer, {
    compiledShipKeys: new Set(allShipSpecsForPrecompile().map((spec) => spec.key)), ledger, passes: [MANIFEST_PASS_SCREEN],
  });
  const hull = manifestEntryId('enemy-hull', swarm.enemyIds[0]);
  assert.equal(ledger.isProven(hull, { pass: MANIFEST_PASS_SCREEN }), true);
  assert.equal(ledger.isProven(hull, { pass: MANIFEST_PASS_OFFSCREEN }), false,
    'a screen-only warm never vouches for the flight variant');
  assert.equal(leanFlightAdmission(enemy(swarm.enemyIds[0]), { lean: true, ledger, context }).owed, true);
});

test('precompile invalidation clears the realm ledger', () => {
  const ledger = manifestProofLedger();
  ledger.begin(swarm, { context: 'realm' });
  ledger.noteProven('enemy-hull', swarm.enemyIds[0], undefined, 'realm');
  invalidatePrecompileState({ name: 'r' }, { dispose: false });
  assert.equal(ledger.context(), null);
  assert.equal(ledger.isProven(manifestEntryId('enemy-hull', swarm.enemyIds[0])), false);
});

test('lean residency service: idle poll skipped in Swarm flight, everything with work still runs', () => {
  assert.equal(leanResidencyServiceDue({ lean: false, flying: true, urgency: 0 }), true, 'legacy: always today');
  assert.equal(leanResidencyServiceDue({ lean: true, flying: false, urgency: 0 }), true, 'loading/menus: today');
  assert.equal(leanResidencyServiceDue({ lean: true, flying: true, urgency: 0 }), true, 'never ran: run once');
  assert.equal(leanResidencyServiceDue({ lean: true, flying: true, urgency: 0, sinceLastRunMs: 100 }), false,
    'idle poll skipped between heartbeats');
  assert.equal(leanResidencyServiceDue({ lean: true, flying: true, urgency: 0, sinceLastRunMs: LEAN_RESIDENCY_HEARTBEAT_MS }),
    true, 'the heartbeat keeps the catch-all lanes (distance poll, cache decay) alive at ~2 Hz');
  assert.ok(LEAN_RESIDENCY_HEARTBEAT_MS <= 500, 'the poll keeps most of its 2 s lookahead runway');
  assert.equal(leanResidencyServiceDue({ lean: true, flying: true, urgency: 1, sinceLastRunMs: 1 }), true, 'sliced pass in flight');
  assert.equal(leanResidencyServiceDue({ lean: true, flying: true, urgency: 2, sinceLastRunMs: 1 }), true, 'spawn/despawn work');
  assert.equal(leanResidencyServiceDue({ lean: true, flying: true, urgency: 0, manifestMiss: true, sinceLastRunMs: 1 }), true, 'a miss');
  assert.equal(leanResidencyServiceDue({ lean: true, flying: true, worldStreams: true, sinceLastRunMs: 1 }), false,
    'streaming alone no longer wakes the entire service on the next frame');
  assert.equal(leanResidencyServiceDue({ lean: true, flying: true, worldStreams: true, sinceLastRunMs: 250 }), true,
    'Adventure keeps the neighbour-sector poll at four per second');
  assert.equal(leanResidencyServiceDue({ lean: true, flying: true, urgency: 0, managerOwesWork: true, sinceLastRunMs: 1 }), true);

  const manager = createResidencyManager({ requestRoots: () => Promise.resolve() });
  assert.equal(manager.serviceOwed(), false);
  const root = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  manager.requestUpload(root, 'geometry');
  assert.equal(manager.serviceOwed(), true, 'a queued upload is owed work');
  manager.noteLeanServiceSkip();
  assert.equal(manager.snapshot().leanServiceSkips, 1);
  manager.dispose();
  assert.equal(manager.serviceOwed(), false);
});

test('the compile slicer has no skip option: every subject it is given runs its whole per-subject work', async () => {
  const subjects = ['a', 'b', 'c', 'd'];
  const compiled = [];
  await compileSubjectsAcrossPresents(subjects, async (s) => { compiled.push(s); }, null,
    { isProven: () => true });
  assert.deepEqual(compiled, subjects,
    'environment stamping and shadow admission live in compileOne: the slicer never drops a subject');
});

// A renderer the C1 proof accepts (stable properties records, like three's WebGLProperties) that
// a residency prepare can also drive (initTexture, getContext): the proofs below are real
// leanDrawProof.proveDrawable proofs, never a hand-built shape.
function proofRenderer() {
  const records = new Map();
  const uploads = [];
  const gl = { isContextLost: () => false };
  const renderer = {
    info: { programs: [] },
    toneMapping: THREE.NoToneMapping,
    outputColorSpace: THREE.SRGBColorSpace,
    getRenderTarget() { return null; },
    properties: { get(key) { let rec = records.get(key); if (!rec) { rec = {}; records.set(key, rec); } return rec; } },
    initTexture(texture) { uploads.push(texture); },
    getContext: () => gl,
    userData: { spacefaceQueuePipelineAdmission: () => Promise.resolve() },
    renderBufferDirect() { return 'drawn'; },
    __sfResidencyManager: {
      admitGeometry: () => true, noteDrawn: () => true, noteRefusedDraw() {}, noteTextureFault() {},
    },
  };
  // The C1 guard installs the variant resolver a proof is made with.
  createUnreadyDrawableGuard(renderer);
  const residentTexture = () => {
    const texture = new THREE.Texture({ width: 1, height: 1, complete: true });
    texture.needsUpdate = true;
    renderer.properties.get(texture).__webglTexture = {};
    renderer.properties.get(texture).__version = texture.version;
    return texture;
  };
  const link = (material) => {
    const program = { name: 'p', program: {}, cacheKey: 'key:' + material.uuid, isReady: () => true };
    Object.assign(renderer.properties.get(material), {
      currentProgram: program, programs: new Map(), __version: material.version,
      instancing: false, instancingColor: false, instancingMorph: false,
      toneMapping: renderer.toneMapping, outputColorSpace: renderer.outputColorSpace, needsLights: false,
    });
  };
  const provenMesh = (texture) => {
    const material = new THREE.MeshBasicMaterial({ map: texture });
    link(material);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    stampGeometryGpuResident(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    const result = proveDrawable(mesh, { renderer });
    assert.equal(result.proven, true, result.reason);
    return mesh;
  };
  return { renderer, uploads, residentTexture, provenMesh };
}

const prepareOptions = { includeGeometry: false, yieldToMain: async () => {} };

test('a residency prepare skips the material scan of objects whose draw proof is current', async () => {
  const { renderer, uploads, residentTexture, provenMesh } = proofRenderer();
  const provenTexture = residentTexture();
  const coldTexture = new THREE.Texture();
  const proven = provenMesh(provenTexture);
  assert.equal(typeof proven.__sfLeanProven.epoch, 'number', 'a real C1 proof carries its epoch');
  assert.equal(leanResidencyProofCurrent(proven, renderer), true);
  const cold = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ map: coldTexture }));
  const root = new THREE.Group();
  root.add(proven, cold);

  const lean = await prepareStartupGpuResidency(renderer, root, { ...prepareOptions, skipLeanProven: true });
  assert.equal(lean.leanProvenSkipped, 1);
  assert.equal(lean.textures, 1, 'only the unproven object was scanned');
  assert.ok(!uploads.includes(provenTexture));

  const legacy = await prepareStartupGpuResidency(renderer, root, { ...prepareOptions, skipLeanProven: false });
  assert.equal(legacy.leanProvenSkipped, undefined, 'legacy receipt shape unchanged');
  assert.equal(legacy.textures, 2, 'legacy scans everything');

  // Anything that moved since the proof is scanned again.
  provenTexture.version += 1;
  assert.equal(leanResidencyProofCurrent(proven, renderer), false, 're-versioned texture');
  provenTexture.version -= 1;
  proven.material.version += 1;
  assert.equal(leanResidencyProofCurrent(proven, renderer), false, 're-versioned material');
  proven.material.version -= 1;
  assert.equal(leanResidencyProofCurrent(proven, { other: true }), false, 'another renderer');
  proven.userData.spacefaceQualityTierGeometries = [new THREE.BoxGeometry()];
  assert.equal(leanResidencyProofCurrent(proven, renderer), false, 'tier geometries were never proven');
  delete proven.userData.spacefaceQualityTierGeometries;
  assert.equal(leanResidencyProofCurrent(proven, renderer), true, 'unchanged again: still current');
  invalidateResidencyContextGeneration();
  assert.equal(leanResidencyProofCurrent(proven, renderer), false, 'context lost');
  const restore = await prepareStartupGpuResidency(renderer, root, { ...prepareOptions, skipLeanProven: true, ignoreResidentStamps: true });
  assert.equal(restore.textures, 2, 'a stale proof is scanned again');
});

test('a shared texture eviction reaches all its users without a sector-wide rescan', async () => {
  const { renderer, residentTexture, provenMesh } = proofRenderer();
  const shared = residentTexture();
  const left = provenMesh(shared), right = provenMesh(shared);
  const other = provenMesh(residentTexture());
  const root = new THREE.Group();
  root.add(left, right, other);
  right.visible = false;
  shared.dispose();
  assert.equal(leanResidencyProofCurrent(left, renderer), false);
  assert.equal(leanResidencyProofCurrent(other, renderer), true);
  left.geometry.dispose();
  assert.equal(leanResidencyProofCurrent(right, renderer), false);
  assert.equal(leanResidencyProofCurrent(other, renderer), true);
  const prepared = await prepareStartupGpuResidency(renderer, root, { ...prepareOptions, skipLeanProven: true });
  assert.equal(prepared.leanProvenSkipped, 1);
  assert.equal(prepared.textures, 1);
});

test('a hidden body whose proven texture was disposed is scanned again on re-admission', async () => {
  const { renderer, residentTexture, provenMesh } = proofRenderer();
  const texture = residentTexture();
  const hidden = provenMesh(texture);
  hidden.visible = false;
  const root = new THREE.Group();
  root.add(hidden);
  assert.equal(leanResidencyProofCurrent(hidden, renderer), true);

  // Evicted while hidden: dispose() keeps texture.version, so the proof must track actual disposal. The
  // body was never drawn, so the draw guard never marked its proof stale either.
  const versionBefore = texture.version;
  texture.dispose();
  assert.equal(texture.version, versionBefore, 'dispose does not re-version the texture');
  assert.ok(hidden.__sfLeanProven, 'the undrawn body still carries its proof');
  assert.equal(leanResidencyProofCurrent(hidden, renderer), false, 'a disposed proven texture stales the proof');
  const prepared = await prepareStartupGpuResidency(renderer, root, { ...prepareOptions, skipLeanProven: true });
  assert.equal(prepared.leanProvenSkipped, 0, 'nothing skipped');
  assert.equal(prepared.textures, 1, 'its textures are scanned and re-admitted before it reappears');
});

test('invalidateLeanProofs (lights rebuilt, context restored, pass reconfigured) stales the residency skip', async () => {
  const { renderer, residentTexture, provenMesh } = proofRenderer();
  const mesh = provenMesh(residentTexture());
  assert.equal(leanResidencyProofCurrent(mesh, renderer), true);
  invalidateLeanProofs();
  assert.equal(leanResidencyProofCurrent(mesh, renderer), false);
  const root = new THREE.Group();
  root.add(mesh);
  const prepared = await prepareStartupGpuResidency(renderer, root, { ...prepareOptions, skipLeanProven: true });
  assert.equal(prepared.leanProvenSkipped, 0);
  assert.equal(prepared.textures, 1);

  // A fresh proof under the new epoch is current again.
  assert.equal(proveDrawable(mesh, { renderer }).proven, true);
  assert.equal(leanResidencyProofCurrent(mesh, renderer), true);
});

test('linked-program check: only a subject whose every material holds a live program for the variant skips its compile', () => {
  const { renderer, residentTexture, provenMesh } = proofRenderer();
  const linked = provenMesh(residentTexture());
  assert.equal(leanSubjectProgramsLinked(linked, renderer, LEAN_PASS_SCREEN), true);
  assert.equal(leanSubjectProgramsLinked(linked, renderer, LEAN_PASS_OFFSCREEN), false,
    'linked for the screen variant only: the linear off-screen variant is not, so it compiles');

  // A fresh material instance (a clone a new body carries) has no program: it compiles as today.
  const fresh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  assert.equal(leanSubjectProgramsLinked(fresh, renderer, LEAN_PASS_SCREEN), false);
  const group = new THREE.Group();
  group.add(linked, fresh);
  assert.equal(leanSubjectProgramsLinked(group, renderer, LEAN_PASS_SCREEN), false, 'one unlinked material compiles the subject');

  // The environment stamp (or any edit) re-versions the material: the bound program is stale.
  linked.material.version += 1;
  assert.equal(leanSubjectProgramsLinked(linked, renderer, LEAN_PASS_SCREEN), false);
  linked.material.version -= 1;
  assert.equal(leanSubjectProgramsLinked(linked, renderer, LEAN_PASS_SCREEN), true);

  // A linked subject's receipt is a complete admission (its pending latch releases as compiled).
  assert.doesNotThrow(() => assertCompleteAppearanceAdmission([LEAN_LINKED_COMPILE_RESULT, [LEAN_LINKED_COMPILE_RESULT]]));

  // No guard installed (no variant resolver), no materials, or nothing: never proven.
  assert.equal(leanSubjectProgramsLinked(linked, { properties: renderer.properties }, LEAN_PASS_SCREEN), false);
  assert.equal(leanSubjectProgramsLinked(new THREE.Group(), renderer, LEAN_PASS_SCREEN), false);
  assert.equal(leanSubjectProgramsLinked(null, renderer, LEAN_PASS_SCREEN), false);
});

test('a loading-phase residency prepare scans everything even with lean on (the skip is opt-in for flight)', async () => {
  const { renderer, residentTexture, provenMesh } = proofRenderer();
  const proven = provenMesh(residentTexture());
  const cold = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ map: new THREE.Texture() }));
  const root = new THREE.Group();
  root.add(proven, cold);
  assert.equal(leanResidencyProofCurrent(proven, renderer), true);
  const loading = await prepareStartupGpuResidency(renderer, root, { ...prepareOptions });
  assert.equal(loading.leanProvenSkipped, undefined, 'no skip unless the in-flight caller asks');
  assert.equal(loading.textures, 2);
  const adoption = await prepareStartupGpuResidency(renderer, root, {
    ...prepareOptions, skipLeanProven: true, ignoreResidentStamps: true,
  });
  assert.equal(adoption.leanProvenSkipped, undefined, 'a context restore never skips, even when asked');
});

test('the proof epoch reads as a plain integer without allocating a stats copy', () => {
  const before = leanProofEpoch();
  assert.equal(typeof before, 'number');
  assert.equal(readLeanPassStats().epoch, before);
  invalidateLeanProofs();
  assert.equal(leanProofEpoch(), before + 1);
});

test('a warmed exemplar proves exactly its own hull entry', () => {
  const [first] = swarm.enemyIds;
  const shipId = ENEMY_TYPES.find((e) => e.id === first)?.shipId;
  assert.deepEqual(manifestProofIdsForWarmedBody(enemy(first)), [['enemy-hull', first]],
    'an enemy exemplar never vouches for the traffic hull that shares its ship id');
  assert.deepEqual(manifestProofIdsForWarmedBody({ type: 'ship', isPlayer: true, data: { defId: 'ship_wasp' } }),
    [['player-hull', 'ship_wasp']]);
  assert.deepEqual(manifestProofIdsForWarmedBody({ type: 'ship', data: { defId: 'ship_mule', trafficRole: 'hauler' } }),
    [['traffic-hull', 'ship_mule']]);
  assert.deepEqual(manifestProofIdsForWarmedBody({ type: 'pickup', data: { dropId: 'magnet' } }), []);
  assert.deepEqual(manifestProofIdsForWarmedBody(null), []);

  // Fed for the off-screen variant on a context, the flight decision reads it as proven.
  const ledger = createManifestProofLedger();
  ledger.begin(swarmContentManifest({ playerShipId: 'ship_wasp' }), { context: 'ctx' });
  for (const [family, id] of manifestProofIdsForWarmedBody(enemy(first))) {
    ledger.noteProven(family, id, [MANIFEST_PASS_OFFSCREEN], 'ctx');
  }
  ledger.noteFeeder(MANIFEST_BODY_FAMILY_FEEDER, { ok: true, context: 'ctx' });
  assert.equal(leanFlightAdmission(enemy(first), { lean: true, ledger, context: 'ctx' }).owed, false);
  assert.equal(ledger.missPending(), false);
  void shipId;
});

test('native submission reuses uploaded bindings until a refit, shadow change or device reset', () => {
  const { renderer, residentTexture, provenMesh } = proofRenderer();
  const mesh = provenMesh(residentTexture());
  const scene = new THREE.Scene();
  renderer.__sfPresentedPass = true;
  const draw = () => renderer.renderBufferDirect(null, scene, mesh.geometry, mesh.material, mesh, null);
  const scans = () => renderer.__sfBindingScans || 0;
  for (let i = 0; i < 8; i++) assert.equal(draw(), 'drawn');
  assert.equal(scans(), 0);
  const previous = mesh.material;
  mesh.material.map = residentTexture();
  assert.equal(leanResidencyProofCurrent(mesh, renderer), false);
  assert.equal(draw(), 'drawn');
  assert.equal(scans(), 1);
  assert.equal(draw(), 'drawn');
  assert.equal(scans(), 1);
  renderer.shadowMap = { enabled: true, type: THREE.PCFShadowMap };
  assert.equal(draw(), 'drawn');
  assert.equal(scans(), 2);
  renderer.shadowMap.type = THREE.BasicShadowMap;
  assert.equal(draw(), 'drawn');
  assert.equal(scans(), 3);
  invalidateResidencyContextGeneration();
  assert.equal(mesh.__sfPresentedMaterial, previous);
  stampGeometryGpuResident(mesh.geometry);
  assert.equal(draw(), 'drawn');
  assert.equal(scans(), 4);
  assert.equal(mesh.__sfPresentedMaterial, previous);
});
