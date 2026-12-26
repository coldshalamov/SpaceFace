// calm-contact-one-rule: in Swarm, a bump the player did not cause costs no hull. A furnace an
// enemy drifts into takes nothing from it. Anything the player puts in motion (shot, thrown,
// roped, rammed, fielded) is theirs and hurts as authored. Adventure keeps its 15 percent clamp
// and its authored rams. (The 18000-tick idle soaks run separately for each world.)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { observeCalmContacts } from './helpers/calmWorld.mjs';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { createSimulation } from '../src/core/sim.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { combat } from '../src/systems/combat.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { FOUNDRY_ARENA_ID } from '../src/systems/swarmArena.js';
import { FREIGHT_DEBUT_WAVE } from '../src/systems/freightLane.js';

const DT = 1 / 60;

function bootSim({ swarm }) {
  const sim = createSimulation({ seed: 4242, systems: [combat, collisionConsequences], updateOrder: [] });
  const state = sim.state;
  state.mode = 'flight';
  state.tick = 120;
  state.simTime = 2.0;
  if (swarm) {
    state.run = createRunState({ kind: 'survival', ruleset: SWARM_RULESET, arenaId: 'helios_core', seed: 4242 });
    state.run.phase = 'active';
    state.run.wave = 1;
  }
  const receipts = [];
  sim.bus.on('combat:collisionConsequence', (r) => receipts.push(r));
  const player = sim.spawn({
    type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    rot: 0, angVel: 0, radius: 14, mass: 120, hull: 200, hullMax: 200, flags: {}, collides: true,
    physicsBody: { schemaVersion: 1, dynamic: true, mass: 120, radius: 14, inertiaY: 600, revision: 0 },
    data: {},
  });
  state.playerId = player.id;
  const wasp = (x, z = 0, hull = 100) => sim.spawn({
    type: 'ship', alive: true, team: 1, pos: { x, z }, vel: { x: 0, z: 0 },
    rot: 0, angVel: 0, radius: 12, mass: 16, hull, hullMax: hull, flags: {}, collides: true,
    physicsBody: { schemaVersion: 1, dynamic: true, mass: 16, radius: 12, inertiaY: 200, revision: 0 },
    data: { combatProfileId: 'combat_profile_standard_ship', lootTableId: 'wasp_swarmer' },
  });
  const hit = (a, b, normal = { x: 1, z: 0 }, speed = 140) => sim.bus.emit('physics:impact', {
    consequenceKernelVersion: 1, backend: 'rapier-dynamic', tick: state.tick,
    aId: a.id, bId: b.id, aGeneration: a.occupantGeneration, bGeneration: b.occupantGeneration,
    impulse: 2600, preSolveClosingSpeed: speed, pos: { x: a.pos.x + 6, z: a.pos.z }, normal,
  });
  return { sim, state, receipts, player, wasp, hit };
}

function rock(sim, x, extra = {}) {
  return sim.spawn({
    type: 'asteroid', alive: true, pos: { x, z: 0 }, vel: { x: 0, z: 0 },
    radius: 16, mass: 60, hull: 120, hullMax: 120, collides: true,
    physicsBody: { schemaVersion: 1, dynamic: true, mass: 60, radius: 16, material: 'rock', revision: 0 },
    data: { material: 'rock', ...extra },
  });
}

test('Swarm: an uncaused hard bump costs 0 hull; Adventure keeps the 15 percent clamp', () => {
  for (const swarm of [true, false]) {
    const h = bootSim({ swarm });
    try {
      const w = h.wasp(170);
      h.hit(w, rock(h.sim, 190));
      const r = h.receipts.at(-1);
      assert.equal(r.uncaused, true, `a rock nobody pushed is an uncaused bump (swarm=${swarm})`);
      if (swarm) {
        assert.equal(r.impactDamage, 0, 'Swarm: an uncaused bump costs no hull (was up to 15 percent)');
        assert.equal(w.hull, 100);
      } else {
        assert.ok(r.impactDamage <= 100 * 0.15 + 1e-9, 'Adventure keeps the 15 percent cap on an uncaused bump');
      }
      assert.equal(w.alive, true);
    } finally { h.sim.dispose(); }
  }
});

