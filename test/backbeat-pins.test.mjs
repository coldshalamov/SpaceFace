import assert from 'node:assert/strict';
import test from 'node:test';
import { PowerFx } from '../src/render/vfx/kit/powerFx.js';
import { SPARK_SHAPE } from '../src/render/vfx/kit/sparkField.js';
import { createDoctrineTellMethods } from '../src/render/vfx/doctrineTellVfx.js';

// fh2-backbeat-pins: a Wasp pack wind-up (ai:telegraph carrying waspWing +
// sourceGeneration, as announcePackWindup sends for rec.pass hulls) draws twin outer
// engine streaks at the real hull's aft: they spread during the flare, pull parallel
// as it crests / the run commits (ai:doctrinePhase 'strike'), and collapse on a lost
// run ('extend'/'ingress'), death, or slot reuse. Reduced motion gets a still fork.
// Generic enemy tells keep their existing hull pictures.

function makeFx(reduced = { motion: false, flash: false }) {
  const sparks = [];
  const fx = Object.assign(Object.create(PowerFx.prototype), {
    time: 10, host: {}, local: { x: 0, z: 0 }, reduced, tells: new Map(),
    _spark(...args) { sparks.push(args); }, _lane() {},
  });
  return { fx, sparks };
}

function makeState(hull) {
  const player = { id: 1, alive: true, pos: { x: 260, z: 0 } };
  return {
    tick: 600, simTime: 10, playerId: 1,
    entities: new Map([[1, player], [hull.id, hull]]),
  };
}

function waspHull() {
  return {
    id: 7, rot: 0, radius: 12, alive: true, occupantGeneration: 3,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    data: { lootTableId: 'wasp_swarmer', runCohort: 'survival' },
  };
}

import { announcePackWindup } from '../src/ai/core/effects.js';
import { PACK_ARCHETYPES } from '../src/data/aiBehaviours.js';

function waspTelegraph() {
  let event;
  announcePackWindup({ emit: (_, p) => { event = p; } }, {
    entity: { data: { ai: {} } }, arch: PACK_ARCHETYPES.wasp_swarmer,
    pass: {}, wing: 42, generation: 3, id: 7,
  }, 600, { id: 1 });
  return event;
}

const twinStreaks = sparks => sparks.filter(a => a[18] === SPARK_SHAPE.STREAK);
const separation = sparks => {
  const t = twinStreaks(sparks);
  assert.equal(t.length, 2, 'exactly the twin streaks');
  return Math.abs(t[0][2] - t[1][2]);
};

test('live producer: a wasp pack telegraph sustains spreading then parallel twin streaks at the aft', () => {
  const { fx, sparks } = makeFx();
  const hull = waspHull();
  const state = makeState(hull);
  fx.telegraph(waspTelegraph(), state);
  const tell = [...fx.tells.values()][0];
  assert.ok(tell?.wasp && tell.generation === 3, 'pack identity retained');

  const at = (t) => { sparks.length = 0; fx.time = t; fx._sustainTells(state); return sparks.slice(); };
  const early = at(10.06);
  const wide = at(10.15);
  const crest = at(10.24);
  assert.ok(separation(wide) > separation(early), 'flare spreads the streaks apart');
  assert.ok(separation(crest) < separation(wide), 'crest pulls them parallel again');
  for (const row of twinStreaks(wide)) {
    assert.ok(Math.abs(row[0] + 10.44) < 0.01, 'streaks originate at the hull aft (rot 0, r 12)');
    assert.ok(row[3] < 0 && row[5] === 0, 'streaks run straight back along the hull axis');
  }
  assert.ok(sparks.some(a => a[18] === SPARK_SHAPE.GLOW), 'generic exhaust tell still drawn');
});

test('live producer: reduced motion holds a still fork (same separation at every flare point)', () => {
  const { fx, sparks } = makeFx({ motion: true, flash: true });
  const state = makeState(waspHull());
  fx.telegraph(waspTelegraph(), state);
  const seps = [10.06, 10.15, 10.24].map(t => {
    sparks.length = 0; fx.time = t; fx._sustainTells(state); return separation(sparks);
  });
  assert.ok(seps[0] === seps[1] && seps[1] === seps[2], `still fork, got ${seps}`);
  assert.ok(Math.abs(seps[0] - 2 * 0.98 * 12) < 0.01, 'the still fork is the wide fork');
});

