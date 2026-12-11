// Hull Accretion (fh2-u-hull-accretion-round) — under the `hull_accretion` Swarm
// mutator the Gyre Snare's snag sticks instead of bowling: latched rubble rides the
// hull as rigid mass until the run ends, capped by bodies and tonnes.
//
// Harness mirrors test/gyreSnare.test.mjs (curated sim host, production gyreSnare).
// Every stick is driven through the real held verb (input.actions.gyreSnare) and the
// real run shape survivalRun stamps (run.arenaMutators) — nothing hand-sets the
// accretion ledger. The control boot (no mutator) proves release still bowls.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { gyreSnare } from '../src/systems/gyreSnare.js';
import { physics } from '../src/core/physics.js';
import { combat } from '../src/systems/combat.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { environmentMaterials } from '../src/systems/environmentMaterials.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { COMBAT_FLAGS } from '../src/data/featureFlags.js';
import { isPlayerCreditedKill, readRecentImpulseProvenance } from '../src/combat/impulseKernel.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { GYRE_SNARE } from '../src/data/gyreSnare.js';
import { WEAPONS } from '../src/data/weapons.js';
import { swarmKillClass } from '../src/systems/survivalRewards.js';
import { mutatorBannerText } from '../src/ui/survivalHud.js';
import {
  CRUCIBLE_WEEKLY_ROTATION,
  SURVIVAL_MUTATOR_BY_ID,
} from '../src/data/survivalMutators.js';
import {
  compileChallenge,
  weeklyGameSignature,
  weeklyTelemetry,
} from '../src/systems/survivalMutators.js';

const T = GYRE_SNARE;
const BASE_MASS = 28;
const BASE_INERTIA = 88;

function boot(seed = 4242, { accretion = true } = {}) {
  const sim = createSimulation({
    seed,
    bus: createBus(),
    systems: [gyreSnare],
  });
  const { state, helpers } = sim;
  state.mode = 'flight';
  state.input.actions = {};
  // The exact run shape runSession/survivalRun stamp on a Swarm launch.
  state.run = {
    kind: 'survival', ruleset: 'swarm', seed, arenaId: 'helios_core', wave: 1,
    arenaMutators: accretion ? ['hull_accretion'] : [],
  };
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 12, collides: true,
    vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    hull: 200, hullMax: 200,
    flightModel: { inertia: BASE_INERTIA }, flags: {},
    // angularDamping 0: the backend's own spin decay would swamp the accretion
    // lane's measured share in the physics-boot test below.
    physicsBody: { schemaVersion: 1, radius: 12, mass: BASE_MASS, inertiaY: BASE_INERTIA, dynamic: true, ccd: true, material: 'ship', revision: 0, contact: { angularDamping: 0 } },
    data: { combatProfileId: 'combat_profile_standard_ship' },
  });
  state.playerId = player.id;
  player.cap = 1000; // deep tank — cap drain is not under test here
  const events = [];
  for (const name of ['gyre:beamOn', 'gyre:beamOff', 'gyre:snagged', 'gyre:absorbed', 'gyre:launched', 'gyre:dropped', 'toast']) {
    sim.bus.on(name, (p) => events.push({ name, p, tick: state.tick }));
  }
  return { sim, state, bus: sim.bus, helpers, player, events, sys: sim.registry.get('gyreSnare'), step: () => sim.step() };
}

/** Real SG-02 rapier backend + combat + collisionConsequences: the ordinary
 *  collision path a ram takes in the live game (same boot shape as gyreSnare's
 *  physics proofs, plus the damage writer and the consequence owner). */
