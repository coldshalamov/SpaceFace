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

import { createSimulation } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { gyreSnare } from '../src/systems/gyreSnare.js';
import { readRecentImpulseProvenance } from '../src/combat/impulseKernel.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { GYRE_SNARE } from '../src/data/gyreSnare.js';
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
  return { sim, state, bus: sim.bus, helpers, player, events, sys: sim.registry.get('gyreSnare') };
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
  t.state.input.actions.gyreSnare = true; t.sim.step();
  for (let i = 0; i < 13 && t.sys._rt.phase === 'beaming'; i++) {
    t.state.input.actions.gyreSnare = true; t.sim.step();
  }
}
function release(t) { t.state.input.actions.gyreSnare = false; t.sim.step(); }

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
  for (let i = 0; i < 12; i++) { t.state.input.actions.gyreSnare = true; t.sim.step(); }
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
  t.sim.step();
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
  t2.sim.step();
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
  t.sim.step(); // beam OFF — the stuck load alone drives the damping lane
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
  clean.sim.step();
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
  for (let i = 0; i < T.launchTicks + T.launchWindupTicks + 2; i++) t.sim.step();
  assert.ok(t.events.some((e) => e.name === 'gyre:launched'), 'normal bowl kept');
  assert.equal(body.data.gyreLaunched, true);
  assert.equal(t.sys._rt.hullStuckMass, 0);
  assert.equal(t.player.physicsBody.mass, BASE_MASS);
});
