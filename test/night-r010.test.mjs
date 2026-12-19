// R010 (EMBER-NIGHT 20261219T000100Z) — census + parity pins for the
// anvilOrchardNative.js card sites: lookup (some/find/findIndex), encode
// (JSON.stringify body/state), scope (module nextRevision), alloc
// (keys.map / rows.map / new Set / new Map).
//
// CENSUS (derived from live producers at the attack sites, post-change lines):
// Sizes: G.parts=31 (all ids unique), G.rigs=6 (2 tied jaws per socket),
// frame points=402 across 31 parts. Raw orchardFrameBodySpec() JSON is
// ~26.7 KB (derived mirror of anvilOrchardBody.js over the geometry JSON);
// collar-state JSON is 192 B (schemaVersion/sourceSha 64/sourceRevision/
// progress[3]/cycles[3], exact key order of createOrchardCollarState).
// Public entries exercised: sg02 owner sync/step/publish/readOrchardFramePose
// (via createSg02DynamicBodyOwner, as in foundation/motor suites),
// requestOrchardMotion, rebuildWorldFromEntities, facade prepareBackend +
// save serialize/loadEnvelope, orchardPartPose indices via G.
//
// LOOKUP — one landed, two STOP-COLD.
// LANDED parts.findIndex (now L977): advanceOrchardPair runs per completed
// tail per socket with a pending intent (publishOrchardCompletedContacts,
// ≤1 advance/socket/tick while a jaw travels its 30 ticks). Frozen G metadata
// already has the rigByPart inverse-map precedent (L27); partIndexById (L30)
// is built first-wins exactly like findIndex, and `?? -1` keeps the absent-id
// sentinel so orchardPartPose(-1) refuses identically before any mutation
// (moves are computed before the motor phase writes colliders).
// STOP-COLD sourceRecords.some (L470): semanticFrames is ≤1 on the live route
// (one authored landmark frame, planetRuntime rt.orchardFrameId;
// dormantFrames is a Map keyed by entity), so the scan is ≤1×N reference
// compares once per transfer; a prebuilt Set costs N inserts + allocation,
// never less, and must also track the dormant rows the loop itself pushes.
// STOP-COLD rows.find (L476 dormant transfer, L460 resolveOrchardRestoreBody):
// the transfer find runs only for dormant records (≤1 live) over restore rows
// (orchard frame+pods only, built in captureOrchardRestoreInputs); the
// resolve entry has no caller in src (rg: definition only). First-match
// winner semantics are preserved by leaving both scans as-is.
//
// ENCODE — body contract removal landed, state compares STOP-COLD.
// LANDED (capture L138, transfer next L505): `contract:
// JSON.stringify(physicsBody|cache.body)` had NO reader in src (rg
// `\.contract` in src/core+sg02: only the two writes; leases live in a
// WeakMap, preparations travel as an opaque token through sg02 custody calls
// — initialize/spines/retain/checkConstruction are all in this module, and
// sg02 poolGeometryFor reads only its truthiness). The live body guard is
// bodyTree + inertTreeUnchanged in retained() (L154 area), which compares
// descriptor values — including in-place point mutation — without bytes.
// Removal is side-effect-free: authored()/supportedSourceStorage inert-checks
// the body first (plain data descriptors only), so by stringify time there
// were no getters/toJSON for JSON.stringify to invoke. Saves ~26.7 KB of
// stringify + a permanently retained ~26.7 KB string per lease.
// STOP-COLD nextState stringify (L506): 192 B, once per transfer row.
// Reusing old.stateContract when nextState===old.state is NOT exact: between
// the retained(old) gate and the mint, preparePhysicsBodyNormalizationAdoption
// runs; under intervening mutation a fresh stringify and a reused contract
// diverge in post-commit retained(next) (the direct-commit corner), so the
// cache key is not proven. STOP-COLD current() compares (L561-562): 192 B×2
// per row per publication check, transfer-time only (not per tick); hoisting
// either stringify ahead of its short-circuit guard would let a hostile
// state's toJSON throw out of current() instead of returning false. The
// adjacent retained() state compare (L154, per pose read) also stays: a
// field-wise compare is stricter than JSON (JSON omits undefined-valued own
// keys) and key order is part of the compared bytes — no exact replacement
// exists without touching every stateContract producer (capture, transfer,
// motor publish, pod insertion).
//
// SCOPE — STOP-COLD. nextRevision (L32) mints at L300/L507/L1389/L1610/L1717.
// Readers of the minted bindingRevision: laneSimulationService vital-shadow
// JSON (actorId+ownerLife+tick+bindingRevision+..., change detection within a
// realm), anvilOrchardVisuals validation (safe int ≥1), and cross-rebind
// inequality pins (anvil-orchard-package-pose L302 cold!==completed,
// custody-ready suite). A per-owner counter restarts at a successor owner
// (rebuild candidate→destination, retire→new owner), so a same-tick rebind
// could re-mint the predecessor's value and defeat the shadow/inequality
// consumers; cross-owner monotonicity within the realm is the semantics.
// Two realms already have independent module instances and saved collar
// state carries no bindingRevision, so nothing observable crosses realms to
// preserve by splitting. The counter retains no references (leak-free), so
// there is no per-run state to move. Pinned below: interleaved owners mint
// disjoint, increasing revisions; retire+restart continues the sequence.
//
// ALLOC — STOP-COLD all four.
// keys.map descriptor pairs (L433): 13 pairs per orchard entity, once per
// captureOrchardRestoreInputs (recapture is short-circuited by
// coldInputContexts, L405 area); the pairs are RETAINED in the plan row and
// consumed by restoreInputsCurrent on every check — retained snapshot, not
// scratch. rows.map inputs (L532): ≤3 slots × ready sources per transfer,
// over frame+pod rows; the readyPods branch is recomputed per slot because
// the loop body itself performs pod handoffs. new Set(entities) (L441):
// retained in the plan, consumed at L539, sized by the restore entity list,
// allocated once per Continue. new Map() default (L463): the live caller
// (orchardBodyPlugin.prepareTransfer, L2118) always passes contracts — zero
// live surface; restoreMapping (L516) is retained by the transfer closure
// for current(published) checks by design.
//
// These tests pin the current semantics through the live owner/facade route.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { createOrchardCollarState, createOrchardMotorState } from '../src/core/anvilOrchardNative.js';
import { ORCHARD_GEOMETRY as G, orchardFrameBodySpec } from '../src/data/anvilOrchardBody.js';
import { physics } from '../src/core/physics.js';
import { save } from '../src/save/saveSystem.js';
import { asteroidSites } from '../src/systems/asteroidSites.js';