async function bootPhysics(seed = 4242, opts = {}) {
  const sim = createSimulation({
    seed, bus: createBus(),
    systems: [gyreSnare, physics, combat, collisionConsequences],
  });
  const { state, helpers } = sim;
  state.mode = 'flight';
  state.input.actions = {};
  state.run = {
    kind: 'survival', ruleset: 'swarm', seed, arenaId: 'helios_core', wave: 1, phase: 'active',
    arenaMutators: opts.accretion === false ? [] : ['hull_accretion'],
  };
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 12, collides: true,
    vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    hull: 200, hullMax: 200,
    flightModel: { inertia: BASE_INERTIA }, flags: {},
    physicsBody: { schemaVersion: 1, radius: 12, mass: BASE_MASS, inertiaY: BASE_INERTIA, dynamic: true, ccd: true, material: 'ship', revision: 0, contact: { angularDamping: 0 } },
    data: { combatProfileId: 'combat_profile_standard_ship' },
  });
  state.playerId = player.id;
  player.cap = 1000;
  const events = [];
  for (const name of ['gyre:beamOn', 'gyre:beamOff', 'gyre:snagged', 'gyre:absorbed', 'gyre:launched', 'gyre:dropped', 'toast', 'physics:impact', 'combat:collisionConsequence']) {
    sim.bus.on(name, (p) => events.push({ name, p, tick: state.tick }));
  }
  const physicsSys = sim.registry.get('physics');
  let cleanup = () => {};
  if (opts.backend !== 'custom') {
    state.settings.gameplay.physicsBackend = 'rapier-dynamic';
    const ready = await physicsSys.prepareBackend(state);
    assert.equal(ready, true, 'SG-02 rapier-dynamic backend should initialize headless');
    cleanup = () => { if (typeof physicsSys._disableSg02DynamicAuthority === 'function') physicsSys._disableSg02DynamicAuthority(); };
  }
  return { sim, state, bus: sim.bus, helpers, player, events, sys: sim.registry.get('gyreSnare'), physicsSys, cleanup, step: () => sim.step() };
}

function rock(sim, x, z, mass = 6, radius = 4) {
  return sim.spawn({
    type: 'asteroid', team: 9, pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, radius, collides: true,
    hull: 40, hullMax: 40,
    physicsBody: { schemaVersion: 1, radius, mass, inertiaY: mass * radius, dynamic: true, ccd: false, material: 'debris', revision: 0 },
    data: {},
  });
}

function hold(t) {
  t.state.input.actions.gyreSnare = true; t.step();
  for (let i = 0; i < 13 && t.sys._rt.phase === 'beaming'; i++) {
    t.state.input.actions.gyreSnare = true; t.step();
  }
}
function release(t) { t.state.input.actions.gyreSnare = false; t.step(); }

/** One full gather-and-stick cycle through the real verb. */
function stickOne(t, mass, radius = 4) {
  const body = rock(t.sim, T.mawDist, 0, mass, radius);
  hold(t);
  assert.equal(t.sys._rt.phase, 'holding', `mass ${mass} snagged`);
  release(t);
  return body;
}

test('accretion: latched rubble sticks on release, grows hull mass, and stays stuck', () => {
  const t = boot();
  const core = rock(t.sim, T.mawDist, 0, 30, 6);
  hold(t);
  assert.equal(t.sys._rt.phase, 'holding');
  assert.equal(t.sys._rt.coreId, core.id);
  // Carried mass already rides the hull body while held + ram provenance on the core.
  assert.equal(t.player.physicsBody.mass, BASE_MASS + 30, 'carried tonnes on the hull body');
  const prov = readRecentImpulseProvenance(core, t.state.tick);
  assert.ok(prov && prov.actorId === t.player.id && prov.tag === 'hull_accretion',
    'the stuck core collides with pilot kill credit');
  assert.ok(core.data.hullPrevImpactScale === null, 'authored impact scale stashed for restore');

  // A second body sucked onto the clump merges the katamari way.
  const meal = rock(t.sim, core.pos.x + 8, core.pos.z, 6, 4);
  for (let i = 0; i < 12; i++) { t.state.input.actions.gyreSnare = true; t.step(); }
  assert.equal(meal.alive, false, 'meal merged into the clump');
  assert.equal(t.sys._rt.clumpMass, 36);

  release(t);
  assert.equal(t.sys._rt.phase, 'off', 'release sticks, beam closes');
  assert.equal(core.alive, false, 'core consumed by the stick — no orphan collider');
  assert.equal(core.data.gyreLaunched, undefined, 'never armed as a thrown ball');
  assert.equal(t.events.some((e) => e.name === 'gyre:launched'), false, 'no bowl under accretion');
  assert.ok(t.events.some((e) => e.name === 'toast' && e.p.text === 'Stuck to the hull'), 'the stick narrates');
  assert.equal(t.player.physicsBody.mass, BASE_MASS + 36, 'stuck tonnes stay on the hull');
  assert.ok(t.player.physicsBody.inertiaY > BASE_INERTIA, 'inertia grew with mass');
  assert.ok(t.player.physicsBody.impactDamageScale > 1, 'ram scale graded by stuck mass');
  assert.equal(t.state.gyreSnare.hullStuckMass, 36);
  assert.equal(t.state.gyreSnare.hullStuckBodies, 2);
  assert.ok(t.state.gyreSnare.members && t.state.gyreSnare.members.length >= 2,
    'member lumps ride the hull between beams');

  // The tonne cap refuses a core that would breach it, whole and alive.
  const heavy = rock(t.sim, T.mawDist, 0, 210, 10);
  hold(t);
  assert.equal(t.sys._rt.phase, 'beaming', 'over-cap core refused at the snag');
  assert.equal(heavy.alive, true);
  assert.equal(t.player.physicsBody.mass, BASE_MASS + 36, 'refusal adds nothing');
  release(t);
});

