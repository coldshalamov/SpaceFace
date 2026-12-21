// X46 — freight collisions stay local in a crowded sector.
//
// Screened sites: freightLane._contactSweep (per container, per tick) and
// volatileExposure.payloadScanList (_exposurePass / _onSlamChain / readout),
// with fragileCargo traced as the hold-side producer (no entity walks).
//
// Part A drives the REAL freight consumer (survivalArena -> freightLane)
// through the freight-lane harness tick order (build grid -> staged motion ->
// refit -> consumer) in a sector crowded with 400 far hulls, and compares
// the published gather against an exhaustive entityList reference computed
// in this test (same admission + disc rule _contactSweep documents):
// moving hulls (small refit displacement, and a >cellSize exceptional
// mover), a big-radius hull, a stationary binned hull, a just-dropped hull
// spawned after the grid build (core publishIndexed records the step-grid
// supplement; mirrored here), a carried payload, and the Q04 noncollider
// contract. A proxy-position crowd counter proves the published sweep does
// not walk the crowd while the cold fallback does (5 members x crowd).
//
// Part B drives the real volatile producers (cargo jettison -> core spawn ->
// payloads lane; cargo:volatileSlam bus fact; cadenced _exposurePass):
//  - an unready index (repair window: ready=false, emptied lane) must fall
//    back to the exhaustive list, per the entityIndexRead contract;
//  - a vent spawned BY a slam chain / exposure pass joins the live lane
//    mid-loop; snapshot bounds keep it out of the event that birthed it;
//  - a just-dropped pod (jettisoned after the last step, before the slam
//    fact) is in the lane and chain-heated exactly per the exhaustive rule.
//
// Part C: fragile hold loss is hold-local — a crowded entityList changes
// nothing about the receipt.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { createSimulation } from '../src/core/sim.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { FOUNDRY_ARENA_ID } from '../src/systems/swarmArena.js';
import {
  buildStepSpatialQuery, hasStepSpatialQuery, recordStepSpatialSpawn, syncStepSpatialQuery,
} from '../src/core/spatialQuery.js';
import { entityIndexLane } from '../src/core/entityIndexRead.js';
import {
  FREIGHT_DEBUT_WAVE, FREIGHT_STRING_COUNT, FREIGHT_CONTAINER_RADIUS,
} from '../src/systems/freightLane.js';
import { physics } from '../src/core/physics.js';
import { cargo, addCargo } from '../src/systems/cargo.js';
import { lootShards, JETTISONED_CARGO_PAYLOAD_TYPE, EXPLOSIVE_BLAST_RADIUS } from '../src/systems/lootShards.js';
import { combat } from '../src/systems/combat.js';
import {
  EXPOSURE_TICKS, HEAT_RADIUS_WU, HEAT_RATE_PER_S, SLAM_CHAIN_LOAD,
  VENT_INHERIT_LOAD, VENT_LOAD, VOLATILE_EXPOSURE_SCHEMA,
  volatileExposure, volatileExposureReadout,
} from '../src/systems/volatileExposure.js';
import { ensureCombatant } from '../src/combat/runtime.js';
import {
  FRAGILE_CARGO_HARD_DELTA_V, applyFragileCargoImpact, fragileImpactLossFraction,
} from '../src/systems/fragileCargo.js';

const DT = 1 / 60;
const EXPLOSIVE_ID = 'cmdty_fuel_cells';
const INERT_ID = 'cmdty_ore_iron';
const FRAGILE_ID = 'cmdty_crystal_silica';

// ── Part A boot: cloned from test/freight-lane.test.mjs (proven harness) ─────

function makeFields() {
  const live = new Map();
  return {
    registerEnvironmental(spec) { live.set(spec.id, spec); return spec; },
    registerExternal(spec) { return this.registerEnvironmental(spec); },
    unregisterExternal(id) { return live.delete(id); },
    updateExternal(id, patch) { const row = live.get(id); if (row) Object.assign(row, patch); return row || null; },
    hasExternal(id) { return live.has(id); },
  };
}

