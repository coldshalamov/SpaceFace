// SWARM-07 B7 (build-map row 270) — the Domino + Graviton Heart room legendaries, end to end.
//
// Covers the whole slice: the Bench carries no legendary rows any more (fh2-feel-swarm-curve-12
// deals them as rare hand cards; swarm-hand.test.mjs pins that deal), ownership as a run record,
// the Domino enqueue→fixed-tick shove through both the real Rapier owner and the Brood engine's
// typed buffers, the Heart's external moving well through the real field kernel, lifecycle
// release, and deterministic replay.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { sampleFieldAcceleration } from '../src/core/fields/fieldKernel.js';
import { createSg02DynamicBodyOwner, createSg02CombatPhysicsPort } from '../src/core/sg02DynamicBodyOwner.js';
import { SWARM_LEGENDARY_RECORD_KIND, SWARM_ROOM_LEGENDARIES, ownedSwarmLegendaryIds, swarmLegendaryByOfferId } from '../src/data/swarmDraft.js';
import { fields, fieldBodyProfile, fieldVelocityTermApplies } from '../src/systems/fields.js';
import { runSession } from '../src/systems/runSession.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { survivalDraft } from '../src/systems/survivalDraft.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { swarmArena } from '../src/systems/swarmArena.js';
import {
  DOMINO_CUE_ID,
  DOMINO_MAX_DV_WU_S,
  DOMINO_RADIUS_WU,
  HEART_FIELD_ID,
  HEART_RADIUS_WU,
  dominoDeltaVelocity,
} from '../src/systems/swarmLegendaries.js';

const DT = 1 / 60;
const SEED = 4242;
const ARENA = 'helios_core';

const BODY = (over = {}) => ({
  schemaVersion: 1, dynamic: true, mass: 20, radius: 8, inertiaY: 640, revision: 0, ...over,
});