test('accretion: the body cap stops gathering at twelve stuck bodies', () => {
  const t = boot();
  for (let i = 0; i < 12; i++) stickOne(t, 6);
  assert.equal(t.state.gyreSnare.hullStuckBodies, 12);
  assert.equal(t.player.physicsBody.mass, BASE_MASS + 72);
  const extra = rock(t.sim, T.mawDist, 0, 6, 4);
  hold(t);
  assert.equal(t.sys._rt.phase, 'beaming', 'thirteenth body refused');
  assert.equal(extra.alive, true);
  assert.equal(t.state.gyreSnare.hullStuckBodies, 12);
  release(t);
});

test('accretion: run end detaches and restores the hull; death frees the carried core alive', () => {
  const t = boot();
  stickOne(t, 20, 5);
  assert.equal(t.player.physicsBody.mass, BASE_MASS + 20);
  t.bus.emit('run:ended', {});
  t.step();
  assert.equal(t.sys._rt.hullStuckMass, 0, 'ledger shed at run end');
  assert.equal(t.player.physicsBody.mass, BASE_MASS, 'hull mass restored');
  assert.equal(t.player.physicsBody.inertiaY, BASE_INERTIA, 'hull inertia restored');
  assert.equal(t.player.physicsBody.impactDamageScale, undefined, 'ram scale shed');
  assert.equal(t.player.data.hullAccretionBase, undefined, 'base stash consumed');

  const t2 = boot();
  const core = rock(t2.sim, T.mawDist, 0, 30, 6);
  hold(t2);
  assert.equal(t2.sys._rt.phase, 'holding');
  t2.player.alive = false;
  t2.state.input.actions.gyreSnare = true;
  t2.step();
  assert.equal(t2.sys._rt.phase, 'off', 'death closes the beam');
  assert.equal(core.alive, true, 'carried core freed alive — no orphan, no theft');
  assert.equal(core.data.gyreCore, undefined, 'core mark cleared');
  assert.equal(core.data.hullPrevImpactScale, undefined, 'ram-scale stash consumed');
  assert.equal(t2.player.physicsBody.mass, BASE_MASS, 'hull restored even on the corpse');
});