test('Swarm: an enemy drifting into a furnace takes nothing; a thrown one takes the authored hit', () => {
  const h = bootSim({ swarm: true });
  try {
    const furnace = h.sim.spawn({
      type: 'station', alive: true, pos: { x: 300, z: 0 }, vel: { x: 0, z: 0 },
      radius: 30, mass: 10000, hull: 10000, hullMax: 10000, collides: true,
      physicsBody: { schemaVersion: 1, dynamic: false, mass: 10000, radius: 30, material: 'station', revision: 0 },
      data: { roomKind: 'furnace', hazardType: 'fire' },
    });
    const drifter = h.wasp(270);
    h.hit(drifter, furnace);
    const r1 = h.receipts.at(-1);
    assert.equal(r1.uncaused, true, 'no player root: the furnace contact is uncaused');
    assert.equal(r1.impactDamage, 0);
    assert.equal(drifter.alive, true, 'a drifting enemy is safe');

    const thrown = h.wasp(270, 80);
    recordImpulseProvenance(thrown, { actorId: h.player.id, tag: 'massline', appliedTick: h.state.tick, magnitude: 6000 });
    thrown.pos.x = 270;
    h.hit(thrown, furnace);
    const r2 = h.receipts.at(-1);
    assert.notEqual(r2.uncaused, true, 'a player-thrown body into a furnace is caused');
  } finally { h.sim.dispose(); }
});

test('one helper: Adventure starter_pulse_plink reads "caused" with a player root and "uncaused" without', () => {
  const h = bootSim({ swarm: false });
  try {
    const plink = (target) => recordImpulseProvenance(target, { actorId: 99999, tag: 'starter_pulse_plink', appliedTick: h.state.tick, magnitude: 100 });
    const a = h.wasp(170);
    plink(a);
    h.hit(a, h.sim.spawn({ type: 'ship', alive: true, team: 1, pos: { x: 190, z: 0 }, vel: { x: 0, z: 0 }, radius: 12, mass: 40, hull: 60, hullMax: 60, flags: {}, collides: true,
      physicsBody: { schemaVersion: 1, dynamic: true, mass: 40, radius: 12, inertiaY: 200, revision: 0 }, data: {} }));
    assert.equal(h.receipts.at(-1).uncaused, true, 'no player root: uncaused');

    const b = h.wasp(400);
    plink(b);
    recordImpulseProvenance(b, { actorId: h.player.id, tag: 'massline', appliedTick: h.state.tick, magnitude: 6000 });
    const o = rock(h.sim, 420);
    h.hit(b, o);
    assert.notEqual(h.receipts.at(-1).uncaused, true, 'player-rooted body: caused');
  } finally { h.sim.dispose(); }
});