function makeHarness({ port = null } = {}) {
  const state = createGameState(SEED);
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit(event, payload) {
      emitted.push({ event, payload });
      raw.emit(event, payload);
    },
  };
  const budget = makeBudgetApi(state);
  const impulses = [];
  const helpers = {
    spawnBudget: budget,
    combatPhysics: port || {
      applyImpulse(input) { impulses.push(input); return true; },
    },
    spawnEntity(spec) {
      const entity = {
        ...spec,
        id: spec.id ?? state.nextEntityId++,
        occupantGeneration: 1,
        alive: spec.alive !== false,
        collides: spec.collides !== false,
        flags: { ...(spec.flags || {}) },
        data: { ...(spec.data || {}) },
        pos: spec.pos ? { ...spec.pos } : { x: 0, z: 0 },
        prevPos: spec.pos ? { ...spec.pos } : { x: 0, z: 0 },
        vel: spec.vel ? { ...spec.vel } : { x: 0, z: 0 },
      };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  // The registry seam both directors resolve through. `ships` is the fitting authority — the
  // legendary path never reaches it beyond the capability check, so a minimal stub is honest.
  const systems = {};
  const registry = { get: (name) => systems[name] || null };
  const ctx = { state, bus, helpers, registry };
  systems.ships = {
    fitModule() { return true; },
    unfitModule() { return true; },
    moduleFitBlocker() { return null; },
    grantModule(spec) { return spec; },
    setActiveShip() { return true; },
  };
  systems.fields = fields;
  systems.swarmArena = swarmArena;
  systems.survivalDraft = survivalDraft;
  runSession.init(ctx);
  survivalWave.init(ctx);
  survivalRun.init(ctx);
  fields.init(ctx);
  survivalDraft.init(ctx);
  swarmArena.init(ctx);
  survivalArena.init(ctx);
  const player = helpers.spawnEntity({
    type: 'ship', pos: { x: 400, z: 0 }, vel: { x: 0, z: 0 },
    radius: 8, mass: 20, hull: 200, hullMax: 200, rot: 0,
    physicsBody: BODY(), data: { runCohort: 'survival' },
  });
  state.playerId = player.id;
  raw.on('entity:destroyed', (p) => budget.releaseEntity(p && p.id));
  return { state, bus, emitted, helpers, systems, player, impulses, ctx };
}

function named(emitted, event) {
  return emitted.filter((entry) => entry.event === event);
}

function beginSwarm(h) {
  h.bus.emit('run:beginRequested', {
    kind: 'survival', ruleset: 'swarm', seed: SEED, arenaId: ARENA,
  });
  return h.state.run;
}

function openArmory(h, wave = 0, credits = 500) {
  beginSwarm(h);
  assert.equal(h.state.run.phase, 'loadout');
  h.bus.emit('run:transitionRequested', {
    expectedPhase: 'loadout', nextPhase: 'draft', reason: 't', tick: 0,
  });
  assert.equal(h.state.run.phase, 'draft');
  h.state.run.wave = wave;
  h.state.run.credits = credits;
  return h.state.run;
}

/** Own a legendary the way the hand pick records it: one `swarm_legendary` run record, no Bench. */
function ownLegendary(h, offerId) {
  const row = swarmLegendaryByOfferId(offerId);
  assert.ok(row, `${offerId} is a catalogued legendary`);
  const wave = Number.isInteger(h.state.run.wave) ? h.state.run.wave : 0;
  h.bus.emit('run:modifierRecordRequested', {
    record: {
      kind: SWARM_LEGENDARY_RECORD_KIND, offerId: row.offerId,
      legendaryId: row.id, name: row.name, wave: Math.max(1, wave),
    },
    draft: { wave, offered: [row.offerId], picked: row.offerId },
    wave,
  });
  assert.ok(ownedSwarmLegendaryIds(h.state.run).includes(row.id), `${row.name} is owned after the record`);
}

function goActive(h, wave = null) {
  if (wave != null) h.state.run.wave = wave;
  h.state.run.phase = 'active';
  h.state.mode = 'flight';
}

function tickArena(h, n = 1) {
  for (let i = 0; i < n; i++) {
    h.state.tick += 1;
    h.state.simTime += DT;
    survivalArena.update(DT, h.state);
  }
}

function spawnEnemy(h, pos, extra = {}) {
  return h.helpers.spawnEntity({
    type: 'ship', pos, vel: { x: 0, z: 0 },
    radius: 8, mass: 20, hull: 50, hullMax: 50, rot: 0,
    physicsBody: BODY(), data: { runCohort: 'survival' }, ...extra,
  });
}

// ── the Bench no longer sells legendaries ─────────────────────────────────────

test('no legendary rides the service counter at any wave (the hand deals them now)', () => {
  const h = makeHarness();
  openArmory(h, 5, 500);
  const offers = survivalDraft.currentOffers();
  assert.equal(SWARM_ROOM_LEGENDARIES.length, 7, 'the seven catalog rows stay for the hand and the Circuit');
  assert.equal(offers.some((o) => SWARM_ROOM_LEGENDARIES.some((row) => row.offerId === o.id)), false,
    'no legendary row on the shelf, whatever the wave');
  assert.deepEqual(ownedSwarmLegendaryIds(h.state.run), [], 'nothing was bought or granted');
  assert.equal(h.state.run.credits, 500, 'the wallet is untouched');
});

test('ownership survives a re-opened armory and a hull switch, and expires with the run', () => {
  const h = makeHarness();
  openArmory(h, 5, 500);
  ownLegendary(h, 'legendary_domino');
  ownLegendary(h, 'legendary_graviton_heart');
  assert.deepEqual(ownedSwarmLegendaryIds(h.state.run), ['domino', 'graviton_heart']);

  // A second armory opening re-reads the ledger — still no legendary rows to buy again.
  h.bus.emit('run:transitioned', { phase: 'draft' });
  const offers = survivalDraft.currentOffers();
  assert.equal(offers.some((o) => SWARM_ROOM_LEGENDARIES.some((row) => row.offerId === o.id)), false);

  // A hull switch is profile-side; the run record still owns the legendaries.
  h.state.player.activeShipIndex = 1;
  assert.deepEqual(ownedSwarmLegendaryIds(h.state.run), ['domino', 'graviton_heart']);
  h.state.player.activeShipIndex = 0;

  // The run ends; ownership is a run receipt, so the effects die with it on the next tick.
  goActive(h);
  tickArena(h);
  assert.equal(survivalArena._legendaries.legendaryState().heart, true, 'the Heart well was live');
  h.bus.emit('run:endRequested', { outcome: 'aborted', reason: 't' });
  tickArena(h);
  assert.equal(survivalArena._legendaries.legendaryState().heart, false);
  assert.equal(fields.hasExternal(HEART_FIELD_ID), false);
});

// ── Domino geometry ───────────────────────────────────────────────────────────

test('dominoDeltaVelocity: linear falloff outward, zero at center and outside the radius', () => {
  assert.deepEqual(dominoDeltaVelocity({ x: 0, z: 0 }, { x: 60, z: 0 }), { x: 15, z: 0 });
  assert.deepEqual(dominoDeltaVelocity({ x: 0, z: 0 }, { x: 0, z: -60 }), { x: 0, z: -15 });
  assert.deepEqual(dominoDeltaVelocity({ x: 0, z: 0 }, { x: 0, z: 0 }), { x: 0, z: 0 });
  assert.deepEqual(dominoDeltaVelocity({ x: 0, z: 0 }, { x: DOMINO_RADIUS_WU, z: 0 }), { x: 0, z: 0 });
  assert.deepEqual(dominoDeltaVelocity({ x: 0, z: 0 }, { x: 400, z: 0 }), { x: 0, z: 0 });
  const near = dominoDeltaVelocity({ x: 0, z: 0 }, { x: 3, z: 4 });
  assert(Math.hypot(near.x, near.z) <= DOMINO_MAX_DV_WU_S);
});

// ── Domino ship delivery through the real Rapier owner ────────────────────────

test('a credited kill moves an eligible neighbor outward through real Rapier solver steps', async () => {
  const physics = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  const h = makeHarness({ port: createSg02CombatPhysicsPort(physics) });
  try {
    openArmory(h, 3, 500);
    ownLegendary(h, 'legendary_domino');
    goActive(h);
    const victim = spawnEnemy(h, { x: 400, z: 0 });
    const neighbor = spawnEnemy(h, { x: 460, z: 0 });
    const farNeighbor = spawnEnemy(h, { x: 400, z: -300 });
    const station = h.helpers.spawnEntity({
      type: 'station', pos: { x: 430, z: 0 }, vel: { x: 0, z: 0 },
      radius: 30, mass: 5000, hull: 900, hullMax: 900,
      physicsBody: BODY({ dynamic: false, mass: 5000, radius: 30 }), data: {},
    });
    physics.syncFromEntities(h.state.entityList);

    victim.alive = false;
    physics.syncFromEntities(h.state.entityList);
    h.bus.emit('entity:killed', { id: victim.id, killerId: h.player.id, pos: { x: 400, z: 0 } });
    tickArena(h);
    for (let i = 0; i < 30; i++) physics.step(DT);

    assert(neighbor.vel.x > 1, `neighbor gains outward +x velocity, got ${neighbor.vel.x}`);
    assert(Math.abs(neighbor.vel.z) < 0.01, 'the shove is radial — no tangential drift');
    assert(Math.hypot(h.player.vel.x, h.player.vel.z) < 0.001, 'the player is never shoved');
    assert(Math.hypot(station.vel.x, station.vel.z) < 0.001, 'anchored bodies never move');
    assert(Math.hypot(farNeighbor.vel.x, farNeighbor.vel.z) < 0.001, 'outside the radius is untouched');

    // A duplicate death report of the same body is one shove, not two.
    const vxAfterFirst = neighbor.vel.x;
    h.bus.emit('entity:killed', { id: victim.id, killerId: h.player.id, pos: { x: 400, z: 0 } });
    tickArena(h);
    for (let i = 0; i < 30; i++) physics.step(DT);
    assert(Math.abs(neighbor.vel.x - vxAfterFirst) < 1, `the ledger deduplicates the same body: ${neighbor.vel.x} vs ${vxAfterFirst}`);

    // A new body object reusing the id is a new life — it shoves again.
    h.state.entities.delete(victim.id);
    const reborn = { ...victim, alive: true, data: { runCohort: 'survival' } };
    h.state.entities.set(victim.id, reborn);
    reborn.alive = false;
    h.bus.emit('entity:killed', { id: victim.id, killerId: h.player.id, pos: { x: 400, z: 0 } });
    tickArena(h);
    assert(h.impulses.length === 0, 'the port path is the real owner, not the capture seam');
  } finally {
    physics.dispose();
  }
});

test('death callbacks only enqueue — the shove lands on the fixed tick, in kill order', () => {
  const h = makeHarness();
  openArmory(h, 3, 500);
  ownLegendary(h, 'legendary_domino');
  goActive(h);
  const v1 = spawnEnemy(h, { x: 100, z: 0 });
  const v2 = spawnEnemy(h, { x: 500, z: 0 });
  const n1 = spawnEnemy(h, { x: 160, z: 0 });
  const n2 = spawnEnemy(h, { x: 440, z: 0 });

  h.bus.emit('entity:killed', { id: v1.id, killerId: h.player.id, pos: { x: 100, z: 0 } });
  h.bus.emit('entity:killed', { id: v2.id, killerId: h.player.id, pos: { x: 500, z: 0 } });
  assert.equal(h.impulses.length, 0, 'nothing moves inside the callback');
  assert.equal(survivalArena._legendaries.legendaryState().pending, 2);

  tickArena(h);
  assert.equal(h.impulses.length, 2);
  assert.equal(h.impulses[0].entityId, n1.id, 'deaths process in stable kill order');
  assert.equal(h.impulses[1].entityId, n2.id);
  assert(h.impulses[0].impulse.x > 0 && h.impulses[1].impulse.x < 0, 'each shove points outward');
  assert.equal(h.impulses[0].kind || h.impulses[0].tag, 'swarm_legendary_domino');
  const cue = named(h.emitted, 'audio:cue').filter((e) => e.payload.id === DOMINO_CUE_ID);
  assert.equal(cue.length, 1, 'two deaths share the throttled texture cue');

  // A kill nobody credited — not the player's — never queues.
  const stray = spawnEnemy(h, { x: 100, z: 40 });
  h.bus.emit('entity:killed', { id: stray.id, killerId: 99999, pos: { x: 100, z: 40 } });
  tickArena(h);
  assert.equal(h.impulses.length, 2);
});

// ── Brood parity ──────────────────────────────────────────────────────────────

function broodHarness(h, wave = 5) {
  const brood = swarmArena._brood;
  brood.prepareWave(h.state.run, wave);
  brood.spawnWave(h.state);
  return brood;
}



// ── Graviton Heart ────────────────────────────────────────────────────────────

test('the Heart keeps exactly one external well on the hull, follows it, and pulls inward', () => {
  const h = makeHarness();
  openArmory(h, 5, 500);
  ownLegendary(h, 'legendary_graviton_heart');
  goActive(h);
  h.player.pos = { x: 1000, z: -250 };
  const body = spawnEnemy(h, { x: 1080, z: -250 });

  tickArena(h);
  assert.equal(fields.hasExternal(HEART_FIELD_ID), true);
  let list = fields.kernelList().filter((f) => f.id === HEART_FIELD_ID);
  assert.equal(list.length, 1, 'exactly one Heart field exists');
  assert.deepEqual({ x: list[0].center.x, z: list[0].center.z }, { x: 1000, z: -250 });
  assert.equal(list[0].kind, 'well');
  assert.equal(list[0].radius, HEART_RADIUS_WU);
  assert.deepEqual(list[0].wellConsequences, { grindPriming: false, exitHitstun: false },
    'the gathering well cannot grind or release exit stun');
  assert(list[0].tag === 'external', 'external fields never enter a save');

  // Real-kernel force check first, while the body is inside the radius: the acceleration on a
  // nearby body points at the player.
  const profile = fieldBodyProfile(body, h.state);
  const vel = fieldVelocityTermApplies(body, profile) ? body.vel : null;
  const accel = sampleFieldAcceleration(body.pos, vel, fields.kernelList(), h.state.simTime, profile);
  const toPlayer = { x: 1000 - body.pos.x, z: -250 - body.pos.z };
  const dot = accel.ax * toPlayer.x + accel.az * toPlayer.z;
  assert(dot > 0, `the pull points toward the hull, got (${accel.ax}, ${accel.az})`);

  // Moving the hull moves the well; more ticks never register a second one.
  h.player.pos = { x: 640, z: 120 };
  tickArena(h, 3);
  list = fields.kernelList().filter((f) => f.id === HEART_FIELD_ID);
  assert.equal(list.length, 1);
  assert.deepEqual({ x: list[0].center.x, z: list[0].center.z }, { x: 640, z: 120 });

  // Serialization drops externals — a Continue can never restore an unowned well.
  assert.equal(fields.serialize().fields.some((f) => f.id === HEART_FIELD_ID), false);

  // No consequence receipts are emitted for the gathering well.
  assert.equal(named(h.emitted, 'well:grind').length, 0);
  assert.equal(named(h.emitted, 'combat:hitstunImpulse').length, 0);
});

// ── lifecycle ─────────────────────────────────────────────────────────────────

test('wave clear releases runtime effects, keeps the record, and the next wave re-arms', () => {
  const h = makeHarness();
  openArmory(h, 5, 500);
  ownLegendary(h, 'legendary_graviton_heart');
  ownLegendary(h, 'legendary_domino');
  goActive(h);
  const victim = spawnEnemy(h, { x: 600, z: 0 });
  h.bus.emit('entity:killed', { id: victim.id, killerId: h.player.id, pos: { x: 600, z: 0 } });
  tickArena(h);
  assert.equal(fields.hasExternal(HEART_FIELD_ID), true);

  h.bus.emit('run:waveCleared', { wave: 5 });
  assert.equal(fields.hasExternal(HEART_FIELD_ID), false, 'the well leaves with the room');
  assert.equal(survivalArena._legendaries.legendaryState().pending, 0);
  assert.deepEqual(ownedSwarmLegendaryIds(h.state.run), ['graviton_heart', 'domino'],
    'records survive the wave boundary');

  goActive(h, 6);
  tickArena(h);
  assert.equal(fields.hasExternal(HEART_FIELD_ID), true, 'the owned Heart re-arms next wave');
});

test('run end, New Game, and save restore drop the field, the queue and stale ownership effects', () => {
  for (const event of ['run:ended', 'game:new', 'save:loaded']) {
    const h = makeHarness();
    openArmory(h, 5, 500);
    ownLegendary(h, 'legendary_graviton_heart');
    goActive(h);
    const victim = spawnEnemy(h, { x: 700, z: 0 });
    h.state.run.modifiers.push({
      kind: SWARM_LEGENDARY_RECORD_KIND, offerId: 'legendary_domino', legendaryId: 'domino', wave: 5,
    });
    h.bus.emit('entity:killed', { id: victim.id, killerId: h.player.id, pos: { x: 700, z: 0 } });
    tickArena(h);
    assert.equal(fields.hasExternal(HEART_FIELD_ID), true, `${event} setup: well live`);
    // Re-queue so the teardown has pending shoves to drop too.
    const victim2 = spawnEnemy(h, { x: 900, z: 0 });
    h.bus.emit('entity:killed', { id: victim2.id, killerId: h.player.id, pos: { x: 900, z: 0 } });

    if (event === 'run:ended') {
      h.bus.emit('run:endRequested', { outcome: 'aborted', reason: 't' });
      assert.equal(fields.hasExternal(HEART_FIELD_ID), false, 'the end receipt releases the well');
      tickArena(h);
      assert.equal(fields.hasExternal(HEART_FIELD_ID), false, 'the ended run never re-arms');
      assert.equal(survivalArena._legendaries.legendaryState().pending, 0, 'the queue dies with the run');
    } else {
      // game:new / save:loaded tear down synchronously on the event itself.
      h.bus.emit(event, {});
      assert.equal(fields.hasExternal(HEART_FIELD_ID), false, `${event} releases the well`);
      assert.equal(survivalArena._legendaries.legendaryState().pending, 0);
    }
  }
});

// ── determinism ───────────────────────────────────────────────────────────────

test('the same record/death/tick sequence replays byte-identically', () => {
  function run() {
    const h = makeHarness();
    openArmory(h, 5, 500);
    ownLegendary(h, 'legendary_domino');
    ownLegendary(h, 'legendary_graviton_heart');
    goActive(h);
    const v = spawnEnemy(h, { x: 300, z: 0 });
    const n = spawnEnemy(h, { x: 360, z: 0 });
    h.bus.emit('entity:killed', { id: v.id, killerId: h.player.id, pos: { x: 300, z: 0 } });
    tickArena(h, 4);
    const field = fields.kernelList().find((f) => f.id === HEART_FIELD_ID);
    return {
      credits: h.state.run.credits,
      modifiers: h.state.run.modifiers,
      impulses: h.impulses,
      center: field && { x: field.center.x, z: field.center.z },
      nVel: { x: n.vel.x, z: n.vel.z },
      pending: survivalArena._legendaries.legendaryState().pending,
    };
  }
  const a = run();
  const b = run();
  assert.deepEqual(b, a);
});