test('accretion: stuck mass queues graded helm damping on the physics membrane', () => {
  // The membrane is the producer output the physics owner integrates (gyre's own
  // physics boots prove the integration); here the arithmetic is the new part:
  // counter-torque/linear impulses graded by the stuck fraction, opposing the helm.
  const t = boot(4344);
  stickOne(t, 120, 10);
  assert.equal(t.player.physicsBody.mass, BASE_MASS + 120);
  consumePhysicsCommand(t.player); // drain the stick tick's own merge impulses
  t.player.angVel = 2;
  t.player.vel = { x: 30, z: 0 };
  t.step(); // beam OFF — the stuck load alone drives the damping lane
  const cmd = consumePhysicsCommand(t.player);
  assert.ok(cmd, 'damping impulses queued on the membrane');
  const torqueY = (cmd.torqueImpulses || []).reduce((s, v) => s + v.y, 0);
  const linX = (cmd.impulses || []).reduce((s, v) => s + v.x, 0);
  const inertiaNow = BASE_INERTIA * ((BASE_MASS + 120) / BASE_MASS);
  const expectTorque = -2 * inertiaNow * (4.5 * 0.5) * (1 / 60); // frac = 120/240
  const expectLin = -30 * (BASE_MASS + 120) * (0.5 * 0.5) * (1 / 60);
  assert.ok(Math.abs(torqueY - expectTorque) < Math.abs(expectTorque) * 0.05,
    `counter-torque opposes the helm graded by stuck mass: ${torqueY.toFixed(2)} ≈ ${expectTorque.toFixed(2)}`);
  assert.ok(Math.abs(linX - expectLin) < Math.abs(expectLin) * 0.05,
    `push damped graded by stuck mass: ${linX.toFixed(2)} ≈ ${expectLin.toFixed(2)}`);
  assert.ok(torqueY < 0 && linX < 0, 'both lanes oppose the motion, never feed it');

  const clean = boot(4345, { accretion: false });
  clean.player.angVel = 2;
  clean.player.vel = { x: 30, z: 0 };
  clean.step();
  const cleanCmd = consumePhysicsCommand(clean.player);
  const cleanTorque = cleanCmd ? (cleanCmd.torqueImpulses || []).reduce((s, v) => s + v.y, 0) : 0;
  assert.equal(cleanTorque, 0, 'no damping lane without stuck mass');
});

test('accretion: the mutator draws in the weekly rotation and compiles its caps', () => {
  assert.ok(CRUCIBLE_WEEKLY_ROTATION.includes('hull_accretion'), 'weekly draw carries it');
  const def = SURVIVAL_MUTATOR_BY_ID.hull_accretion;
  assert.equal(def.hullAccretion, true);
  assert.equal(def.accretionMaxBodies, 12);
  assert.equal(def.accretionMaxMass, 240);
  const compiled = compileChallenge(17530, ['hull_accretion'], 'swarm');
  assert.equal(compiled.hullAccretion, true);
  assert.equal(compiled.accretionMaxBodies, 12);
  assert.equal(compiled.accretionMaxMass, 240);
  assert.equal(weeklyTelemetry('hull_accretion', 17530, 1).hullAccretion, true);
  assert.notEqual(
    weeklyGameSignature('hull_accretion', 17530, 1).game,
    weeklyGameSignature('', 17530, 1).game,
    'the accretion week is its own game, not the plain wave',
  );
});

test('control: without the mutator release still bowls the clump (no stick, no growth)', () => {
  const t = boot(4242, { accretion: false });
  const body = rock(t.sim, T.mawDist, 0, 30, 6);
  hold(t);
  assert.equal(t.sys._rt.phase, 'holding');
  assert.equal(t.player.physicsBody.mass, BASE_MASS, 'no carried growth without the mutator');
  release(t);
  for (let i = 0; i < T.launchTicks + T.launchWindupTicks + 2; i++) t.step();
  assert.ok(t.events.some((e) => e.name === 'gyre:launched'), 'normal bowl kept');
  assert.equal(body.data.gyreLaunched, true);
  assert.equal(t.sys._rt.hullStuckMass, 0);
  assert.equal(t.player.physicsBody.mass, BASE_MASS);
});

/** Bowling-contacts harness (test/gyre-bowling-contacts.test.mjs): rapier bodies,
 *  real gyre latch/spring, collisionConsequences driven as a manual owner over
 *  the real combat kernel — the shape that actually publishes rapier impacts and
 *  routes their damage in a curated boot. The boss is spawned before the backend
 *  builds, at the seat the settled core will ram from. */