function bootFreight({ ruleset }) {
  const state = createGameState(7);
  const raw = createBus();
  const bus = { on: raw.on.bind(raw), off: raw.off.bind(raw), once: raw.once.bind(raw), emit: raw.emit.bind(raw) };
  let nextId = 1;
  const helpers = {
    spawnEntity(spec) {
      const e = { ...spec, id: spec.id ?? nextId++, alive: true,
        pos: spec.pos ? { x: spec.pos.x, z: spec.pos.z } : { x: 0, z: 0 },
        vel: spec.vel ? { x: spec.vel.x, z: spec.vel.z } : { x: 0, z: 0 } };
      state.entities.set(e.id, e); state.entityList.push(e); return e;
    },
  };
  const live = new Map();
  const fields = {
    registerEnvironmental(s) { live.set(s.id, s); return s; },
    registerExternal(s) { return this.registerEnvironmental(s); },
    unregisterExternal(id) { return live.delete(id); },
    updateExternal(id, p) { const r = live.get(id); if (r) Object.assign(r, p); return r || null; },
    hasExternal(id) { return live.has(id); },
  };
  const ctx = { state, bus, helpers, registry: { get: (n) => (n === 'fields' ? fields : null) } };
  survivalArena.init(ctx);
  // The lane installs on the scored Foundry room; the ruleset flips to the one under test after install.
  const run = createRunState({ kind: 'survival', ruleset: 'scored', seed: 7 });
  run.arenaId = FOUNDRY_ARENA_ID; run.wave = FREIGHT_DEBUT_WAVE; run.phase = 'wave_intro';
  state.run = run; state.simTime = 0; state.tick = 0;
  bus.emit('run:wavePlanned', { wave: FREIGHT_DEBUT_WAVE, plan: planWave({ seed: 7, arenaId: FOUNDRY_ARENA_ID, wave: FREIGHT_DEBUT_WAVE }) });
  state.run.ruleset = ruleset;
  const kernel = getCombatKernel(ctx);
  const contacts = [];
  bus.on('freight:contact', (p) => contacts.push({ ...p }));
  const impulses = new Map();
  function tick() {
    state.tick += 1; state.simTime = state.tick / 60;
    kernel.prePhysics(DT);
    survivalArena.update(DT, state);
    for (const e of state.entityList) {
      const cmd = consumePhysicsCommand(e);
      if (e && e.alive !== false && cmd && cmd.control && e.data && e.data.freightString != null) {
        const m = Math.max(1, e.mass || 1);
        e.vel.x += (cmd.control.force.x / m) * DT; e.vel.z += (cmd.control.force.z / m) * DT;
      }
      if (e && e.alive !== false && e.data && e.data.freightString != null) {
        e.pos.x += (e.vel && e.vel.x || 0) * DT; e.pos.z += (e.vel && e.vel.z || 0) * DT;
      }
      if (cmd && cmd.impulses && cmd.impulses.length) {
        for (const imp of cmd.impulses) (impulses.get(e.id) || impulses.set(e.id, []).get(e.id)).push({ ...imp });
      }
    }
  }
  return { state, helpers, contacts, impulses, kernel, tickUntil(t) { while (state.simTime < t) tick(); },
    destroy() { survivalArena.destroy(); kernel.dispose(); } };
}

test('Swarm freight lane: an unplaced enemy is shoved aside and loses no hull; a roped one takes the lane hit', () => {
  const h = bootFreight({ ruleset: SWARM_RULESET });
  try {
    const pilot = h.helpers.spawnEntity({ type: 'ship', team: 0, mass: 20, radius: 10, hull: 100, hullMax: 100, pos: { x: -700, z: -700 } });
    h.state.playerId = pilot.id;
    const idle = h.helpers.spawnEntity({ type: 'ship', team: 2, mass: 200, radius: 14, hull: 100, hullMax: 100, pos: { x: -150, z: 3 } });
    const placed = h.helpers.spawnEntity({ type: 'ship', team: 2, mass: 200, radius: 14, hull: 100, hullMax: 100, pos: { x: -150, z: -3 } });
    h.tickUntil(21);
    recordImpulseProvenance(placed, { tag: 'tether_release', actorId: pilot.id, appliedTick: h.state.tick });
    h.tickUntil(25);
    assert.ok(h.contacts.some((c) => c.targetId === idle.id), 'freight:contact still fires for the unplaced enemy');
    assert.equal(idle.hull, 100, 'Swarm: an enemy the player did not place loses no hull to the lane');
    assert.ok((h.impulses.get(idle.id) || []).length > 0, 'and is still shoved aside');
    assert.ok(h.contacts.some((c) => c.targetId === placed.id), 'the placed body met the lane');
    assert.ok(placed.hull < 100 || placed.alive === false, 'a body the player placed takes the lane damage');
  } finally { h.destroy(); }
});

test('idle contact watcher matches either event order within one tick and permits unrelated kills', () => {
  for (const offset of [-2, -1, 0, 1, 2]) {
    const state = { tick: 20, playerId: 1 };
    const bus = createBus();
    const check = observeCalmContacts({ state, bus }, false);
    const hit = () => bus.emit('combat:collisionConsequence', { targetId: 2, uncaused: true, impactDamage: 15 });
    const kill = () => bus.emit('entity:killed', { id: 2 });
    (offset < 0 ? kill : hit)();
    state.tick += Math.abs(offset);
    (offset < 0 ? hit : kill)();
    if (Math.abs(offset) <= 1) assert.throws(check, /non-player death/);
    else check();
  }
  const bus = createBus();
  const check = observeCalmContacts({ state: { tick: 20, playerId: 1 }, bus }, true);
  bus.emit('combat:collisionConsequence', { targetId: 2, uncaused: true, impactDamage: 1 });
  assert.throws(check, /Swarm collision damage/);
});