async function fixture(state = createOrchardMotorState()) {
  const sim = createSimulation(), frame = sim.spawn({ type: 'wreck', pos: { x: 0, z: 0 }, rot: 0, radius: G.radius, hull: 300,
    physicsBody: orchardFrameBodySpec(), data: { orchardId: 'anvil_storm_orchard', orchardKind: 'frame', worldRecordId: G.worldRecordId, masslineTetherable: false, orchardCollars: state } });
  const owner = await createSg02DynamicBodyOwner(); owner.syncFromEntities([frame]);
  return { sim, frame, owner, close() { owner.dispose(); sim.dispose(); } };
}
const stepPublish = (owner, tick) => {
  owner.step(1 / 60, tick);
  owner.publishCompletedOrchardContacts(owner.completedOrchardTail(), () => owner.drainContactImpacts());
};

test('lookup landed: tied jaw pair pauses together under a blocker, resumes on removal, exact across the 10->9 boundary', async () => {
  const f = await fixture(); try {
    const peer = f.sim.spawn({ type: 'wreck', pos: { x: 18.4, z: -0.7 }, radius: .3, hull: 100,
      physicsBody: { dynamic: false, shape: 'ball', radius: .3, mass: 10, inertiaY: 10, material: 'station' }, data: {} });
    f.owner.syncFromEntities([f.frame, peer]);
    const rec = f.owner.records.get(f.frame.id);
    const jaws = G.rigs.filter(r => r.socket === 1).map(r => G.parts.findIndex(p => p.id === r.partId));
    assert.equal(jaws.length, 2, 'socket 1 has the tied port/starboard jaw pair');
    const jawPos = () => jaws.map(i => ({ ...rec.colliders[i].translationWrtParent() }));
    const initial = jawPos();
    assert.equal(f.owner.requestOrchardMotion(f.frame, 1, 30, 0), true);

    stepPublish(f.owner, 1);
    assert.equal(f.frame.data.orchardCollars.progress[1], 0, 'blocker pauses the pair');
    assert.deepEqual(jawPos(), initial, 'both tied jaws unchanged while blocked (no partial pair write)');

    f.owner.records.get(peer.id).body.setTranslation({ x: 200, y: 0, z: 200 }, false);
    stepPublish(f.owner, 2);
    assert.equal(f.frame.data.orchardCollars.progress[1], 1, 'removal of the blocker resumes on the next tick');
    const moved = jawPos();
    for (let j = 0; j < 2; j++) assert.ok(moved[j].x !== initial[j].x || moved[j].z !== initial[j].z,
      `tied jaw ${j} moved with its pair (part-index lookup drove both colliders)`);

    for (let tick = 3; tick <= 31; tick++) {
      stepPublish(f.owner, tick);
      assert.equal(f.frame.data.orchardCollars.progress[1], tick - 1, `open tick ${tick}: exactly one increment`);
    }
    assert.equal(f.owner.requestOrchardMotion(f.frame, 1, 0, 31), true);
    for (let tick = 32; tick <= 61; tick++) {
      stepPublish(f.owner, tick);
      assert.equal(f.frame.data.orchardCollars.progress[1], 61 - tick, `close tick ${tick}`);
      if (tick === 51) assert.equal(f.frame.data.orchardCollars.progress[1], 10);
      if (tick === 52) assert.equal(f.frame.data.orchardCollars.progress[1], 9, 'two-digit to one-digit state boundary stays exact');
    }
    assert.deepEqual(f.owner.readOrchardFramePose(f.frame)?.progress, [0, 0, 0]);
  } finally { f.close(); }
});

