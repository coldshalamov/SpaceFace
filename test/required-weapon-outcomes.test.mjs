import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { audio } from '../src/audio/audioSystem.js';
import { isRequiredWeaponOutcome, snapshotWeaponOutcome } from '../src/runtime/requiredWeaponOutcomes.js';
import { weapons } from '../src/systems/weapons.js';

function harness() {
  const bus = createBus();
  const state = { tick: 20, playerId: 1, combat: { beams: [] } };
  const shooter = { id: 1, occupantGeneration: 3, pos: { x: 10, z: 50 }, rot: 0, data: {} };
  const observed = [];
  for (const kind of ['combat:fire', 'combat:beamStop']) {
    bus.on(kind, (payload) => observed.push({
      kind, payload, snapshot: snapshotWeaponOutcome(payload),
      required: isRequiredWeaponOutcome(kind, payload, state.playerId),
    }));
  }
  const host = Object.assign(Object.create(weapons), {
    bus, state, _muzzle: (e) => ({ ...e.pos, y: 2 }), _emitProjectileVolley() {},
    _beamFiring: new Set(), _beamFiringPrev: new Set(), _beamActiveMeta: new Map(),
  });
  return { host, state, shooter, observed };
}

test('a committed projectile volley owns its muzzle after the pooled receipt and shooter ID are reused', () => {
  const { host, state, shooter, observed } = harness();
  const fire = (e) => host._serviceProjectileWeapon(
    e, { defId: 'wpn_autocannon_s', slotIndex: 0 }, {}, true, 100, 1 / 60, state, 0, null,
  );
  fire(shooter);
  state.tick++;
  fire({ ...shooter, occupantGeneration: 4, pos: { x: 90, z: 2 } });
  const [first, second] = observed;
  assert.equal(first.payload, second.payload);
  assert.equal(first.required, true);
  assert.deepEqual(first.snapshot, {
    ownerId: 1, ownerGeneration: 3, tick: 20, weaponId: 'wpn_autocannon_s',
    hardpointIdx: 0, origin: { x: 10, y: 2, z: 50 }, dir: 0, volleyLayers: 0, muzzleFraction: 1,
  });
  assert.equal(second.snapshot.ownerGeneration, 4);
  assert.deepEqual(second.snapshot.origin, { x: 90, y: 2, z: 2 });
  assert.equal(isRequiredWeaponOutcome(first.kind, first.snapshot, 2), false);
});

test('beam endpoints and exact mount lifetimes survive pooling while updates stay replaceable', () => {
  const { host, state, shooter, observed } = harness();
  const fire = (e) => host._serviceBeam(
    e, { defId: 'wpn_beam_laser_m', slotIndex: 0 }, { range: 100 }, true, 100, 1 / 60, state, 0,
  );
  fire(shooter);
  const original = observed[0].snapshot;
  // A held beam can follow a previous forged beam in the same pooled record.
  Object.assign(observed[0].payload, { muzzleFraction: 0.125, forgedStyle: 'sunlance', beamWidthMult: 1.35 });
  assert.equal(original.origin, original.from);
  state.combat.beams[0].to.x = -100;
  assert.equal(original.to.x, 110);
  host._beamFiringPrev = host._beamFiring;
  host._beamFiring = new Set();
  state.tick++;
  fire(shooter);
  host._beamFiringPrev = host._beamFiring;
  host._beamFiring = new Set();
  state.tick++;
  fire({ ...shooter, occupantGeneration: 4 });
  host._beamFiringPrev = host._beamFiring;
  host._beamFiring = new Set();
  state.tick++;
  host._emitStoppedBeams(state);
  assert.deepEqual(observed.map(({ snapshot, required }) =>
    [snapshot.phase, snapshot.ownerGeneration, snapshot.tick, required]), [
    ['begin', 3, 20, true], ['update', 3, 21, false], ['end', 3, 22, true],
    ['begin', 4, 22, true], ['end', 4, 23, true],
  ]);
  assert.ok(observed.every(({ snapshot }) => snapshot.beamKey === original.beamKey));
  assert.deepEqual(observed.map(({ snapshot }) => snapshot.beamBurst), [1, 1, 1, 2, 2]);
  assert.deepEqual(state.combat.beams.map(({ beamBurst }) => beamBurst), [1, 1, 2]);
  const next = observed[1].snapshot;
  assert.deepEqual([next.muzzleFraction, next.forgedStyle, next.beamWidthMult], [1, null, 1]);
  assert.equal(host._opticBeamSeq, 1, 'presentation lifetime changes do not advance the optic family');
});

