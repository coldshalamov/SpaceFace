// What the page is told about light enemies: the field mark reaches the hull, the pointer means the
// body under it, and the record the camera reads stands where the hull is drawn.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { battle } from '../../src/systems/battle.js';
import * as L from '../../src/core/battle/battleLayout.js';
import { createLightBodies } from '../../src/systems/lightBodies.js';
import { projectBridgeEvent } from '../../src/sim/runtime/simEventBridge.js';
import { showFieldContacts } from '../../src/render/vfx/kit/powerVisualShared.js';
import { createLightSwarm } from '../../src/render/lightSwarm.js';
import { createLightRowView } from '../../src/render/lightCrowd.js';
import * as crowd from '../../src/render/lightCrowd.js';
import { lightBody, lightTick } from '../helpers/lightRows.mjs';

// A 20-wide render row with the generation the swarm publishes in column 1.
const row = ({ slot = 0, gen = 0, x = 0, z = 0, radius = 10 } = {}) =>
  [slot, gen, x, z, 1, 0, 1, 1, 1, 0, 0, 0, 0, 0, 0, radius, 0, 0, 0, 0];

test('a Brood row in a deployed well gets the mark, and a reused slot refuses the old contact', () => {
  const slot = 3, gen = 7, tick = 63; // (slot + tick) % 6 === 0
  const tickB = lightTick([row({ slot, gen, x: 60, radius: 8 })], 2, { lightOriginX: 1000, lightOriginZ: 500 });
  const pair = { slotA: tickB, slotB: tickB, alpha: 1, spanS: 1 / 60 };
  const view = createLightRowView(() => pair);
  const state = { tick, simTime: tick / 60, playerId: 1, entities: new Map(),
    settings: {}, render: { rowBody: view.body } };
  // The page side of a deployed well: the field showFieldContacts looks up, and a spark sink.
  const sparks = [];
  const fx = { time: 1, reduced: { motion: false, flash: false },
    wells: new Map([['well', { releaseAt: null, heading: 0, sampleStep: 0, recipe: { shape: { reaches: [1, 2, 3, 4] } } }]]),
    echoes: new Map(), host: { wuPerPx: () => 1.5 },
    _toLocal: (x, z) => ({ x: x - 1000, z: z - 500 }),
    _spark: (...args) => sparks.push(args) };
  const deliver = (data) => {
    const receipt = projectBridgeEvent('fields:contacts', data);
    assert.equal(receipt.dropped, false, 'the packet crosses the bridge');
    showFieldContacts(fx, state, receipt.flat);
    return receipt.flat;
  };

  // The packet _fieldReport really emits, from a fake table holding one pushed row.
  const f = new Float32Array(512);
  f[L.F_TOLDN] = 1;
  f[L.F_TOLD] = 0; f[L.F_TOLD + 1] = slot; f[L.F_TOLD + 2] = -120; f[L.F_TOLD + 3] = 0;
  const mark = { KIND: new Uint32Array([0, 0, 0, 2]), GEN: new Uint32Array([0, 0, 0, gen]) };
  const table = { world: { f, mark, body: { TUMBLE: new Float32Array(4) } },
    dead: () => false, x: () => 1060, z: () => 500 };
  const sent = [];
  const self = { _kinds: { broodFirst: 2 }, _reported: [{ id: 'well', kind: 'well' }], bus: { emit: (name, p) => sent.push([name, p]) } };
  battle._fieldReport.call(self, table, { tick }, 1 / 60);
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], 'fields:contacts');
  const [contact] = sent[0][1].contacts;
  assert.equal(contact.targetId, `light:${slot}:${gen}`);
  assert.equal(contact.generation, gen);
  assert.equal(contact.fieldId, 'well');
  assert.equal(contact.kind, 'well');
  assert.equal(contact.surface, undefined, 'no nested surface for the bridge to cut');
  assert.ok(contact.dx < 0 && contact.dz === 0, 'pulled towards the throat');

  const before = sparks.length;
  deliver(sent[0][1]);
  assert.equal(sparks.length - before, 2, 'the mark reaches the light hull');
  for (const [x, , z, vx] of sparks.slice(before)) {
    assert.ok(Math.abs(Math.hypot(x - 60, z) - 8) < 1e-3, 'on the drawn hull edge');
    assert.ok(vx < 0, 'tension leaves the leading face');
  }

  // The slot is reused by a new life: the old receipt must not mark it.
  tickB.light[1] = gen + 1;
  const stale = sparks.length;
  deliver({ tick: tick + 6, contacts: [
    { fieldId: 'well', kind: 'well', targetId: `light:${slot}:${gen}`, generation: gen, dx: -2, dz: 0 }] });
  assert.equal(sparks.length, stale, 'a reused slot refuses the old contact');
});

test('the pointer means the body under it, not the small body whose centre is nearer', () => {
  const GEN = [4, 9], FLAGS = [0, 0];
  const fake = {
    world: {
      mark: { KIND: [0, 0], CLASS: [L.PIECE, L.ENEMY], GEN, TEAM: [0, 1], FLAGS },
      body: { RAD: [5, 10], VX: [0, 0], VZ: [0, 0], HX: [1, 1], HZ: [0, 0],
        HULL: [1, 1], HULLMAX: [1, 1], SHIELD: [0, 0] },
      k: new Float32Array(L.K_W * 4),
    },
    disc: () => [0, 1], rows: () => 2,
    x: (i) => [6, -9][i], z: () => 0,
    dead: (i) => (FLAGS[i] & L.FLAG_DEAD) !== 0,
    live: (i, g) => g === GEN[i],
  };
  const state = { tick: 1, entities: new Map(), playerId: 999 };
  const bodies = createLightBodies({ _table: fake, state,
    kinds: () => ({ meta: [{ role: 'swarm', factionId: null }] }), packs: { tagAt: () => null }, helpers: {} });
  const at = { x: 0, z: 0 };
  assert.equal(bodies.under(at, null)?.id, 'light:1:9', 'the radius 10 body covers the pointer');
  state.tick = 2;
  assert.equal(bodies.under(at, { pos: { x: 100, z: 0 }, radius: 5 })?.id, 'light:1:9',
    'with a picked body that does not cover it, the small piece near its centre still loses');
  state.tick = 3;
  assert.equal(bodies.under(at, { pos: { x: 0, z: 0 }, radius: 3, id: 77 })?.id, 77,
    'a picked body covering the pointer still wins');
  FLAGS[1] |= L.FLAG_DEAD;
  state.tick = 4;
  assert.equal(bodies.under(at, null)?.id, 'light:0:4', 'no covering body: the slack pick is unchanged');
});