test('encode landed: repeated reads, in-place body/state alteration refuses, restore re-admits, retained receipt unchanged', async () => {
  const f = await fixture(createOrchardCollarState([0, 14, 30], [1, 2, 3])); try {
    const receipt = f.owner.readOrchardFramePose(f.frame);
    assert.deepEqual(receipt?.progress, [0, 14, 30]);
    assert.deepEqual(f.owner.readOrchardFramePose(f.frame)?.progress, [0, 14, 30], 'repeated read is stable');
    assert.equal(f.owner.readOrchardFramePose(f.frame).bindingRevision, receipt.bindingRevision);

    // In-place body value alteration is caught by the retained bodyTree guard
    // (the removed JSON contract was never compared anywhere).
    const point = f.frame.physicsBody.collisionProxyManifest.convexParts[0].points[0], ox = point.x;
    point.x = ox + 0.01;
    assert.equal(f.owner.readOrchardFramePose(f.frame), null, 'altered body point refuses the pose read');
    point.x = ox;
    assert.deepEqual(f.owner.readOrchardFramePose(f.frame)?.progress, [0, 14, 30], 'exact restore re-admits the same lease');

    // State alteration is caught by the retained stateContract compare.
    const progress = f.frame.data.orchardCollars.progress;
    progress[1] = 15;
    assert.equal(f.owner.readOrchardFramePose(f.frame), null, 'altered collar progress refuses the pose read');
    progress[1] = 14;
    assert.deepEqual(f.owner.readOrchardFramePose(f.frame)?.progress, [0, 14, 30]);

    // Serialization hooks are never invoked on the read path.
    let calls = 0;
    Object.defineProperty(f.frame.physicsBody, 'toJSON', { configurable: true, value() { calls++; return {}; } });
    assert.equal(f.owner.readOrchardFramePose(f.frame), null);
    assert.equal(calls, 0, 'no body serialization happens during a pose read');
    delete f.frame.physicsBody.toJSON;
    assert.deepEqual(f.owner.readOrchardFramePose(f.frame)?.progress, [0, 14, 30]);

    assert.deepEqual(receipt.progress, [0, 14, 30], 'retained receipt is an independent copy, untouched by later mutations');
    assert.ok(Object.isFrozen(receipt.progress));
  } finally { f.close(); }
});

test('encode retry: a construction refused for an altered body point succeeds on retry after exact restore', async () => {
  const sim = createSimulation(), frame = sim.spawn({ type: 'wreck', pos: { x: 13200, z: 8300 }, rot: 0.713,
    radius: G.radius, mass: 1e6, hull: 300, hullMax: 300, flags: { persistent: true }, physicsBody: orchardFrameBodySpec(),
    data: { orchardId: 'anvil_storm_orchard', orchardKind: 'frame', worldRecordId: G.worldRecordId,
      placeId: 'place_anvil_storm_orchard', authoredAssetId: G.assetId, authoredPayloadAssetId: G.assetId,
      masslineTetherable: false, orchardCollars: createOrchardCollarState([0, 14, 0]) } });
  const owner = await createSg02DynamicBodyOwner();
  try {
    const point = frame.physicsBody.collisionProxyManifest.convexParts[0].points[0], ox = point.x;
    point.x = ox + 0.01;
    owner.syncFromEntities([frame]);
    assert.equal(owner.records.size, 0, 'altered source constructs no record');
    assert.equal(owner._pendingNativeRebuilds.size, 1);
    point.x = ox;
    owner.syncFromEntities([frame]);
    assert.equal(owner.records.size, 1, 'retry after exact restore constructs the frame');
    assert.deepEqual(owner.readOrchardFramePose(frame)?.progress, [0, 14, 0]);
  } finally { owner.dispose(); sim.dispose(); }
});