function bootFreight({ published = true } = {}) {
  const state = createGameState(7);
  const rawBus = createBus();
  const bus = {
    on: rawBus.on.bind(rawBus), off: rawBus.off.bind(rawBus),
    once: rawBus.once.bind(rawBus), emit: rawBus.emit.bind(rawBus),
  };
  let nextId = 1;
  const helpers = {
    spawnEntity(spec) {
      const entity = {
        ...spec, id: spec.id ?? nextId++, alive: true,
        pos: spec.pos ? { x: spec.pos.x, z: spec.pos.z } : { x: 0, z: 0 },
        vel: spec.vel ? { x: spec.vel.x, z: spec.vel.z } : { x: 0, z: 0 },
      };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  const fields = makeFields();
  const ctx = { state, bus, helpers, registry: { get: (name) => name === 'fields' ? fields : null } };
  survivalArena.init(ctx);
  const run = createRunState({ kind: 'survival', ruleset: 'scored', seed: 7 });
  run.arenaId = FOUNDRY_ARENA_ID;
  run.wave = FREIGHT_DEBUT_WAVE;
  run.phase = 'wave_intro';
  state.run = run;
  state.simTime = 0;
  state.tick = 0;
  bus.emit('run:wavePlanned', { wave: FREIGHT_DEBUT_WAVE, plan: planWave({ seed: 7, arenaId: FOUNDRY_ARENA_ID, wave: FREIGHT_DEBUT_WAVE }) });
  const kernel = getCombatKernel(ctx);
  const events = { contacts: [], kills: [] };
  bus.on('freight:contact', (p) => events.contacts.push({ ...p }));
  bus.on('entity:killed', (p) => events.kills.push({ ...p }));
  const impulses = new Map();
  function tick() {
    state.tick += 1;
    state.simTime = state.tick / 60;
    kernel.prePhysics(DT);
    if (published) {
      buildStepSpatialQuery(state);
      assert.equal(hasStepSpatialQuery(state), true, 'step grid published');
    }
    if (published) syncStepSpatialQuery(state, DT);
    survivalArena.update(DT, state);
    for (const e of state.entityList) {
      const cmd = consumePhysicsCommand(e);
      if (cmd && cmd.impulses && cmd.impulses.length) {
        const mass = Math.max(1, e.mass || (e.physicsBody && e.physicsBody.mass) || 1);
        for (const imp of cmd.impulses) {
          (impulses.get(e.id) || impulses.set(e.id, []).get(e.id)).push({ x: imp.x, z: imp.z });
          if (e.vel) { e.vel.x += imp.x / mass; e.vel.z += imp.z / mass; }
        }
      }
    }
  }
  function tickUntil(simTime, maxTicks = 20000) {
    let n = 0;
    while (state.simTime < simTime && n++ < maxTicks) tick();
    assert.ok(n < maxTicks, `tickUntil(${simTime}) exceeded`);
  }
  function spawn(spec) { return helpers.spawnEntity({ type: 'ship', team: 2, ...spec }); }
  function freightMembers() {
    return state.entityList.filter((e) => e && e.alive !== false && e.data && e.data.freightString != null);
  }
  return {
    state, bus, kernel, events, helpers, impulses, tick, tickUntil, spawn, freightMembers,
    destroy() { survivalArena.destroy(); kernel.dispose(); },
  };
}

// ── Part A: crowded equivalence + walk counting ──────────────────────────────

const CROWD_COUNT = 400;

function countingPos(x, z, box) {
  return new Proxy({ x, z }, {
    get(t, k) { if (k === 'x') box.n += 1; return t[k]; },
    set(t, k, v) { t[k] = v; return true; },
  });
}

// Far crowd: off-lane rows, small radii, never exceptional, never in a
// member's padded gather box (lead at origin, pad ~<120 after staging).
function spawnCrowd(h, box) {
  const crowd = [];
  for (let i = 0; i < CROWD_COUNT; i++) {
    const x = -800 + (i % 41) * 40;
    const z = -500 - Math.floor(i / 41) * 40;
    const e = h.spawn({
      mass: 24, radius: 8, hull: 40, hullMax: 40, collides: true, pos: { x, z },
    });
    // The harness spawn copies pos into a plain literal; seat the counting
    // proxy on the live body so sweep reads are observable.
    e.pos = countingPos(x, z, box);
    crowd.push(e);
  }
  return crowd;
}

// Exhaustive reference: full entityList scan with the published admission
// (colliders only — the Q04 contract) and _contactSweep's disc rule.
function exhaustiveExpected(state, lead) {
  const reach = FREIGHT_CONTAINER_RADIUS + 2;
  const out = [];
  for (const e of state.entityList) {
    if (!e || e === lead || e.alive === false || !e.pos) continue;
    if (!e.collides) continue;
    if (e.data && e.data.freightString != null && e.data.freightString === lead.data.freightString) continue;
    const erBase = Number.isFinite(e.radius) ? e.radius
      : (Number.isFinite(e.physicsBody && e.physicsBody.radius) ? e.physicsBody.radius : 4);
    const rr = reach + Math.max(2, erBase);
    const dx = e.pos.x - lead.pos.x;
    const dz = e.pos.z - lead.pos.z;
    if (dx * dx + dz * dz <= rr * rr) out.push(e.id);
  }
  return out.sort((a, b) => a - b);
}

function freightActors(h) {
  const park = { x: -700, z: -700 };
  const heavy = { mass: 200, hull: 100, hullMax: 100, collides: true, pos: { ...park } };
  const a = {
    centre: h.spawn({ ...heavy, radius: 14 }),
    edge: h.spawn({ mass: 24, radius: 8, hull: 40, hullMax: 40, collides: true, pos: { ...park } }),
    outside: h.spawn({ mass: 24, radius: 8, hull: 40, hullMax: 40, collides: true, pos: { ...park } }),
    large: h.spawn({ ...heavy, radius: 200 }),
    noRadius: h.spawn({ mass: 200, hull: 100, hullMax: 100, collides: true, pos: { ...park } }),
    ghost: h.spawn({ mass: 60, radius: 10, hull: 200, hullMax: 200, collides: false, pos: { ...park } }),
    carried: h.spawn({
      type: 'payload', mass: 10, radius: 6, hull: 50, hullMax: 50, collides: true,
      pos: { ...park }, data: { carriedBy: 999 },
    }),
    // Movers bin near the lane, then move in during the staged tick (the
    // harness order build -> stage -> refit mirrors core prelude -> physics
    // motion + refit -> systems). moverFast travels >1 grid cell (160).
    moverNear: h.spawn({ ...heavy, radius: 12, pos: { x: 60, z: 0 } }),
    moverCross: h.spawn({ ...heavy, radius: 12, pos: { x: 86, z: 3 } }),
    moverFast: h.spawn({ ...heavy, radius: 12, pos: { x: 300, z: 0 } }),
  };
  return a;
}

function stagePositions(h, lead, members, a, extra) {
  lead.pos.x = 0; lead.pos.z = 0; lead.vel.x = 0; lead.vel.z = 0;
  for (const m of members.slice(1)) { m.pos.x = -10000; m.pos.z = 1000; m.vel.x = 0; m.vel.z = 0; }
  a.centre.pos.x = 10; a.centre.pos.z = 0;
  a.edge.pos.x = 28; a.edge.pos.z = 0;
  a.outside.pos.x = -29; a.outside.pos.z = 0;
  a.large.pos.x = 210; a.large.pos.z = 0;
  a.noRadius.pos.x = -24; a.noRadius.pos.z = 0;
  a.ghost.pos.x = 12; a.ghost.pos.z = 4;
  a.carried.pos.x = -12; a.carried.pos.z = -2;
  a.moverNear.pos.x = 16; a.moverNear.pos.z = 0;
  a.moverCross.pos.x = 14; a.moverCross.pos.z = 3;
  a.moverFast.pos.x = 12; a.moverFast.pos.z = 0;
  if (extra) extra();
}

function departedLead(h) {
  h.tickUntil(21);
  const members = h.freightMembers().sort((x, y) => x.data.freightIndex - y.data.freightIndex);
  assert.equal(members.length, FREIGHT_STRING_COUNT, 'the real string is on the rail');
  return members;
}

test('X46 A: published sweep in a crowded sector equals the exhaustive reference', () => {
  const h = bootFreight({ published: true });
  const box = { n: 0 };
  try {
    const a = freightActors(h);
    const members = departedLead(h);
    const lead = members[0];
    // Stationary hull binned at its final spot (zero displacement at refit).
    const sleeper = h.spawn({
      mass: 200, radius: 12, hull: 100, hullMax: 100, collides: true,
      vel: { x: 0, z: 0 }, pos: { x: -8, z: 4 },
    });
    const sameString = h.spawn({
      mass: 60, radius: 10, hull: 200, hullMax: 200, collides: true,
      pos: { x: -700, z: -700 }, data: { freightString: lead.data.freightString },
    });
    spawnCrowd(h, box);
    const labelled = new Map([
      [a.centre.id, 'centre'], [a.edge.id, 'edge'], [a.outside.id, 'outside'],
      [a.large.id, 'large'], [a.noRadius.id, 'noRadius'], [a.ghost.id, 'ghost'],
      [a.carried.id, 'carried'], [a.moverNear.id, 'moverNear'],
      [a.moverCross.id, 'moverCross'], [a.moverFast.id, 'moverFast'],
      [sleeper.id, 'sleeper'], [sameString.id, 'sameString'],
    ]);
    let justDropped = null;
    let expected = null;
    const contactsBefore = h.events.contacts.length;
    const killsBefore = h.events.kills.length;
    // Staged tick in the live-route order: prelude build, motion, refit.
    h.state.tick += 1;
    h.state.simTime = h.state.tick / 60;
    h.kernel.prePhysics(DT);
    buildStepSpatialQuery(h.state);
    assert.equal(hasStepSpatialQuery(h.state), true, 'step grid published over the crowded roster');
    stagePositions(h, lead, members, a, () => {
      sameString.pos.x = 5; sameString.pos.z = 0;
      justDropped = h.spawn({
        mass: 200, radius: 12, hull: 100, hullMax: 100, collides: true, pos: { x: 6, z: 0 },
      });
      // Core publishIndexed records the step-grid supplement for every spawn;
      // the harness spawnEntity does not, so mirror that one core call.
      recordStepSpatialSpawn(h.state, justDropped);
      labelled.set(justDropped.id, 'justDropped');
      expected = exhaustiveExpected(h.state, lead);
    });
    syncStepSpatialQuery(h.state, DT);
    box.n = 0;
    survivalArena._freight.update(DT, h.state);
    const crowdReads = box.n;
    const queued = (e) => {
      const c = consumePhysicsCommand(e);
      return c && c.impulses ? c.impulses.length : 0;
    };
    const q = {
      centre: queued(a.centre), carried: queued(a.carried),
      justDropped: queued(justDropped), outside: queued(a.outside), ghost: queued(a.ghost),
    };
    lead.alive = false;
    h.tick();
    h.tick();
    h.tick();
    const staged = h.events.contacts.slice(contactsBefore).filter((c) => labelled.has(c.targetId));
    const actualSorted = staged.map((c) => c.targetId).sort((x, y) => x - y);
    assert.deepEqual(actualSorted, expected,
      'published contacts == exhaustive reference (moving, big-radius, stationary, just-dropped, carried)');
    assert.ok(crowdReads <= 20, `published sweep never walks the crowd (${crowdReads} crowd pos.x reads)`);
    for (const [id, label] of labelled) {
      assert.equal(staged.filter((c) => c.targetId === id).length, expected.includes(id) ? 1 : 0,
        `${label}: exactly one contact across pass + next ticks, no double crush`);
    }
    const killLabels = h.events.kills.slice(killsBefore)
      .filter((k) => labelled.has(k.id)).map((k) => labelled.get(k.id));
    assert.deepEqual(killLabels, ['edge'], 'only the exact-edge light hull dies in the crowd');
    assert.equal(a.edge.alive, false, 'edge hull destroyed by the crush');
    for (const [label, e] of Object.entries({
      centre: a.centre, large: a.large, noRadius: a.noRadius, moverNear: a.moverNear,
      moverCross: a.moverCross, moverFast: a.moverFast, sleeper, justDropped,
    })) {
      assert.ok(Math.abs(e.hull - 40) < 0.5, `${label}: heavy hull loses 60% (hull ${e.hull})`);
    }
    assert.equal(a.outside.hull, 40, 'outside hull untouched');
    assert.equal(a.outside.alive !== false, true, 'outside hull lives');
    assert.equal(a.ghost.hull, 200, 'noncollider untouched on the published contract (Q04)');
    assert.equal(sameString.hull, 200, 'same-string body never crushed by its own string');
    assert.equal(a.carried.hull, 50, 'carried payload takes the shove, not hull damage');
    assert.ok(q.centre > 0, 'centre hull shoved out of the lane');
    assert.ok(q.carried > 0, 'carried payload shoved out of the lane');
    assert.ok(q.justDropped > 0, 'just-dropped hull shoved out of the lane');
    assert.equal(q.outside, 0, 'outside hull never shoved');
    assert.equal(q.ghost, 0, 'noncollider never shoved');
  } finally { h.destroy(); }
});

test('X46 A: cold fallback walks the crowd per member; published sweep stays local', () => {
  const run = (published) => {
    const h = bootFreight({ published });
    const box = { n: 0 };
    try {
      const a = freightActors(h);
      const members = departedLead(h);
      const lead = members[0];
      spawnCrowd(h, box);
      h.state.tick += 1;
      h.state.simTime = h.state.tick / 60;
      h.kernel.prePhysics(DT);
      if (published) {
        buildStepSpatialQuery(h.state);
        assert.equal(hasStepSpatialQuery(h.state), true, 'published grid over the crowd');
      } else {
        assert.equal(hasStepSpatialQuery(h.state), false, 'cold run has no published grid');
      }
      stagePositions(h, lead, members, a, null);
      if (published) syncStepSpatialQuery(h.state, DT);
      box.n = 0;
      survivalArena._freight.update(DT, h.state);
      return box.n;
    } finally { h.destroy(); }
  };
  const coldReads = run(false);
  const pubReads = run(true);
  assert.ok(coldReads >= 1500,
    `cold fallback reads every crowd pos.x per member (${coldReads} reads for ${CROWD_COUNT} crowd x ${FREIGHT_STRING_COUNT})`);
  assert.ok(pubReads <= 20, `published sweep stays local (${pubReads} crowd reads)`);
  assert.ok(pubReads * 10 < coldReads, 'published crowd reads are an order below the cold walk');
});

// ── Part B boot: cloned from test/nxb-008-volatile-exposure.test.mjs ─────────

function shipSpec(extra = {}) {
  return {
    type: 'ship', team: extra.team != null ? extra.team : 0,
    pos: extra.pos || { x: 0, z: 0 }, vel: extra.vel || { x: 0, z: 0 },
    rot: extra.rot || 0, angVel: 0,
    radius: extra.radius || 12, mass: extra.mass || 16,
    hull: extra.hull != null ? extra.hull : 80, hullMax: extra.hullMax != null ? extra.hullMax : 80,
    shield: 0, shieldMax: 0, armorHp: 0, armorMax: 0, collides: true,
    flags: extra.flags || {},
    physicsBody: {
      schemaVersion: 1, radius: extra.radius || 12, mass: extra.mass || 16,
      inertiaY: 40, dynamic: true, ccd: true, material: 'ship', revision: 0,
    },
    data: { defId: extra.defId || 'ship_wasp', combatProfileId: 'combat_profile_standard_ship' },
  };
}

function findPods(state, commodityId = null) {
  return (state.entityList || []).filter((e) => e
    && e.alive !== false && e.type === 'payload' && e.data
    && e.data.payloadType === JETTISONED_CARGO_PAYLOAD_TYPE
    && (commodityId == null || e.data.commodityId === commodityId));
}

function bootVolatile(seed = 80_808) {
  const bus = createBus();
  const sim = createSimulation({ seed, bus, systems: [cargo, lootShards, combat, physics, volatileExposure] });
  const { state, helpers } = sim;
  state.mode = 'flight';
  const player = sim.spawn(shipSpec({ defId: 'ship_kestrel', hull: 120, hullMax: 120, mass: 18 }));
  state.playerId = player.id;
  state.player.cargo.capVolume = 400;
  state.player.cargo.capMass = 400;
  const events = { vents: [], ruptures: [], exposed: [] };
  bus.on('cargo:volatileVent', (p) => events.vents.push(p));
  bus.on('cargo:volatileRupture', (p) => events.ruptures.push(p));
  bus.on('cargo:volatileExposed', (p) => events.exposed.push(p));
  return {
    sim, state, helpers, bus, player, events,
    cargoSys: sim.registry.get('cargo'),
    exposureSys: sim.registry.get('volatileExposure'),
    cleanup() {
      const physicsSys = sim.registry.get('physics');
      if (physicsSys && typeof physicsSys._disableSg02DynamicAuthority === 'function') {
        physicsSys._disableSg02DynamicAuthority();
      }
      sim.dispose();
    },
  };
}

function jettisonPod(t, commodityId, amount = 12) {
  const knownIds = new Set(findPods(t.state).map((p) => p.id));
  assert.equal(addCargo(t.state, commodityId, amount), amount);
  assert.equal(t.cargoSys.jettison(commodityId, amount), amount);
  const fresh = findPods(t.state, commodityId).filter((p) => !knownIds.has(p.id));
  assert.equal(fresh.length, 1, `one new ${commodityId} pod`);
  return fresh[0];
}

function loadOf(pod) {
  const rec = pod.data.volatileExposure;
  return rec ? rec.load : 0;
}

function ventsOf(t, pod) { return t.events.vents.filter((v) => v.podId === pod.id); }

function primeLoad(pod, load) {
  pod.data.volatileExposure = {
    schemaVersion: VOLATILE_EXPOSURE_SCHEMA, load, vents: 0, ventedUnits: 0, shocks: 1,
    stage: load >= 0.67 ? 'critical' : load >= 0.34 ? 'warming' : 'stable',
    lastShockAt: -100, lastHeatAt: -100, lastVentAt: -Infinity,
  };
}

test('X46 B: unready payloads lane falls back to the exhaustive list', () => {
  const t = bootVolatile();
  try {
    const pod = jettisonPod(t, EXPLOSIVE_ID, 12);
    jettisonPod(t, INERT_ID, 6);
    primeLoad(pod, 0.5);
    const idx = t.state.entityIndex;
    assert.ok(idx && idx.ready === true, 'live index is ready in flight');
    assert.equal(entityIndexLane(t.state, 'payloads').includes(pod), true, 'ready lane holds the pod');
    // The documented repair-window shape (entityIndexRead): ready cleared,
    // buckets emptied in place. Serving the lane here would lose the pod.
    idx.payloads.length = 0;
    idx.ready = false;
    assert.equal(entityIndexLane(t.state, 'payloads'), null, 'lane reader refuses the unready lane');
    const rows = volatileExposureReadout(t.state);
    assert.equal(rows.length, 1, 'readout still finds the volatile pod exhaustively');
    assert.equal(rows[0].podId, pod.id);
    assert.equal(rows[0].amount, 12);
    assert.equal(rows[0].load, 0.5);
    t.exposureSys._exposurePass(t.state, EXPOSURE_TICKS / 60);
    assert.ok(loadOf(pod) < 0.5, 'exposure pass cools via the exhaustive scan while unready');
    assert.ok(loadOf(pod) > 0.48, 'exactly one cadenced cooling step ran');
  } finally { t.cleanup(); }
});

test('X46 B: slam chain snapshot — the vent child is not heated by its own detonation', () => {
  const t = bootVolatile();
  try {
    const neighbour = jettisonPod(t, EXPLOSIVE_ID, 12);
    const origin = jettisonPod(t, EXPLOSIVE_ID, 8);
    origin.pos.x = neighbour.pos.x + 40;
    origin.pos.z = neighbour.pos.z;
    primeLoad(neighbour, 0.92);
    const beforeIds = new Set(findPods(t.state).map((p) => p.id));
    t.bus.emit('cargo:volatileSlam', { podId: origin.id, appliedImpulse: 500, class: 'explosive' });
    assert.equal(ventsOf(t, neighbour).length, 1, 'chain heat tips the primed neighbour into a vent');
    const child = findPods(t.state, EXPLOSIVE_ID).find((p) => !beforeIds.has(p.id));
    assert.ok(child, 'the vent child is a real pod born mid-event');
    assert.ok(Math.abs(loadOf(child) - 0.5) < 1e-9,
      `child keeps only its inherited load (snapshot bound), got ${loadOf(child)}`);
    const srcRec = origin.data.volatileExposure;
    assert.ok(!srcRec || loadOf(origin) <= 0, 'the detonating pod is not self-heated');
  } finally { t.cleanup(); }
});

test('X46 B: exposure-pass snapshot — a vent child born mid-pass gains no same-pass fire heat', () => {
  const t = bootVolatile();
  try {
    const combatSys = t.sim.registry.get('combat');
    const kernel = combatSys.ensureKernel ? combatSys.ensureKernel() : combatSys.kernel;
    assert.ok(kernel && kernel.statuses, 'combat kernel with statuses is available');

    const parent = jettisonPod(t, EXPLOSIVE_ID, 12);
    const primed = 0.97;
    primeLoad(parent, primed);
    const stacks = 2;
    const burningDist = 40;
    const burning = t.sim.spawn(shipSpec({
      team: 1,
      pos: { x: parent.pos.x + burningDist, z: parent.pos.z },
    }));
    // Seed the burning FACT the kernel owns (nxb-008 idiom): the exposure
    // pass only reads it, read-only, via activeBurnStacks.
    const burningRuntime = ensureCombatant(t.state, burning, kernel.catalog);
    burningRuntime.statuses.status_burning = {
      id: 'status_burning',
      stacks,
      appliedTick: t.state.tick,
      expiresTick: t.state.tick + 1200,
      nextPeriodicTick: null,
      attackerId: null,
      actionId: 'test_fire',
    };

    // Inherit-only expectation from the same constants the production pass
    // uses: parent fire heat -> clamp01 -> vent inherit. No fire term for
    // the child.
    const stepS = EXPOSURE_TICKS / 60;
    const parentHeat = HEAT_RATE_PER_S * (0.5 + 0.25 * stacks)
      * (1 - burningDist / HEAT_RADIUS_WU) * stepS;
    const clamp01 = (v) => Math.min(VENT_LOAD, Math.max(0, v));
    const expectedChildLoad = clamp01(clamp01(primed + parentHeat) * VENT_INHERIT_LOAD);
    assert.ok(primed + parentHeat > VENT_LOAD, 'one fire step tips the primed parent into a vent');

    const beforeIds = new Set(findPods(t.state).map((p) => p.id));
    // ONE burning pass: the parent vents mid-pass via _ventPod.
    t.exposureSys._exposurePass(t.state, stepS);
    assert.equal(ventsOf(t, parent).length, 1, 'the single fire pass vents the parent exactly once');
    const child = findPods(t.state, EXPLOSIVE_ID).find((p) => !beforeIds.has(p.id));
    assert.ok(child, 'the vent child is a real pod born mid-pass');
    assert.ok(Math.abs(loadOf(child) - expectedChildLoad) < 1e-9,
      `child keeps only its inherited load (snapshot bound), got ${loadOf(child)}, want ${expectedChildLoad}`);
    // Sabotage trace: remove the snapshot bound at volatileExposure.js:335
    // (const count = list.length) and loop over the live lane instead ->
    // this same pass visits the child appended by _ventPod. The child spawns
    // one vent gap from the parent, so it remains within HEAT_RADIUS_WU of
    // the burning hull, gains fire heat (its lastHeatAt does not block the
    // heat branch), and loadOf(child) = inherit + childHeat > expected,
    // so this pin fails.
  } finally { t.cleanup(); }
});

test('X46 B: just-dropped pod (jettisoned this tick) is chain-heated per the exhaustive rule', () => {
  const t = bootVolatile();
  try {
    const origin = jettisonPod(t, EXPLOSIVE_ID, 8);
    const fresh = jettisonPod(t, EXPLOSIVE_ID, 12);
    fresh.pos.x = origin.pos.x + 40;
    fresh.pos.z = origin.pos.z;
    // No sim.step since the jettison: the pod is same-tick freight, already
    // appended to the live payloads lane by the core spawn producer.
    t.bus.emit('cargo:volatileSlam', { podId: origin.id, appliedImpulse: 500, class: 'explosive' });
    const expected = SLAM_CHAIN_LOAD * (1 - 40 / EXPLOSIVE_BLAST_RADIUS);
    assert.ok(Math.abs(loadOf(fresh) - expected) < 1e-9,
      `just-dropped pod heated exactly per blast falloff (load ${loadOf(fresh)}, want ${expected})`);
  } finally { t.cleanup(); }
});

// ── Part C: fragile hold loss is hold-local ──────────────────────────────────

test('X46 C: fragile hold loss is independent of a crowded entityList', () => {
  const run = (crowded) => {
    const state = createGameState(47);
    state.simTime = 12;
    state.tick = 720;
    assert.equal(addCargo(state, FRAGILE_ID, 20), 20);
    assert.equal(addCargo(state, INERT_ID, 10), 10);
    if (crowded) {
      for (let i = 0; i < 120; i++) {
        state.entityList.push({ id: 9000 + i, alive: true, pos: { x: i * 10, z: -400 } });
      }
    }
    const payload = {
      playerInvolved: true, playerDeltaV: FRAGILE_CARGO_HARD_DELTA_V + 10,
      simTime: 12, tick: 720, aId: 1, bId: 9,
    };
    const receipt = applyFragileCargoImpact(state, payload, {});
    return {
      receipt,
      crystal: state.player.cargo.items[FRAGILE_ID] || 0,
      iron: state.player.cargo.items[INERT_ID] || 0,
    };
  };
  const plain = run(false);
  const crowded = run(true);
  assert.ok(plain.receipt && crowded.receipt, 'hard impact cracks the hold in both worlds');
  const fraction = fragileImpactLossFraction({ playerDeltaV: FRAGILE_CARGO_HARD_DELTA_V + 10 });
  const expectedQty = Math.max(1, Math.floor(20 * fraction));
  assert.equal(crowded.receipt.totalQty, expectedQty, 'fragile quantity follows the hold formula only');
  assert.equal(crowded.crystal, 20 - expectedQty, 'fragile stack shrinks by the planned loss');
  assert.equal(crowded.iron, 10, 'ordinary freight in the same hold is untouched');
  assert.deepEqual(crowded.receipt.items, plain.receipt.items, 'a crowded world changes no fragile outcome');
});