test('releasing and refiring the same exact beam mount creates a new burst', () => {
  const { host, state, shooter, observed } = harness();
  const fire = () => host._serviceBeam(
    shooter, { defId: 'wpn_beam_laser_m', slotIndex: 0 }, { range: 100 }, true, 100, 1 / 60, state, 0,
  );
  fire();
  host._beamFiringPrev = host._beamFiring;
  host._beamFiring = new Set();
  state.tick++;
  host._emitStoppedBeams(state);
  host._beamFiringPrev = host._beamFiring;
  host._beamFiring = new Set();
  state.tick++;
  fire();
  assert.deepEqual(observed.map(({ snapshot }) => [snapshot.phase, snapshot.beamBurst]), [
    ['begin', 1], ['end', 1], ['begin', 2],
  ]);
  assert.equal(state.combat.beams[0].beamKey, state.combat.beams[1].beamKey);
  assert.equal(state.combat.beams[0].sourceLife, state.combat.beams[1].sourceLife);
  assert.notEqual(state.combat.beams[0].beamBurst, state.combat.beams[1].beamBurst);
});

test('successful deploy snapshots its spawn origin and failed spawn stays replaceable', () => {
  const { host, state, shooter, observed } = harness();
  let mine;
  host.helpers = { spawnEntity: (spec) => {
    mine = { ...spec, id: 9, occupantGeneration: 11 };
    return mine;
  } };
  const w = { defId: 'wpn_vector_mine_s', slotIndex: 1 };
  host._spawnVectorMine(shooter, w, {}, state);
  const first = observed[0];
  assert.equal(first.required, true);
  assert.equal(first.snapshot.deployId, 9);
  assert.equal(first.snapshot.deployGeneration, 11);
  mine.pos.x = 100;
  assert.equal(first.payload.origin.x, -2);
  host.helpers.spawnEntity = () => null;
  host._spawnVectorMine(shooter, w, {}, state);
  assert.equal(observed[1].required, false);
});

test('beam audio never attaches an old generation to a recycled owner and its stop cannot kill the new loop', () => {
  const original = { id: 1, occupantGeneration: 3, alive: true, pos: { x: 8, z: 5 } };
  const replacement = { ...original, occupantGeneration: 4, pos: { x: 80, z: 5 } };
  const started = [], stopped = [];
  const state = { mode: 'flight', playerId: 1, entities: new Map([[1, original]]), render: {} };
  const host = Object.assign(Object.create(audio), {
    state, rt: { _wantBeam: {}, _wantBeamLife: {}, loops: {}, ctx: { state: 'running' } },
    _startLoopVoice(_recipe, _position, _gain, { entity }) { const voice = {}; started.push({ entity, voice }); return voice; },
    _endLoopVoice(voice) { stopped.push(voice); },
    _markLoopPositionDirty() {},
  });
  const begin = (ownerGeneration) => host._onFire({ ownerId: 1, ownerGeneration,
    presentationCommitted: true, weaponId: 'wpn_beam_laser_m', origin: { x: 8, z: 5 }, phase: 'begin' });
  begin(3);
  assert.equal(started[0].entity, original);
  state.entities.set(1, replacement);
  begin(3);
  assert.equal(started.length, 1);
  assert.deepEqual(stopped, [started[0].voice]);
  assert.equal(host.rt._wantBeam[1], undefined);
  begin(4);
  host._stopBeam(1, 3);
  assert.equal(host.rt.loops.beam_1, started[1].voice);
  state.entities.delete(1);
  host._stopBeam(1, 4);
  assert.equal(host.rt.loops.beam_1, undefined);
});