test('scope STOP-COLD pin: two interleaved owners mint disjoint increasing revisions; retire and restart continues the sequence', async () => {
  const a = await fixture(), b = await fixture();
  let aBinding, bBinding;
  try {
    const pa = a.owner.readOrchardFramePose(a.frame), pb = b.owner.readOrchardFramePose(b.frame);
    assert.ok(pa && pb);
    aBinding = pa.bindingRevision; bBinding = pb.bindingRevision;
    assert.notEqual(aBinding, bBinding, 'equal spawn-order frames in two owners never share a bindingRevision');
    assert.ok(bBinding > aBinding, 'the realm-wide mint increases across owners');
    assert.ok(b.owner.requestOrchardMotion(b.frame, 1, 30, 0), true);
    assert.ok(a.owner.requestOrchardMotion(a.frame, 1, 30, 0), true);

    stepPublish(a.owner, 1);
    assert.equal(a.frame.data.orchardCollars.progress[1], 1);
    assert.equal(b.frame.data.orchardCollars.progress[1], 0, 'stepping A does not move B');
    stepPublish(b.owner, 1);
    assert.equal(b.frame.data.orchardCollars.progress[1], 1);
    assert.equal(a.frame.data.orchardCollars.progress[1], 1, 'stepping B does not move A');
    stepPublish(a.owner, 2);
    assert.equal(a.frame.data.orchardCollars.progress[1], 2);
    assert.equal(b.frame.data.orchardCollars.progress[1], 1);
  } finally { a.close(); }
  const c = await fixture();
  try {
    const pc = c.owner.readOrchardFramePose(c.frame);
    assert.ok(pc);
    assert.ok(pc.bindingRevision > bBinding && pc.bindingRevision > aBinding,
      'restarted owner continues the sequence instead of re-minting retired revisions');
    assert.equal(c.frame.data.orchardCollars.progress[1], 0, 'restarted owner starts from its own state');
  } finally { b.close(); c.close(); }
});

test('scope/save parity: scalar Save/Continue preserves progress, mints a new binding, retained pre-save receipt unchanged', async () => {
  const sim = createSimulation({ seed: 424215, systems: [asteroidSites, physics, save] });
  sim.state.mode = 'flight'; sim.state.world.currentSectorId = 'sector_tethys_junction';
  const player = sim.spawn({ type: 'ship', pos: { x: 13400, z: 8300 }, hull: 100, radius: 6, data: { defId: 'ship_kestrel', fittings: [] } });
  sim.state.playerId = player.id;
  sim.spawn({ type: 'wreck', pos: { x: 13200, z: 8300 }, rot: 0.713, radius: G.radius, hull: 300, hullMax: 300, flags: { persistent: true }, physicsBody: orchardFrameBodySpec(), data: {
    orchardId: 'anvil_storm_orchard', orchardKind: 'frame', worldRecordId: G.worldRecordId, placeId: 'place_anvil_storm_orchard', authoredAssetId: G.assetId, authoredPayloadAssetId: G.assetId,
    masslineTetherable: false, orchardCollars: createOrchardCollarState([30, 14, 9]) } });
  const facade = sim.registry.get('physics'), saves = sim.registry.get('save');
  try {
    assert.equal(await facade.prepareBackend(sim.state), true);
    const before = facade._sg02.readOrchardFramePose(sim.state.entityList.find(e => e.data?.orchardKind === 'frame'));
    assert.deepEqual(before?.progress, [30, 14, 9]);
    const envelope = JSON.parse(JSON.stringify(saves.serialize('r010-cold'))); delete envelope.data.physics; delete envelope.checksum;
    assert.equal(saves.loadEnvelope(envelope), true);
    assert.equal(await facade.prepareBackend(sim.state), true);
    assert.equal(sim.state.physicsRuntime.nativeRestore.mode, 'scalar');
    const restored = sim.state.entityList.find(e => e.data?.orchardKind === 'frame'); assert.ok(restored);
    const spec = restored.physicsBody, data = restored.data;
    const after = facade._sg02.readOrchardFramePose(restored);
    assert.deepEqual(after?.progress, [30, 14, 9], 'short-after-long progress survives scalar Continue exactly');
    assert.notEqual(after.bindingRevision, before.bindingRevision, 'cold rebind mints a fresh revision');
    assert.deepEqual(before.progress, [30, 14, 9], 'retained pre-save receipt unchanged by the restore');
    facade._syncSg02DynamicAuthorityEntities(sim.state);
    assert.equal(restored.physicsBody, spec); assert.equal(restored.data, data);
    assert.deepEqual(facade._sg02.readOrchardFramePose(restored)?.progress, [30, 14, 9], 'first ordinary sync keeps the cold lease');
    assert.equal(facade._sg02.requestOrchardMotion(restored, 1, 30, sim.state.tick), true);
    facade._sg02.step(1 / 60, sim.state.tick + 1);
    facade._sg02.publishCompletedOrchardContacts(facade._sg02.completedOrchardTail(), () => facade._sg02.drainContactImpacts());
    assert.equal(restored.data.orchardCollars.progress[1], 15, 'cold motor storage advances after restore');
  } finally { facade._sg02?.dispose(); sim.dispose(); }
});