async function bootRam(seed = 4242) {
  const sim = createSimulation({ seed, bus: createBus(), systems: [gyreSnare, physics, environmentMaterials] });
  const { state, helpers } = sim;
  state.mode = 'flight';
  state.input.actions = {};
  state.runtime = { ...state.runtime, profileId: 'production' };
  state.run = {
    kind: 'survival', ruleset: 'swarm', seed, arenaId: 'helios_core', wave: 1, phase: 'active',
    arenaMutators: ['hull_accretion'],
  };
  const ship = (x, z, team, mass, radius = 12, hull = 1200) => sim.spawn({
    type: 'ship', pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0, radius, mass, collides: true,
    hull, hullMax: hull, capMax: 1000, team,
    physicsBody: { schemaVersion: 1, radius, mass, inertiaY: mass * radius * radius * 0.5, dynamic: true, ccd: true, material: 'ship', revision: 0 },
    data: { combatProfileId: 'combat_profile_standard_ship', derived: { cap: 1000 } },
  });
  const player = ship(0, 0, 0, BASE_MASS, 12, 200);
  state.playerId = player.id;
  player.cap = 1000;
  // Boss centres on the ram line (settled slot 27.1 + core r10 + boss r40 + 3
  // gap ≈ 80) but starts parked off-axis: the core's settle travel runs from the
  // maw (x=200) down to the slot along z=0, and a boss already on that line
  // would block the seat. The ram test stages it onto the line after settling.
  const boss = ship(80, 300, 1, 420, 40, 680);
  const kernel = getCombatKernel({ state, bus: sim.bus, helpers });
  const registry = { get: (id) => (id === 'combat' ? { kernel } : sim.registry.get(id)) };
  const impacts = Object.create(collisionConsequences);
  impacts.init({ state, bus: sim.bus, helpers, registry });
  const events = [];
  for (const name of ['gyre:beamOn', 'gyre:beamOff', 'gyre:snagged', 'gyre:absorbed', 'gyre:launched', 'gyre:dropped', 'toast', 'physics:impact', 'combat:collisionConsequence', 'combat:damage']) {
    sim.bus.on(name, (p) => events.push({ name, p, tick: state.tick }));
  }
  const physicsSys = sim.registry.get('physics');
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  const ready = await physicsSys.prepareBackend(state);
  assert.equal(ready, true, 'SG-02 rapier-dynamic backend should initialize headless');
  const origStep = sim.step.bind(sim);
  const step = () => { kernel.prePhysics(SIM_DT); origStep(); impacts.update(SIM_DT, state); };
  const cleanup = () => {
    impacts.destroy();
    sim.registry.get('environmentMaterials').destroy();
    if (typeof physicsSys._disableSg02DynamicAuthority === 'function') physicsSys._disableSg02DynamicAuthority();
  };
  return { sim, state, bus: sim.bus, helpers, player, boss, events, sys: sim.registry.get('gyreSnare'), cleanup, step };
}

