import test from 'node:test';
import assert from 'node:assert/strict';
import { AICoreBrain } from '../src/ai/core/brain.js';
import { setEntityDoctrine } from '../src/ai/doctrine.js';
import { createBus } from '../src/core/eventBus.js';

function flight(kinds, solids = []) {
  const pilot = { id: 1, team: 0, type: 'ship', alive: true, data: {},
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 12 };
  const wing = kinds.map((kind, i) => ({
    id: 20 - i, team: 1, type: 'ship', alive: true, occupantGeneration: 1, radius: 14,
    pos: { x: 240, z: i * 75 }, vel: { x: 0, z: 0 }, rot: Math.PI,
    data: { runCohort: 'survival', lootTableId: kind, ai: { wingId: 'gate', huntPlayer: true,
      activity: { kind: 'attack_run', startedTick: 0 }, motive: 'arena_contract',
      engagementTrigger: 'authorized_hostile_spawn', zoneId: 'foundry', approachTelegraph: 'engine_flare',
      noFireResponseWindowS: 1 } },
  }));
  const ships = [wing[0], pilot, ...wing.slice(1)];
  const state = { playerId: pilot.id, tick: 60, run: { kind: 'survival', phase: 'active' },
    entities: new Map([...ships, ...solids].map(e => [e.id, e])), entityList: [...ships, ...solids],
    entityIndex: { __spacefaceEntityIndexV1: true, ready: true, version: 1, physicsBodies: solids },
    spatialHash: { queryRadius(_x, _z, _r, out) { out.push(...solids); } },
  };
  const brain = new AICoreBrain({ seed: 11 });
  const bus = createBus();
  function step() {
    state.simTime = ++state.tick / 60;
    brain.step(state, { bus }, ships, state.tick);
  }
  return { state, bus, brain, pilot, wing, step };
}

test('one ordered wing spreads solid reads, keeps all motors and breaks away after a warned burst', () => {
  const { state, brain, pilot, wing, step, bus } = flight(Array(6).fill('wasp_swarmer'));
  const told = new Set(), fired = new Set(), extended = new Set();
  bus.on('ai:telegraph', e => told.add(e.entityId));
  bus.on('ai:doctrinePhase', e => { if (e.phase === 'extend' && fired.has(e.entityId)) extended.add(e.entityId); });
  for (let i = 0; i < 188; i++) {
    step();
    if (i === 0) {
      assert.deepEqual(brain.stackShips, [pilot]);
      assert.deepEqual(brain.units.map(r => r.id), [15, 16, 17, 18, 19, 20]);
      assert.equal(brain.flightSum[4], wing.length);
    } else if (i <= 3) assert.equal(brain.lastStats.hazardQueries, 2);
    for (const e of wing) {
      assert.equal(brain.records.get(e.id).req.tick, state.tick);
      if (e.data.intent?.fire) {
        assert.ok(told.has(e.id));
        fired.add(e.id);
      }
    }
  }
  assert.ok(extended.size > 0, 'a real firing pass ends in recovery');
  const hull = wing[0];
  setEntityDoctrine(hull, { activity: { kind: 'attack_run', reason: 'swarm_fortify:siege', targetId: 41 } });
  step();
  assert.deepEqual(brain.stackShips, [hull, pilot], 'the objective-aware stack takes the named siege order');
  assert.equal(brain.has(hull.id), false);
  assert.ok(!hull.data.ai.coreOwned && !hull.data.intent?.fire);
});

test('a Wasp brakes at the actual level box and uses the cleared lane before its next query', () => {
  const wall = { id: 44, type: 'station', alive: true, pos: { x: 185, z: 0 }, radius: 190,
    data: { levelSolidBox: { hx: 24, hz: 150 } } };
  const { brain, wing: [, hull], step } = flight(['wasp_swarmer', 'wasp_swarmer'], [wall]);
  hull.vel.x = -112;
  step();
  const rec = brain.records.get(hull.id);
  assert.equal(rec.hz[0], 209);
  assert.ok(rec.req.brake);
  const sampled = rec.hzTick;
  wall.collides = false;
  step();
  assert.equal(rec.hzTick, sampled);
  assert.equal(rec.req.brake, false);
  assert.ok(rec.req.forceLocal.forward > 0 || Math.abs(rec.req.forceLocal.right) > 0);
});

test('a guard finishes its thrown-body reaction while a Wasp keeps its lane', () => {
  const rock = { id: 41, type: 'asteroid', alive: true, pos: { x: 30, z: 5 }, radius: 14,
    vel: { x: 195, z: 0 }, data: {} };
  const { brain, wing: [guard, wasp], step } = flight(['choir_zealot', 'wasp_swarmer'], [rock]);
  for (let i = 0; i < 20; i++) {
    step();
    rock.pos.x += rock.vel.x / 60;
  }
  const rec = brain.records.get(guard.id);
  assert.ok(rec.dodgeUntil > rec.req.tick && rec.dodgeZ < 0);
  assert.equal(brain.records.get(wasp.id).dodgeUntil, 0);
  guard.occupantGeneration++;
  step();
  assert.equal(brain.records.get(guard.id).dodgeUntil, 0, 'pool reuse clears the previous pilot’s dodge');
});