test('alloc lifecycle: populate -> shrink -> empty -> recycle -> re-enter, retained receipt unchanged, cold rebuilds re-enter cleanly', async () => {
  const f = await fixture(createOrchardMotorState([0, 14, 0])); try {
    const peerSpec = () => ({ dynamic: true, shape: 'ball', radius: .3, mass: 10, inertiaY: 10, material: 'pod' });
    const p1 = f.sim.spawn({ type: 'payload', pos: { x: 200, z: 200 }, radius: 1, hull: 100, physicsBody: peerSpec(), data: {} });
    const p2 = f.sim.spawn({ type: 'payload', pos: { x: 300, z: 300 }, radius: 1, hull: 100, physicsBody: peerSpec(), data: {} });
    f.owner.syncFromEntities([f.frame, p1, p2]);
    assert.equal(f.owner.records.size, 3, 'populated: frame + two peers');
    const retained = f.owner.readOrchardFramePose(f.frame);
    assert.deepEqual(retained?.progress, [0, 14, 0]);

    f.owner.syncFromEntities([f.frame]);
    assert.equal(f.owner.records.size, 1, 'shrunk: peers retired, frame lease live');
    assert.deepEqual(f.owner.readOrchardFramePose(f.frame)?.progress, [0, 14, 0]);

    f.owner.syncFromEntities([]);
    assert.equal(f.owner.records.size, 0, 'emptied: no live records');
    assert.equal(f.owner.readOrchardFramePose(f.frame), null, 'emptied: no pose lease');

    f.owner.syncFromEntities([f.frame]);
    assert.equal(f.owner.records.size, 1, 'recycled: frame record re-created');
    const recycled = f.owner.readOrchardFramePose(f.frame);
    assert.deepEqual(recycled?.progress, [0, 14, 0], 'recycled lease carries the same progress');
    assert.ok(recycled.bindingRevision > retained.bindingRevision, 'recycled lease mints a fresh revision');
    assert.deepEqual(retained.progress, [0, 14, 0], 'retained receipt unchanged across shrink/empty/recycle');

    assert.equal(f.owner.requestOrchardMotion(f.frame, 1, 30, 0), true, 're-entered lease accepts motion');
    stepPublish(f.owner, 1);
    assert.equal(f.frame.data.orchardCollars.progress[1], 15);

    f.owner.rebuildWorldFromEntities([f.frame], { orchardColdRestore: true });
    const cold1 = f.owner.readOrchardFramePose(f.frame);
    assert.deepEqual(cold1?.progress, [0, 15, 0], 'first cold rebuild preserves progress');
    f.owner.rebuildWorldFromEntities([f.frame], { orchardColdRestore: true });
    const cold2 = f.owner.readOrchardFramePose(f.frame);
    assert.deepEqual(cold2?.progress, [0, 15, 0], 'second cold rebuild re-enters with the same progress');
    assert.ok(cold2.bindingRevision > cold1.bindingRevision, 'each cold rebind mints a new revision');
    assert.deepEqual(retained.progress, [0, 14, 0], 'retained receipt still unchanged after cold rebinds');
  } finally { f.close(); }
});