test('one drawn-position rule: a jump over the snap distance is drawn at the new tick in hull and record', (t) => {
  const swarm = createLightSwarm(new THREE.Scene());
  t.after(() => swarm.dispose());
  const drawn = (pair) => {
    swarm.update(pair, { x: 0, z: 0 }, false, true);
    const rec = createLightRowView(() => pair).body('light:0:0');
    return { hull: swarm.batches.bodies[1].matrices[12], record: rec.pos.x, vx: rec.vel.x };
  };
  const jumpA = lightTick([lightBody({ slot: 0, x: 0 })], 1);
  const jumpB = lightTick([lightBody({ slot: 0, x: 50 })], 1 + 1 / 60);
  const jump = drawn({ slotA: jumpA, slotB: jumpB, alpha: 0.5, spanS: 1 / 60 });
  assert.equal(jump.hull, 50, 'the hull is drawn at the new tick');
  assert.equal(jump.record, 50, 'the record stands at the new tick, not halfway at 25');
  assert.equal(jump.vx, 0, 'a snap cannot turn into a 3,000 wu/s closing speed');
  assert.equal(swarm.stats.snapped, 1);

  const orgA = lightTick([lightBody({ slot: 0, x: 0 })], 3, { lightOriginX: 1000 });
  const orgB = lightTick([lightBody({ slot: 0, x: 0 })], 3 + 1 / 60, { lightOriginX: 1050 });
  const org = drawn({ slotA: orgA, slotB: orgB, alpha: 0.5, spanS: 1 / 60 });
  assert.equal(org.hull, 1050, 'an origin jump snaps the hull too');
  assert.equal(org.record, 1050, 'and the record with it');

  const stepB = lightTick([lightBody({ slot: 0, x: 10 })], 5 + 1 / 60);
  const stepA = lightTick([lightBody({ slot: 0, x: 0 })], 5);
  const step = drawn({ slotA: stepA, slotB: stepB, alpha: 0.5, spanS: 1 / 60 });
  assert.equal(step.hull, 5, 'ordinary motion still blends on the hull');
  assert.equal(step.record, 5, 'and in the record');
  assert.equal(step.vx, 600, 'ordinary motion keeps its measured speed');

  assert.equal(typeof crowd.drawnRowXZ, 'function', 'both readers share one drawn-position function');
  const out = { x: 0, z: 0 };
  assert.equal(crowd.drawnRowXZ(out, 0, 0, 50, 0, 0.5), false, 'a 50 jump does not blend');
  assert.deepEqual({ x: out.x, z: out.z }, { x: 50, z: 0 });
  assert.equal(crowd.drawnRowXZ(out, 0, 0, 10, 0, 0.5), true, 'a 10 step blends');
  assert.deepEqual({ x: out.x, z: out.z }, { x: 5, z: 0 });
});

test('a reused light target record forgets velocity without two positions from the same visit', () => {
  const a = lightTick([lightBody({ x: 5, z: 3 })]);
  const b = lightTick([lightBody({ x: 9, z: 1 })], 1 + 1 / 60);
  const pair = { slotA: a, slotB: b, alpha: 0.5, spanS: 1 / 60 };
  const view = createLightRowView(() => pair);
  const read = () => view.body('light:0:0');
  const target = read();
  assert.deepEqual(target.vel, { x: 240, z: -120 });
  for (const prior of [b, lightTick([]), { ...a, epoch: 2 }, { ...a, lifecycleGeneration: 2 }]) {
    pair.slotA = prior;
    assert.equal(read(), target);
    assert.deepEqual(target.pos, { x: 9, z: 1 });
    assert.deepEqual(target.vel, { x: 0, z: 0 });
    pair.slotA = a;
    assert.deepEqual(read().vel, { x: 240, z: -120 });
  }
  pair.spanS = 0;
  assert.deepEqual(read().vel, { x: 0, z: 0 });
});

test('multi-tick motion blends with wake; teleport snaps', (t) => {
  const s = createLightSwarm(new THREE.Scene()); t.after(() => s.dispose());
  const a = lightTick([lightBody({ x: 0, thrust: 1 })], 1), b = lightTick([lightBody({ x: 45, thrust: 1 })], 1 + 3/60);
  const p = { slotA: a, slotB: b, alpha: 0.25, spanS: 3/60 };
  s.update(p, { x: 0, z: 0 }, false, true);
  const r = createLightRowView(() => p).body('light:0:0');
  assert.deepEqual([s.stats.snapped, s.batches.bodies[1].matrices[12], s.stats.trails, r.pos.x, r.vel.x], [0, 11.25, 1, 11.25, 900]);
  s.update({ slotA: a, slotB: lightTick([lightBody({ x: 200, thrust: 1 })], 1 + 3/60), alpha: 0.25, spanS: 3/60 }, { x: 0, z: 0 }, false, true);
  assert.equal(s.stats.snapped, 1);
});
