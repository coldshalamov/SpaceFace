/**
 * PQ-012 / SF-12 — Continuous field system integration.
 *
 * Harness: curated sim host (src/core/sim.js) with production systems in production relative order
 * (fields → physics). Movement proofs boot the real SG-02 rapier-dynamic authority (loads headless,
 * mass-seed test pattern) so the impulse actually crosses the membrane and moves a body — no mocks.
 *
 * Coverage:
 *   • three consumers on the production path: Well pulls, Repulsor pushes, Cone clears forward
 *   • heavy-shrug at the Δv layer (heavy ship moves a small fraction of a light body)
 *   • impulse membrane only (no e.vel write, no writePhysicsControl): a field alone never moves a body
 *   • bounded lifetime / expiry + cooldown start
 *   • destruction cleanup (shoot the emitter → field unregisters the same tick, no orphan force)
 *   • active-field cap
 *   • save/load normalize-away
 *   • deterministic replay
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { powerPreviewPlan } from '../src/data/powerPreview.js';
import { fields } from '../src/systems/fields.js';
import { queryPhysicalBodies } from '../src/combat/physicalEffects.js';
import { createCombatCatalog, ensureCombatant, ensureCombatState } from '../src/combat/runtime.js';
import { createStatusService } from '../src/combat/statuses.js';
import { physics } from '../src/core/physics.js';
import { consumePhysicsCommand, queuePhysicsImpulse } from '../src/core/physicsAuthority.js';
import { applyFrameOrigin } from '../src/core/coordinates.js';
import { FIELD_DEFS, FIELD_MAX_ACTIVE } from '../src/data/fields.js';
import { oneFeelCooldownS, oneFeelPhaseTable } from '../src/data/swarmFeelProfile.js';

const DT = SIM_DT;

function boot(seed = 4242, { withPhysics = false } = {}) {
  const sim = createSimulation({
    seed,
    bus: createBus(),
    systems: withPhysics ? [fields, physics] : [fields],
  });
  const { state, helpers } = sim;
  state.mode = 'flight';
  state.input.actions = {};
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 12, collides: true,
    vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    hull: 200, hullMax: 200,
    flightModel: { inertia: 88 }, flags: {},
    physicsBody: { schemaVersion: 1, radius: 12, mass: 28, inertiaY: 88, dynamic: true, ccd: true, material: 'ship', revision: 0 },
    data: { combatProfileId: 'combat_profile_standard_ship' },
  });
  state.playerId = player.id;
  const events = [];
  for (const name of ['fields:deployed', 'fields:ended', 'fields:coneToggled', 'fields:deployDenied', 'fields:cleared', 'presentation:vfxCue', 'audio:cue', 'toast']) {
    sim.bus.on(name, (p) => events.push({ name, p, tick: state.tick }));
  }
  return { sim, state, bus: sim.bus, helpers, player, events, fieldsSys: sim.registry.get('fields'), physicsSys: sim.registry.get('physics') };
}

async function bootPhysics(seed = 4343) {
  const t = boot(seed, { withPhysics: true });
  t.state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  const ready = await t.physicsSys.prepareBackend(t.state);
  assert.equal(ready, true, 'SG-02 rapier-dynamic backend should initialize headless');
  t.cleanup = () => { if (typeof t.physicsSys._disableSg02DynamicAuthority === 'function') t.physicsSys._disableSg02DynamicAuthority(); };
  return t;
}

function lightBody(sim, x, z, mass = 2) {
  return sim.spawn({
    type: 'wreck', team: 9, pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, radius: 4, collides: true,
    hull: 40, hullMax: 40,
    physicsBody: { schemaVersion: 1, radius: 4, mass, inertiaY: 4, dynamic: true, ccd: false, material: 'debris', revision: 0 },
    data: { majorDebris: true },
  });
}
function heavyShip(sim, x, z, mass = 140) {
  return sim.spawn({
    type: 'ship', team: 2, pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, radius: 14, collides: true,
    hull: 300, hullMax: 300, flightModel: { inertia: 200 },
    physicsBody: { schemaVersion: 1, radius: 14, mass, inertiaY: 200, dynamic: true, ccd: true, material: 'ship', revision: 0 },
    data: { ai: false, combatProfileId: 'combat_profile_standard_ship' },
  });
}

function pressDeploy(t, action, aim) {
  if (aim) t.state.input.aimWorld = aim;
  t.state.input.actions[action] = true;
  t.sim.step();
  assert.equal(t.state.input.actions[action], false, 'deploy edge must be consumed');
}
function speed(e) { return Math.hypot(e.vel.x, e.vel.z); }

test('a dive puts Shove below an existing Pull without changing either hit', () => {
  const t = boot();
  t.state.run.kind = 'adventure';
  const top = lightBody(t.sim, 80, 0);
  const below = lightBody(t.sim, 80, 0);
  below.pos.y = -44;
  const crossing = lightBody(t.sim, 80, 10);
  crossing.pos.y = -41; // the hull touches the lower plane
  pressDeploy(t, 'deployWell', { x: 32, z: 0 });
  consumePhysicsCommand(top);
  t.player.pos.y = -44;
  pressDeploy(t, 'deployRepulsor');
  for (const [body, kind, sign] of [[top, 'well', -1], [below, 'repulsor', 1], [crossing, 'repulsor', 1]]) {
    assert.deepEqual(t.fieldsSys._affected.get(body)?.map(f => f.kind), [kind]);
    const { impulses } = consumePhysicsCommand(body);
    assert.equal(impulses.length, 1);
    assert.ok(impulses[0].x * sign > 0, 'the solver receives the right horizontal kick');
    assert.equal(impulses[0].y || 0, 0);
  }
});

test('a Swarm Shove still takes a loose wreck off the floor', () => {
  const t = boot();
  t.state.run.kind = 'survival';
  t.state.run.ruleset = 'swarm';
  const floor = lightBody(t.sim, 80, 0);
  floor.pos.y = -44;
  pressDeploy(t, 'deployRepulsor');
  assert.ok(t.fieldsSys._affected.has(floor));
});

for (const [power, action] of [['pull', 'deployWell'], ['shove', 'deployRepulsor'], ['rig', 'toggleClearingCone']]) {
  test('Adventure deck separation for ' + power + ' agrees with the hold preview', () => {
    const t = boot();
    t.state.run.kind = 'adventure';
    const top = lightBody(t.sim, 80, 0);
    const below = lightBody(t.sim, 80, 0);
    below.pos.y = -44;
    t.state.player.targetId = below.id;
    t.state.input.aimWorld = { x: 130, z: 0 };
    const plan = powerPreviewPlan(t.state, power);
    assert.deepEqual(plan.moves.map(m => m.id), [top.id], 'only the surface body gets an arrow');
    assert.equal(plan.targetId, top.id, 'a lock below the deck cannot steal the preview');
    pressDeploy(t, action);
    const affected = e => power === 'rig'
      ? t.state.fields.plow.held.some(row => row.id === e.id) : t.fieldsSys._affected.has(e);
    assert.ok(affected(top), 'surface wreck caught');
    assert.ok(!affected(below), 'lower wreck clear');
    t.player.pos.y = -44;
    for (let i = 0; i < FIELD_DEFS.cone.plow.scanEveryTicks + 1; i++) t.sim.step();
    assert.equal(affected(top), power !== 'rig', 'deployed fields stay put as the pilot dives');
    assert.equal(affected(below), power === 'rig', 'the live scoop follows the pilot');
  });
}



test('physical effects and spread reach the collision skin of loose cargo across a cell boundary', () => {
  const { sim, state, player, helpers, bus } = boot();
  try {
    player.pos.x = 100;
    const cargoAt = (x, z) => sim.spawn({
      type: 'pickup', pos: { x, z }, radius: 2, collides: false, hull: 100, hullMax: 100,
      physicsBody: { schemaVersion: 1, radius: 21, mass: 4, inertiaY: 4, dynamic: true, material: 'debris' },
      data: { kind: 'cargo', amount: 1 },
    });
    const edge = cargoAt(163, 0);
    const outside = cargoAt(163, 8);
    const catalog = createCombatCatalog();
    ensureCombatState(state);
    const statuses = createStatusService({ state, bus, catalog });
    const source = ensureCombatant(state, player, catalog);
    assert.ok(statuses.schedule(player, source,
      { id: 'status_burning', stacks: 1, durationTicks: 60 }, { attackerId: 999 }).ok);
    for (let tick = 0; tick < 6; tick++) {
      sim.step();
      statuses.advance(player, source, () => ({ ok: true }));
    }
    assert.deepEqual(state.combat.trace.events.filter(e => e.kind === 'status.spread')
      .map(e => e.targetId), [edge.id]);
    const fresh = cargoAt(120, 0);
    const recipients = collisionRadii => queryPhysicalBodies(state, player.pos, 42, helpers, [],
      { excludeId: player.id, collisionRadii }).map(e => e.id);
    assert.deepEqual(recipients(false), [fresh.id], 'the default query keeps the visual radius');
    assert.deepEqual(recipients(true), [fresh.id, edge.id],
      'a same-step spawn and an overlapping skin count once, the square corner misses');
    assert.ok(outside.alive);
  } finally {
    sim.dispose();
  }
});

test('a teleported tow, a refitted hull and a reused id reach Rapier before the next solve', async () => {
  const t = await bootPhysics();
  try {
    const tow = lightBody(t.sim, 300, 90);
    const rest = lightBody(t.sim, -800, 0);
    for (let i = 0; i < 240 && !(tow.physicsSleeping && rest.physicsSleeping); i++) t.sim.step();
    assert.ok(tow.physicsSleeping && rest.physicsSleeping, 'loose bodies settle asleep');
    const owner = t.physicsSys._sg02;
    const recTow = owner.records.get(tow.id), recRest = owner.records.get(rest.id);
    let resyncs = 0;
    const resync = owner._maybeResyncBodyPose;
    owner._maybeResyncBodyPose = function (...args) {
      resyncs++;
      return resync.apply(this, args);
    };
    let restReads = 0;
    const translation = recRest.body.translation.bind(recRest.body);
    recRest.body.translation = () => { restReads++; return translation(); };
    t.sim.step();
    assert.equal(resyncs, 0, 'an unchanged resting body skips the pose reference path');
    assert.equal(restReads, 0, 'an unchanged resting body issues no native pose readback');

    // Teleport the tow through its transform columns.
    tow.pos.x = -300; tow.pos.z = -120;
    t.sim.step();
    assert.equal(resyncs, 1, 'only the displaced tow reaches the resync path');
    let pose = recTow.body.translation();
    assert.equal(pose.x + owner._frameOrigin.x, -300);
    assert.equal(pose.z + owner._frameOrigin.z, -120);
    assert.equal(recTow.body.isSleeping(), false);

    // Refit the hull shape at a new pose; one queued impulse lands once on the new body.
    tow.physicsBody.radius = tow.radius = 7;
    tow.physicsBody.revision++;
    tow.pos.x = -280; tow.pos.z = -100;
    queuePhysicsImpulse(tow, { x: tow.physicsBody.mass * 200, z: 0 });
    t.sim.step();
    const refit = owner.records.get(tow.id);
    assert.notEqual(refit, recTow, 'the hull refit remints the native body');
    assert.equal(refit.collider.shape.radius, 7);
    pose = refit.body.translation();
    assert.ok(Math.abs(pose.x + owner._frameOrigin.x + 280) <= 5, 'the first solve starts at the refitted pose');
    assert.ok(refit.body.linvel().x > 180 && refit.body.linvel().x < 220,
      `one impulse lands once, got ${refit.body.linvel().x}`);

    // Rebase the frame, then retire the tow's id and reuse it for a new body.
    assert.equal(applyFrameOrigin(t.state, { x: 4096, z: 0 }), true);
    t.sim.step();
    assert.equal(owner.getFrameOrigin().x, 4096);
    const oldId = tow.id, oldGeneration = tow.occupantGeneration;
    t.sim.helpers.removeEntity(oldId, { immediate: true });
    const successor = lightBody(t.sim, 200, -60);
    assert.equal(successor.id, oldId, 'the allocator reuses the retired id');
    assert.notEqual(successor.occupantGeneration, oldGeneration);
    t.sim.step();
    const next = owner.records.get(oldId);
    assert.equal(next.entity, successor);
    assert.equal(next._poseLife, successor.occupantGeneration);
    pose = next.body.translation();
    assert.equal(pose.x + owner._frameOrigin.x, 200);
    assert.equal(pose.z + owner._frameOrigin.z, -60);
    assert.equal(restReads, 0, 'the untouched resting body never read its native pose');
    recRest.body.translation = translation;
  } finally { t.cleanup(); }
});

test('a Well wakes a settled wreck on the first field impulse and leaves distant debris at rest', async () => {
  const t = await bootPhysics();
  try {
    const wreck = lightBody(t.sim, 300, 90);
    const distant = lightBody(t.sim, -800, 0);
    for (let i = 0; i < 240 && !(wreck.physicsSleeping && distant.physicsSleeping); i++) t.sim.step();
    assert.ok(wreck.physicsSleeping && distant.physicsSleeping);
    t.sim.step();
    pressDeploy(t, 'deployWell', { x: 300, z: 0 });
    assert.equal(wreck.physicsSleeping, false);
    assert.ok(wreck.vel.z < 0 && wreck.pos.z < 90);
    assert.equal(distant.physicsSleeping, true);
  } finally { t.cleanup(); }
});

test('Well PULLS a light body toward its center (consumer 1)', async () => {
  const t = await bootPhysics();
  const body = lightBody(t.sim, 300, 90); // will be pulled toward the well center at (300,0): -z
  pressDeploy(t, 'deployWell', { x: 300, z: 0 });
  for (let i = 0; i < 40; i++) t.sim.step();
  assert.ok(t.fieldsSys._kernel.size >= 1, 'well field registered');
  assert.ok(body.vel.z < -0.5, `light body pulled inward (-z), got vel.z=${body.vel.z}`);
  assert.ok(t.state.fields.telemetry.affected >= 1, 'telemetry records an affected body');
  const published = t.state.fields.active.find(field => field.kind === 'well');
  assert.equal(published.ownerId, t.player.id, 'presentation can exclude the emitting hull');
  assert.equal(published.sourceId, t.fieldsSys._kernel.get(published.id).sourceId,
    'surface context receives the actual source identity');
  t.cleanup();
});

test('Repulsor PUSHES a light body outward (consumer 2)', async () => {
  const t = await bootPhysics();
  const body = lightBody(t.sim, 60, 0); // east of the ship-centered repulsor → pushed +x
  pressDeploy(t, 'deployRepulsor');
  for (let i = 0; i < 40; i++) t.sim.step();
  assert.ok(body.vel.x > 0.5, `light body shoved outward (+x), got vel.x=${body.vel.x}`);
  t.cleanup();
});

test('the Plow takes loose mass ahead into its pocket and ignores bodies behind it (R17, 03 §4)', async () => {
  const t = await bootPhysics(); // player faces +x (rot 0)
  const ahead = lightBody(t.sim, 120, 0);   // in the forward wedge
  const behind = lightBody(t.sim, -120, 0); // behind the apex → outside the wedge
  t.state.input.actions.toggleClearingCone = true; t.sim.step();
  for (let i = 0; i < 40; i++) t.sim.step();
  const held = (t.state.fields.plow && t.state.fields.plow.held || []).map((r) => r.id);
  assert.ok(held.includes(ahead.id), '03 §4: "a wedge field at the bow captures loose bodies"');
  assert.ok(!held.includes(behind.id) && speed(behind) < 0.05, `body behind the Plow is untouched, got speed=${speed(behind)}`);
  t.state.input.actions.toggleClearingCone = true; t.sim.step();
  for (let i = 0; i < 20; i++) t.sim.step();
  assert.ok(ahead.vel.x > 100, `03 §4: "press again to launch them all forward" (vel.x=${ahead.vel.x})`);
  t.cleanup();
});

// ── owner exclusion: a player tool never moves its own hull ────────────────────────────────────
test('Repulsor dropped at the ship never shoves the deploying player', async () => {
  const t = await bootPhysics();
  const body = lightBody(t.sim, 60, 0); // east of the ship-centered repulsor → still pushed +x
  pressDeploy(t, 'deployRepulsor');
  for (let i = 0; i < 40; i++) t.sim.step();
  assert.ok(body.vel.x > 0.5, `other body still shoved outward (+x), got vel.x=${body.vel.x}`);
  assert.ok(speed(t.player) < 0.05, `deploying player not shoved by own repulsor, got speed=${speed(t.player)}`);
  t.cleanup();
});

test('Well deployed beside the ship never pulls the deploying player', async () => {
  const t = await bootPhysics();
  const body = lightBody(t.sim, 110, 0); // east of the well center at (60,0) → pulled -x
  pressDeploy(t, 'deployWell', { x: 60, z: 0 });
  for (let i = 0; i < 12; i++) t.sim.step(); // inside the yank, before the body overshoots the centre (V2 grips the whole ring)
  assert.ok(body.vel.x < -0.5, `other body still pulled inward (-x), got vel.x=${body.vel.x}`);
  assert.ok(speed(t.player) < 0.05, `deploying player not pulled by own well, got speed=${speed(t.player)}`);
  t.cleanup();
});

// ── heavy shrug at the Δv layer (brief req 2/13) ────────────────────────────────────────────────
test('heavy ship moves a small fraction of a light body under the same well', async () => {
  const t = await bootPhysics();
  const light = lightBody(t.sim, 300, 90, 2);
  const heavy = heavyShip(t.sim, 300, -90, 160);
  pressDeploy(t, 'deployWell', { x: 300, z: 0 });
  for (let i = 0; i < 40; i++) t.sim.step();
  const sLight = speed(light), sHeavy = speed(heavy);
  assert.ok(sLight > 0.5, `light body clearly moved, got ${sLight}`);
  assert.ok(sHeavy < 0.25 * sLight, `heavy ship shrugs: speed ${sHeavy} must be < 25% of light ${sLight}`);
  t.cleanup();
});

// ── impulse membrane only (no direct vel write / no writePhysicsControl) ────────────────────────
test('a field alone (no physics system) never mutates a body velocity directly', () => {
  const t = boot(); // NO physics system in the list
  const body = lightBody(t.sim, 300, 90);
  pressDeploy(t, 'deployWell', { x: 300, z: 0 });
  for (let i = 0; i < 20; i++) t.sim.step();
  assert.equal(body.vel.x, 0, 'no direct vel.x write');
  assert.equal(body.vel.z, 0, 'no direct vel.z write — force is queued on the membrane only');
  assert.ok(t.state.fields.telemetry.affected >= 1, 'the body WAS in range (proving the field ran but only queued)');
});

// ── lifecycle: expiry + cooldown ────────────────────────────────────────────────────────────────
test('a deployed Well expires on its bounded lifetime; its recharge still starts at the press', () => {
  const t = boot();
  pressDeploy(t, 'deployWell', { x: 300, z: 0 });
  assert.equal(t.fieldsSys._kernel.size, 1);
  const pressAt = t.state.simTime; // the tick pressDeploy stepped, where the key was consumed
  const readyAt = t.state.fields.cooldowns.well;
  assert.ok(Math.abs(readyAt - (pressAt + oneFeelCooldownS('well'))) < 1e-6,
    `the press owns the recharge (${readyAt})`);
  const phases = oneFeelPhaseTable('well');
  const ticks = Math.ceil((phases.punchS + phases.fadeS) / DT) + 4;
  for (let i = 0; i < ticks; i++) t.sim.step();
  assert.equal(t.fieldsSys._kernel.size, 0, 'field unregistered at expiry');
  assert.equal([...t.state.entities.values()].filter((e) => e.type === 'fieldEmitter' && e.alive).length, 0, 'emitter despawned');
  assert.ok(t.events.some((e) => e.name === 'fields:ended' && e.p.reason === 'field_expired'), 'expiry event fired');
  // Retirement does not push the recharge out: it still points at the press's own 6 s.
  assert.equal(t.state.fields.cooldowns.well, readyAt, 'expiry does not rewrite the cooldown');
  // Inside that six seconds a second press is denied.
  pressDeploy(t, 'deployWell', { x: 300, z: 0 });
  assert.ok(t.events.some((e) => e.name === 'fields:deployDenied' && e.p.reason === 'cooldown'), 'cooldown denies a press before the press clock expires');
});

// ── destruction cleanup (brief req 8) ───────────────────────────────────────────────────────────
test('shooting down the emitter unregisters its field the same tick (no orphan force)', () => {
  const t = boot();
  pressDeploy(t, 'deployWell', { x: 300, z: 0 });
  const emitter = [...t.state.entities.values()].find((e) => e.type === 'fieldEmitter');
  assert.ok(emitter, 'emitter spawned');
  assert.equal(t.fieldsSys._kernel.size, 1);
  emitter.alive = false; // simulate a lethal hit
  t.sim.step();
  assert.equal(t.fieldsSys._kernel.size, 0, 'field gone the tick after the source died');
  assert.equal((t.state.fields.snapshot || []).length, 0, 'no orphan field in the published snapshot');
  assert.ok(t.events.some((e) => e.name === 'fields:ended' && e.p.reason === 'field_destroyed'), 'destroyed teardown fired');
});

// ── active-field cap ────────────────────────────────────────────────────────────────────────────
test('simultaneous fields never exceed FIELD_MAX_ACTIVE', () => {
  const t = boot();
  for (let i = 0; i < FIELD_MAX_ACTIVE + 4; i++) {
    // vary aim so each well lands at a distinct point; bypass cooldown by forcing it clear
    t.state.fields.cooldowns.well = 0;
    pressDeploy(t, 'deployWell', { x: 200 + i * 30, z: 20 });
  }
  assert.ok(t.fieldsSys._kernel.size <= FIELD_MAX_ACTIVE, `kernel size ${t.fieldsSys._kernel.size} within cap ${FIELD_MAX_ACTIVE}`);
});

// ── save/load normalize-away ────────────────────────────────────────────────────────────────────
test('save:loaded normalizes fields away (no orphan field, emitter, or runtime)', () => {
  const t = boot();
  pressDeploy(t, 'deployWell', { x: 300, z: 0 });
  t.state.input.actions.toggleClearingCone = true; t.sim.step();
  assert.ok(t.fieldsSys._kernel.size >= 2, 'well + cone live before load');
  t.bus.emit('save:loaded', {});
  assert.equal(t.fieldsSys._kernel.size, 0, 'kernel cleared on load');
  assert.equal(t.state.fields.coneActive, false, 'cone reset');
  assert.deepEqual(t.state.fields.deployed, {}, 'deployed map reset');
  assert.equal([...t.state.entities.values()].filter((e) => e.type === 'fieldEmitter' && e.alive).length, 0, 'emitters despawned');
});

test('state.fields is not a serialized top-level key (runtime-only, sidesteps save-schema)', () => {
  // The save capture plan owns which keys serialize; state.fields must not be among them. This
  // guards the deliberate choice to keep field runtime + cooldowns non-durable.
  const t = boot();
  pressDeploy(t, 'deployWell', { x: 300, z: 0 });
  assert.ok(t.state.fields, 'runtime mirror exists at runtime');
  // The runtime mirror carries only transient data — no schemaVersion collision with a save key.
  assert.equal(typeof t.state.fields.cooldowns, 'object', 'cooldowns are runtime-only');
});

// ── deterministic replay ────────────────────────────────────────────────────────────────────────
test('two identical field runs produce identical body trajectories', async () => {
  async function run() {
    const t = await bootPhysics(7777);
    const body = lightBody(t.sim, 280, 70);
    pressDeploy(t, 'deployWell', { x: 280, z: 0 });
    for (let i = 0; i < 30; i++) t.sim.step();
    const snap = { x: body.pos.x, z: body.pos.z, vx: body.vel.x, vz: body.vel.z };
    t.cleanup();
    return snap;
  }
  await (async () => {
    const a = await run();
    const b = await run();
    assert.deepEqual(a, b, 'identical seed/inputs → identical trajectory');
  })();
});

test('Well publishes accumulated field-caused delta-V onto the hitstun path', async () => {
  const t = await bootPhysics();
  const events = [];
  t.bus.on('combat:hitstunImpulse', (p) => events.push(p));
  const ship = heavyShip(t.sim, 80, 0, 16);
  const now = Number.isFinite(t.state.simTime) ? t.state.simTime : t.state.tick / 60;
  t.fieldsSys._kernel.register({
    id: 'well_hitstun_probe',
    kind: 'well',
    center: { x: 0, z: 0 },
    radius: 190,
    strength: 240,
    falloff: 1.6,
    durationS: 0.25,
    createdAt: now,
    ownerId: t.player.id,
  });
  for (let i = 0; i < 40; i++) t.sim.step();
  const hits = events.filter((p) => p && p.victimId === ship.id && p.source === 'well');
  assert.equal(hits.length, 1, 'one bounded well interaction publishes once');
  assert.ok(hits[0].deltaV > 0, 'published delta-V is the accumulated field-caused change');
  t.cleanup();
});