test('accretion ram: stuck rubble strikes a boss through real physics and collisionConsequences, credited to the pilot', async () => {
  const prevFlags = { consequences: COMBAT_FLAGS.weaponImpulseConsequences, fling: COMBAT_FLAGS.tumbleFling };
  COMBAT_FLAGS.weaponImpulseConsequences = COMBAT_FLAGS.tumbleFling = true;
  const t = await bootRam(4242);
  try {
    const core = rock(t.sim, T.mawDist, 0, 120, 10);
    hold(t);
    assert.equal(t.sys._rt.phase, 'holding', 'rubble latched by the real gyre verb');
    // Let the seat fully settle before placing the boss (the snag travel from the
    // maw takes well over a second under the accel cap; placing the boss against
    // a still-travelling core measures the travel, not the ram).
    const SLOT_R = 12 + 10 + 4 + 10 * 0.1; // playerR + clumpR + margin (gyreSnare stick slot)
    let settled = 0;
    for (let i = 0; i < 600 && settled < 5; i++) {
      t.state.input.actions.gyreSnare = true;
      t.step();
      const dSlot = Math.hypot(core.pos.x - SLOT_R, core.pos.z);
      const sp = Math.hypot(core.vel.x || 0, core.vel.z || 0);
      settled = dSlot < 3 && sp < 10 ? settled + 1 : 0;
    }
    assert.ok(settled >= 5, 'core seated at its hull slot before the ram');
    assert.equal(t.sys._rt.coreId, core.id);
    const slotDist = Math.hypot(core.pos.x - t.player.pos.x, core.pos.z - t.player.pos.z);
    assert.ok(slotDist >= 12 + 10, `stuck core clears the hull collider (centre distance ${slotDist.toFixed(1)})`);
    assert.equal(core.physicsBody.impactDamageScale, 2, 'ram scale graded: 120t of the 240t cap = 1 + 2·0.5');

    // The boss (Iron Maw numbers: 680 hull / 420 t) staged just past the settled
    // core's leading edge — the core, never the pilot's own hull, is the body
    // that makes contact. Staging is a pose write; the collision itself is the
    // real solver's, in the ticks that follow.
    const BOSS_HULL = 680;
    const boss = t.boss;
    boss.pos.x = SLOT_R + 10 + 40 + 3; boss.pos.z = 0;
    boss.vel.x = 0; boss.vel.z = 0;
    for (let i = 0; i < 5; i++) { t.state.input.actions.gyreSnare = true; t.step(); }

    // Drive at boost-line speed with the beam held: pinning the pilot's velocity
    // each tick is the drive (no flight system in this harness); the rapier body
    // integrates it and writes the pose back, and the seat spring reels the core
    // along its hull slot ahead of the nose.
    const impactLog = [];
    t.bus.on('physics:impact', (p) => impactLog.push({ aId: p.aId, bId: p.bId, backend: p.backend, impulse: p.impulse, closing: p.preSolveClosingSpeed, tick: p.tick }));
    let prevHull = BOSS_HULL;
    let maxTickDrop = 0;
    let firstDropTick = -1;
    for (let i = 0; i < 180 && firstDropTick < 0; i++) {
      t.state.input.actions.gyreSnare = true;
      t.player.vel.x = 280; t.player.vel.z = 0;
      t.step();
      const drop = prevHull - Math.max(0, Number(boss.hull) || 0);
      if (drop > 0) { firstDropTick = t.state.tick; maxTickDrop = Math.max(maxTickDrop, drop); }
    }
    assert.ok(firstDropTick > 0, 'the boss took collision damage');
    // Keep driving briefly and keep measuring: no single tick may one-shot the boss.
    for (let i = 0; i < 30; i++) {
      const before = Math.max(0, Number(boss.hull) || 0);
      t.state.input.actions.gyreSnare = true;
      t.player.vel.x = 280; t.player.vel.z = 0;
      t.step();
      maxTickDrop = Math.max(maxTickDrop, before - Math.max(0, Number(boss.hull) || 0));
    }
    const totalDamage = BOSS_HULL - Math.max(0, Number(boss.hull) || 0);
    assert.ok(totalDamage > 0, `boss lost hull to the ram (lost ${totalDamage.toFixed(1)})`);
    assert.ok(maxTickDrop < BOSS_HULL * 0.25,
      `no single ram tick one-shots the boss: max tick drop ${maxTickDrop.toFixed(1)} < 25% of ${BOSS_HULL}`);
    assert.notEqual(boss.alive, false, 'the boss survives the ram — it takes repeated committed hits');

    // The ordinary collision path named the blow: consequence receipt on the real
    // bus, core as striker, pilot as actor — the same provenance fields a thrown
    // rock kill carries.
    const hit = t.events.find((e) => e.name === 'combat:collisionConsequence'
      && e.p.targetId === boss.id && e.p.otherId === core.id && e.p.hullDamage > 0);
    assert.ok(hit, 'collisionConsequences resolved the ram as a damage consequence');
    assert.equal(hit.p.provenance.actorId, t.player.id, 'impact credit names the pilot');
    assert.equal(hit.p.provenance.weaponId, 'wpn_hull_accretion');
    assert.equal(hit.p.provenance.tag, 'hull_accretion');
    const impacts = impactLog.filter((p) => (p.aId === core.id && p.bId === boss.id) || (p.aId === boss.id && p.bId === core.id));
    assert.ok(impacts.length > 0, 'the hit arrived through the real physics:impact path');

    // Credit rides the damage packet exactly as a thrown rock's does: the combat
    // kernel's own damage event names the pilot as attacker, and the real Swarm
    // credit reader (survivalRewards — the reader that pays kills) classes a
    // kill by this blow as a player-credited room kill. (The victim-side impulse
    // record the damage writer stamps is tick-0-dated and reads expired by design;
    // thrown-rock credit has never ridden on it — it rides this packet.)
    const dmg = t.events.find((e) => e.name === 'combat:damage' && e.p.targetId === boss.id);
    assert.ok(dmg && dmg.p.attackerId === t.player.id, 'combat:damage names the pilot as the ram attacker');
    const bossProv = hit.p.provenance;
    assert.equal(isPlayerCreditedKill(t.state, { provenance: bossProv }, boss), true);
    assert.equal(swarmKillClass({ provenance: bossProv }, boss, t.state), 'room',
      'the real Swarm credit reader pays the ram as a room kill');

    // …and the provenance weapon id resolves through the shipped weapon data path
    // (the same WEAPONS table survivalRewards builds its name map from).
    const def = WEAPONS.find((w) => w && w.id === hit.p.provenance.weaponId);
    assert.ok(def && def.name === 'Hull Accretion', 'wpn_hull_accretion resolves to a weapon definition');
  } finally {
    t.cleanup();
    COMBAT_FLAGS.weaponImpulseConsequences = prevFlags.consequences;
    COMBAT_FLAGS.tumbleFling = prevFlags.fling;
  }
});