test('phase routing: doctrinePhase strike commits parallel via the doctrine handler; extend cuts', () => {
  const { fx, sparks } = makeFx();
  const state = makeState(waspHull());
  const methods = createDoctrineTellMethods({
    DOCTRINE_TELL_KIND: {}, DOCTRINE_TELL_MIN_LIFE: 0.5, DOCTRINE_TELL_POOL: 8,
    DOCTRINE_TELL_PULSE: 0.2, SPR_FLASH: 1, SPR_FRESNEL: 2, SPR_PUFF: 3, SPR_RING: 4,
    random: () => 0.5,
  });
  const host = { state, _powerFx: fx, _doctrineTells: [], _doctrineTellActive: 0 };
  fx.telegraph(waspTelegraph(), state);

  fx.time = 10.1;
  methods._onDoctrineTellPhase.call(host, {
    entityId: 7, waspWing: 42, sourceGeneration: 3, targetId: 1,
    doctrineId: 'interceptor_flyby', phase: 'strike', tick: 606,
  });
  const tell = [...fx.tells.values()][0];
  assert.equal(tell.committed, true, 'strike commits the run');

  sparks.length = 0; fx.time = 10.5; // past the 0.25 s flare, inside the strike hold
  fx._sustainTells(state);
  assert.equal(fx.tells.size, 1, 'parallel streaks hold through the pass');
  assert.ok(Math.abs(separation(sparks) - 2 * 0.42 * 12) < 0.01, 'parallel at base separation');

  methods._onDoctrineTellPhase.call(host, {
    entityId: 7, waspWing: 42, sourceGeneration: 3, targetId: 1,
    doctrineId: 'interceptor_flyby', phase: 'extend', tick: 640,
  });
  assert.equal(fx.tells.size, 0, 'loss of control collapses the exhaust');
  sparks.length = 0; fx.time = 10.55; fx._sustainTells(state);
  assert.equal(sparks.length, 0, 'no streaks after the cut');
});

test('phase routing: a wrong-generation phase never cuts or commits a reused slot', () => {
  const { fx } = makeFx();
  const state = makeState(waspHull());
  fx.telegraph(waspTelegraph(), state);
  fx.endDoctrineTell({ entityId: 7, waspWing: 42, sourceGeneration: 99, phase: 'extend', tick: 610 });
  assert.equal(fx.tells.size, 1, 'stale generation ignored');
  fx.endDoctrineTell({ entityId: 7, waspWing: 42, sourceGeneration: 99, phase: 'strike', tick: 611 });
  assert.equal([...fx.tells.values()][0].committed, false, 'stale strike ignored');
});

test('death and slot reuse cut the streaks; a stale telegraph never lights the new occupant', () => {
  const { fx, sparks } = makeFx();
  const hull = waspHull();
  const state = makeState(hull);
  fx.telegraph(waspTelegraph(), state);
  hull.alive = false;
  sparks.length = 0; fx.time = 10.05; fx._sustainTells(state);
  assert.equal(fx.tells.size, 0, 'death cuts the tell');
  assert.equal(sparks.length, 0);

  const hull2 = waspHull();
  const state2 = makeState(hull2);
  fx.telegraph(waspTelegraph(), state2);
  hull2.occupantGeneration = 4; // slot reused by a new life
  sparks.length = 0; fx.time = 10.05; fx._sustainTells(state2);
  assert.equal(fx.tells.size, 0, 'slot reuse cuts the tell');
  assert.equal(sparks.length, 0);

  fx.telegraph({ ...waspTelegraph(), sourceGeneration: 99 }, state2);
  assert.equal(fx.tells.size, 0, 'stale-generation telegraph is refused');
});

test('generic enemy tells are preserved: a non-wasp engine flare keeps its plain hull tell, no twin streaks', () => {
  const { fx, sparks } = makeFx();
  const corsair = {
    id: 8, rot: 0, radius: 12, alive: true, occupantGeneration: 1,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    data: { lootTableId: 'corsair_raider', runCohort: 'survival' },
  };
  const state = makeState(corsair);
  fx.telegraph({
    entityId: 8, targetId: 1, doctrineId: 'interceptor_flyby', phase: 'engine_flare',
    kind: 'engine_flare', durationTicks: 60, tick: 600,
  }, state);
  assert.ok(fx.tells.has(8), 'generic tell keyed by entity as before');
  assert.equal(fx.tells.get(8).wasp, false);
  sparks.length = 0; fx.time = 10.1; fx._sustainTells(state);
  assert.ok(sparks.length >= 1, 'generic hull tell still drawn');
  assert.equal(twinStreaks(sparks).length, 0, 'no backbeat streaks without waspWing');
});

test('doctrine handler still forwards detonator breakaway ends and ignores other phases', () => {
  const methods = createDoctrineTellMethods({
    DOCTRINE_TELL_KIND: {}, DOCTRINE_TELL_MIN_LIFE: 0.5, DOCTRINE_TELL_POOL: 8,
    DOCTRINE_TELL_PULSE: 0.2, SPR_FLASH: 1, SPR_FRESNEL: 2, SPR_PUFF: 3, SPR_RING: 4,
    random: () => 0.5,
  });
  const forwarded = [];
  const host = {
    state: { playerId: 1, tick: 100 },
    _powerFx: { endDoctrineTell(p) { forwarded.push(p); } },
    _doctrineTells: [], _doctrineTellActive: 0,
  };
  methods._onDoctrineTellPhase.call(host, { entityId: 9, phase: 'strike', tick: 90 });
  assert.equal(forwarded.length, 0, 'unrelated phases untouched');
  methods._onDoctrineTellPhase.call(host, {
    entityId: 9, targetId: 1, doctrineId: 'detonator_run', phase: 'breakaway', tick: 95,
    sourceGeneration: 2, targetGeneration: 1, sourceX: 0, sourceZ: 0, targetX: 10, targetZ: 10,
  });
  assert.equal(forwarded.length, 1, 'detonator danger end still forwarded');
});
