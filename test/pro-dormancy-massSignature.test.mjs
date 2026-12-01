import assert from 'node:assert/strict';
import test from 'node:test';

import { getSystemActivityScope } from '../src/core/activityScheduler.js';
import { massSignature } from '../src/systems/massSignature.js';

const TICKS = 3600;
const DT = 1 / 60;
const REMOTE_X = 20000;

function makeRun() {
  const events = [];
  const handlers = new Map();
  const bus = {
    emit(name, payload) {
      events.push({ name, payload: structuredClone(payload) });
      for (const handler of handlers.get(name) || []) handler(payload);
    },
    on(name, handler) {
      if (!handlers.has(name)) handlers.set(name, []);
      handlers.get(name).push(handler);
      return () => {};
    },
  };
  const player = {
    id: 'player', occupantGeneration: 1, alive: true, type: 'ship',
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, mass: 1, radius: 4,
    data: { coldCoast: true },
  };
  const scanner = {
    id: 'remote_scanner', occupantGeneration: 1, alive: true, type: 'ship',
    pos: { x: REMOTE_X, z: 0 }, vel: { x: 0, z: 0 }, mass: 900, radius: 40,
    data: { massScanner: 'scale_barge' },
  };
  const target = {
    id: 'remote_hull', occupantGeneration: 1, alive: true, type: 'ship',
    pos: { x: REMOTE_X + 3000, z: 0 }, vel: { x: 0, z: 0 }, mass: 55, radius: 4,
    data: {},
  };
  const state = {
    tick: 0, simTime: 0, mode: 'flight', runtime: { profileId: 'production' },
    world: { currentSectorId: 'sector_signature_fixture' },
    playerId: player.id, player: { cargo: { usedMass: 0 } },
    entities: new Map([player, scanner, target].map(entity => [entity.id, entity])),
  };
  const sys = Object.create(massSignature);
  sys.init({ state, bus, helpers: {} });
  return { state, sys, player, scanner, target, events };
}

function advance(run, { crossesScanner, dormant }) {
  for (let tick = 1; tick <= TICKS; tick++) {
    run.state.tick = tick;
    run.state.simTime = tick * DT;
    // This is an external motion input, identical for the reference and candidate.
    // The scanner and hull remain beyond the player's 3000 WU throughout dormancy.
    run.target.pos.x = REMOTE_X + (crossesScanner && tick <= 180 ? 300 : 3000);
    if (!dormant) run.sys.update(DT, run.state);
  }

  run.player.pos.x = REMOTE_X - 100;
  run.state.tick = TICKS + 1;
  run.state.simTime = (TICKS + 1) * DT;
  // Candidate reconstruction is confined to this rejection witness. The shipping
  // owner retains its original updates. Reading the current field over the whole
  // elapsed interval cannot recover a hull that crossed the field and left it.
  run.sys.update(dormant ? (TICKS + 1) * DT : DT, run.state);
}

function externalState(run) {
  return {
    tick: run.state.tick,
    simTime: run.state.simTime,
    entities: [...run.state.entities.values()].map(entity => {
      const copy = structuredClone(entity);
      delete copy.data.massSignature;
      delete copy.data.sweepRing;
      delete copy.data.quietCoast;
      if (copy.data.ai) delete copy.data.ai.heatTargetId;
      return copy;
    }),
  };
}

function ownedState(run) {
  return {
    ledger: structuredClone(run.state.massSignature),
    stamps: [...run.state.entities.values()].map(entity => ({
      id: entity.id,
      massSignature: structuredClone(entity.data.massSignature || null),
      sweepRing: structuredClone(entity.data.sweepRing || null),
      heatTargetId: entity.data.ai?.heatTargetId ?? null,
      quietCoast: entity.data.quietCoast === true,
    })),
  };
}

test('massSignature: 3600-tick remote history rejects endpoint-only reconstruction', () => {
  assert.equal(getSystemActivityScope('massSignature'), 'global');
  const awake = makeRun();
  const neverCrossed = makeRun();
  const candidate = makeRun();
  advance(awake, { crossesScanner: true, dormant: false });
  advance(neverCrossed, { crossesScanner: false, dormant: false });
  advance(candidate, { crossesScanner: true, dormant: true });

  assert.deepEqual(externalState(awake), externalState(neverCrossed),
    'two different histories reach exactly the same external inputs at wake');
  assert.deepEqual(externalState(awake), externalState(candidate));
  assert.equal(awake.target.data.massSignature.resolvedBy, awake.scanner.id,
    'the real scanner earned and retained a signature while the player was away');
  assert.ok(awake.events.some(event => event.name === 'sensors:signatureResolved'
    && event.payload.targetId === awake.target.id));
  assert.ok(awake.events.some(event => event.name === 'sensors:signatureLost'
    && event.payload.targetId === awake.target.id));
  assert.equal(neverCrossed.target.data.massSignature, undefined);
  assert.deepEqual(ownedState(candidate), ownedState(neverCrossed),
    'the endpoint query is indistinguishable from a history with no encounter');

  if (process.env.SF_DORMANCY_REQUIRE_EQUIVALENCE === '1') {
    assert.deepEqual(ownedState(candidate), ownedState(awake),
      'massSignature rejected: the wake-time field loses an earned historical signature');
  } else {
    assert.notDeepEqual(ownedState(candidate), ownedState(awake),
      'the failed reconstruction must not silently become an accepted conversion');
  }
});