test('accretion slot at max clump radius: 120 held ticks, no hull contact, no jitter, no NaN', async () => {
  const t = await bootPhysics(4344);
  try {
    const core = rock(t.sim, T.mawDist, 0, 200, T.maxClumpRadius);
    hold(t);
    assert.equal(t.sys._rt.phase, 'holding', 'max-size core latched');
    assert.equal(t.sys._rt.clumpRadius, T.maxClumpRadius, 'the clump really is at max radius');
    for (let i = 0; i < 10; i++) { t.state.input.actions.gyreSnare = true; t.step(); }

    let minDist = Infinity;
    let maxSpeed = 0;
    let maxSettledSpeed = 0;
    let sawNaN = false;
    for (let i = 0; i < 120; i++) {
      t.state.input.actions.gyreSnare = true;
      t.step();
      const d = Math.hypot(core.pos.x - t.player.pos.x, core.pos.z - t.player.pos.z);
      minDist = Math.min(minDist, d);
      const sp = Math.hypot(core.vel.x || 0, core.vel.z || 0);
      maxSpeed = Math.max(maxSpeed, sp);
      if (i >= 60) maxSettledSpeed = Math.max(maxSettledSpeed, sp);
      if (![core.pos.x, core.pos.z, core.vel.x, core.vel.z, d].every(Number.isFinite)) sawNaN = true;
    }
    assert.equal(sawNaN, false, 'no NaN in the held max-size core over 120 ticks');
    assert.equal(t.sys._rt.phase, 'holding', 'the lash held the whole run');
    assert.ok(minDist >= 12 + T.maxClumpRadius - 1,
      `slot centre distance never enters the summed colliders (min ${minDist.toFixed(1)} >= ${12 + T.maxClumpRadius - 1})`);
    assert.ok(Number.isFinite(maxSpeed) && maxSpeed < 600,
      `approach speed stays bounded (max ${maxSpeed.toFixed(1)} wu/s)`);
    assert.ok(maxSettledSpeed < 40,
      `once seated the core rides quiet — no spring/contact jitter (settled max ${maxSettledSpeed.toFixed(1)} wu/s)`);
    const hullContacts = t.events.filter((e) => e.name === 'physics:impact'
      && ((e.p.aId === t.player.id && e.p.bId === core.id) || (e.p.aId === core.id && e.p.bId === t.player.id)));
    assert.equal(hullContacts.length, 0, 'the stuck core never contacts the hull collider');
  } finally {
    t.cleanup();
  }
});

test('accretion: the round-banner text path names the mutator week', () => {
  assert.equal(mutatorBannerText(['hull_accretion']), 'Hull Accretion');
  assert.equal(mutatorBannerText([]), '');
  assert.equal(mutatorBannerText(['not_a_mutator']), '', 'unknown ids never leak raw onto the glass');
});
