// CX-018 Gaps 2 & 3 — sim proofs on the live combat, aftermathWrecks, masslineThrow,
// masslineImpacts, swarmJuice, and swarmChain systems.
import assert from 'node:assert/strict';
import test from 'node:test';
import { isThrowableRock } from '../src/systems/masslineThrow.js';
import { readFileSync } from 'node:fs';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createRunState } from '../src/core/runState.js';
import { COMBAT_FLAGS, MASSLINE2_FLAGS } from '../src/data/featureFlags.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { combat } from '../src/systems/combat.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { aftermathWrecks } from '../src/systems/aftermathWrecks.js';
import { masslineImpacts } from '../src/systems/masslineImpacts.js';
import { masslineThrow, isThrowArmPayload } from '../src/systems/masslineThrow.js';
import { swarmChain } from '../src/systems/swarmChain.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';
import { SURVIVAL_COHORT_TAG } from '../src/systems/waveMaterialization.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { chainCauseBadge } from '../src/ui/survivalHud.js';
import { swarmMultiKillWord } from '../src/data/swarmJuice.js';
import { feel } from '../src/render/feel.js';
import {
  BODY_IMPACT_COMPRESSION_CAP,
  BODY_IMPACT_COMPRESSION_TIERS,
  applyBodyImpactCompression,
  createBodyImpactCompressionBook,
  evaluateImpactCompression,
} from '../src/render/bodyImpactCompression.js';
import {
  SCRAP_ARRIVAL_CUE_ID,
  SCRAP_FLIGHT_CAP,
  SCRAP_FLIGHT_DURATION_S,
  SCRAP_FLIGHT_SOUND_CAP,
  SCRAP_FLIGHT_STAGGER_S,
  createScrapClearFlight,
} from '../src/render/scrapClearFlight.js';
import { syncHullHitFlash } from '../src/render/hullHitFlash.js';
import { createHitFlashBook, HIT_FLASH_S } from '../src/render/vfx/bodyHitRead.js';

const DT = 1 / 60;

function withMasslineFlags(fn) {
  const savedM = { ...MASSLINE2_FLAGS };
  const savedC = { ...COMBAT_FLAGS };
  Object.assign(MASSLINE2_FLAGS, { enabled: true, throw: true, impactDamage: true });
  Object.assign(COMBAT_FLAGS, { whipDamage: true });
  try {
    return fn();
  } finally {
    Object.assign(MASSLINE2_FLAGS, savedM);
    Object.assign(COMBAT_FLAGS, savedC);
  }
}

function makeSwarmRig() {
  const state = createGameState(1818);
  state.mode = 'flight';
  state.tick = 120;
  state.simTime = state.tick * DT;
  state.world = state.world || {};
  state.world.currentSectorId = 'arena_helios_core';
  state.entities.clear();
  state.entityList = [];
  state.spatialHash = null;

  const rawBus = createBus();
  const events = [];
  const bus = {
    on: rawBus.on.bind(rawBus),
    off: rawBus.off.bind(rawBus),
    once: rawBus.once.bind(rawBus),
    queue: rawBus.queue?.bind(rawBus),
    flush: rawBus.flush?.bind(rawBus),
    emit(name, payload) {
      events.push({ name, payload });
      return rawBus.emit(name, payload);
    },
  };

  const deferredJobs = [];
  const spawnEntity = (spec) => {
    const id = state.nextEntityId++;
    const ent = {
      id,
      type: spec.type || 'ship',
      alive: true,
      team: spec.team ?? 0,
      pos: { x: spec.pos?.x || 0, z: spec.pos?.z || 0 },
      vel: { x: spec.vel?.x || 0, z: spec.vel?.z || 0 },
      rot: spec.rot || 0,
      angVel: spec.angVel || 0,
      radius: spec.radius ?? 10,
      mass: spec.mass ?? 20,
      hull: spec.hull ?? 100,
      hullMax: spec.hullMax ?? spec.hull ?? 100,
      shield: spec.shield ?? 0,
      shieldMax: spec.shieldMax ?? spec.shield ?? 0,
      armor: spec.armor ?? 0,
      armorMax: spec.armorMax ?? spec.armor ?? 0,
      occupantGeneration: 1,
      flags: spec.flags ? { ...spec.flags } : {},
      data: spec.data ? { ...spec.data } : {},
    };
    state.entities.set(id, ent);
    state.entityList.push(ent);
    return ent;
  };

  const helpers = {
    spawnEntity,
    deferEntitySpawnJob(job) { deferredJobs.push(job); },
    drainDeferred() {
      while (deferredJobs.length) deferredJobs.shift()();
    },
  };

  const player = spawnEntity({
    type: 'ship',
    team: 0,
    pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
    radius: 12,
    mass: 40,
    hull: 400,
    hullMax: 400,
    data: { weapons: [], combat: {}, derived: {} },
  });
  state.playerId = player.id;
  state.player.tether = {
    active: false, targetId: null, attachmentId: null, strain: 0, load: 0, restLength: 0, phase: 'slack',
  };
  state.input = {
    actions: {},
    aimWorld: { x: 200, z: 0 },
    aimIntentActive: false,
    mouseNdc: { x: 0, y: 0 },
    pointerScreen: { x: 0, y: 0, active: false },
    autoFire: false,
  };

  state.run = createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed: 1818, arenaId: 'helios_core' });
  state.run.phase = 'active';
  state.run.wave = 1;
  noteSwarmPilotAction(state);

  const combatSys = Object.create(combat);
  const consequencesSys = Object.create(collisionConsequences);
  const wrecksSys = Object.create(aftermathWrecks);
  const impactsSys = Object.create(masslineImpacts);
  const throwSys = Object.create(masslineThrow);
  const chainSys = Object.create(swarmChain);
  const juiceSys = Object.create(swarmJuice);

  const attachments = {
    cut() {
      state.player.tether.active = false;
      state.player.tether.targetId = null;
      return { ok: true };
    },
  };
  const registry = {
    get(key) {
      if (key === 'combat') return combatSys;
      if (key === 'actions') return { kernel: { attachments } };
      return null;
    },
  };

  const ctx = { state, bus, helpers, registry };
  combatSys.init(ctx);
  consequencesSys.init(ctx);
  wrecksSys.init(ctx);
  impactsSys.init(ctx);
  throwSys.init(ctx);
  chainSys.init(ctx);
  juiceSys.init(ctx);

  const destroy = () => {
    combatSys.destroy?.();
    consequencesSys.destroy?.();
    wrecksSys.destroy?.();
    impactsSys.destroy?.();
    throwSys.destroy?.();
    chainSys.destroy?.();
    juiceSys.destroy?.();
  };

  return {
    state, bus, events, helpers, player, spawnEntity,
    combatSys, consequencesSys, wrecksSys, impactsSys, throwSys, chainSys, juiceSys, destroy,
  };
}

test('CX-018 Gap 2: gun-killed Wasp leaves a latchable, throwable hulk within 1 step that delivers crushing damage', () => withMasslineFlags(() => {
  const rig = makeSwarmRig();
  try {
    const wasp1 = rig.spawnEntity({
      type: 'ship',
      team: 1,
      pos: { x: 90, z: 0 },
      vel: { x: 0, z: 12 },
      radius: 9,
      mass: 18, // <= 70
      hull: 40,
      hullMax: 40,
      data: {
        shipClass: 'wasp',
        runCohort: SURVIVAL_COHORT_TAG,
        runWave: 1,
        ai: { archetype: 'swarmer' },
        combat: {},
      },
    });
    const wasp2 = rig.spawnEntity({
      type: 'ship',
      team: 1,
      pos: { x: 90, z: 160 },
      vel: { x: 0, z: 0 },
      radius: 9,
      mass: 18,
      hull: 100,
      hullMax: 100,
      data: {
        shipClass: 'wasp',
        runCohort: SURVIVAL_COHORT_TAG,
        runWave: 1,
        ai: { archetype: 'swarmer' },
        combat: {},
      },
    });

    // Kill Wasp #1 with gun fire.
    const gunPacket = scalarHitToDamagePacket({
      damage: 80,
      damageType: 'energy',
      pos: { x: wasp1.pos.x, z: wasp1.pos.z },
      source: { kind: 'weapon', weaponId: 'wpn_pulse_laser_s' },
    });
    rig.combatSys.ensureKernel().routeDamage({
      attackerId: rig.player.id,
      targetId: wasp1.id,
      packet: gunPacket,
      origin: { kind: 'weapon', weaponId: 'wpn_pulse_laser_s' },
    });
    assert.equal(wasp1.alive, false, 'Wasp #1 died to gunfire');

    // Step 1: drain deferred spawn lane (lifetimeSweep runs on the same/first step).
    rig.helpers.drainDeferred();
    const hulks = [...rig.state.entities.values()].filter(
      (e) => e.type === 'wreck' && e.alive !== false && e.data?.runCohort === SURVIVAL_COHORT_TAG && !e.data?.arenaShardOf,
    );
    assert.equal(hulks.length, 1, 'a gun-killed Wasp leaves one survival hulk within 1 step');
    const hulk = hulks[0];
    assert.ok(isThrowableRock(hulk), 'survival hulk is light enough to throw (mass, not a flag)');

    // Latch the hulk and verify masslineThrow offers an aimed throw solution.
    rig.state.player.tether = {
      active: true,
      targetId: hulk.id,
      attachmentId: 77,
      strain: 0.4,
      load: 0.5,
      restLength: 90,
      phase: 'loaded',
    };
    hulk.pos.x = 90;
    hulk.pos.z = 0;
    hulk.vel.x = 0;
    hulk.vel.z = 110; // >= 95 WU/s toward Wasp #2 at (90, 160)
    rig.state.player.targetId = wasp2.id;
    rig.state.input.aimWorld = { x: wasp2.pos.x, z: wasp2.pos.z };

    assert.equal(isThrowArmPayload(rig.state), true, 'latched survival hulk arms the aimed throw');
    rig.state.tick += 1;
    rig.state.simTime += DT;
    rig.impactsSys.update(DT, rig.state);
    rig.throwSys.update(DT, rig.state);

    const throwState = rig.state.massline2?.throw;
    assert.equal(throwState?.payloadId, hulk.id, 'masslineThrow tracks the latched hulk');
    assert.equal(throwState?.aimTargetId, wasp2.id, 'masslineThrow locks onto Wasp #2 as throw aim target');
    assert.equal(throwState?.solution?.valid, true, 'throw solution is offered for the latched hulk');

    // Release the hulk into Wasp #2 at >= 95 WU/s (crushing tier).
    rig.state.player.tether.active = false;
    rig.state.player.tether.targetId = null;
    hulk.mass = 24;
    hulk.vel.x = 0;
    hulk.vel.z = 120; // relSpeed = 120 >= 95 (crushing)
    rig.state.tick += 1;
    rig.state.simTime += DT;
    rig.impactsSys.update(DT, rig.state); // arms sling

    // Bring hulk into contact with Wasp #2.
    hulk.pos.x = wasp2.pos.x;
    hulk.pos.z = wasp2.pos.z - (hulk.radius + wasp2.radius - 0.5);
    rig.state.tick += 1;
    rig.state.simTime += DT;
    const hullBefore = wasp2.hull;
    rig.impactsSys.update(DT, rig.state);

    const whip = rig.events.find((e) => e.name === 'tether:whipImpact');
    assert.ok(whip, 'releasing the hulk into Wasp #2 produces tether:whipImpact');
    assert.equal(whip.payload.rating, 'crushing', 'impact at >= 95 WU/s is crushing');
    const whipDmg = rig.events.find((e) => e.name === 'combat:damage' && e.payload?.targetId === wasp2.id);
    assert.ok(whipDmg, 'Wasp #2 received a combat:damage receipt from the crushing hulk blow');
    const expectedRaw = Math.min(45, (hulk.mass * 120) / 1600);
    assert.ok(Math.abs(whipDmg.payload.rawTotal - expectedRaw) < 0.05,
      `expected crushing raw damage ~${expectedRaw}, got ${whipDmg.payload.rawTotal}`);
    assert.ok(wasp2.hull < hullBefore, 'Wasp #2 lost hull from the crushing throw');
  } finally {
    rig.destroy();
  }
}));

test('CX-018 Gap 3: one thrown body killing two Wasps inside 0.6 s announces Pile-up 2 and chains as Thrown', () => withMasslineFlags(() => {
  // R13-1: hull-on-hull whip kills are the collision owner's crumple verdict, so this rig runs
  // the consequence path for real (withMasslineFlags already restores every flag afterwards).
  COMBAT_FLAGS.weaponImpulseConsequences = true;
  const rig = makeSwarmRig();
  try {
    const ammo = rig.spawnEntity({
      type: 'ship',
      team: 1,
      pos: { x: 80, z: 0 },
      vel: { x: 0, z: 140 },
      radius: 10,
      mass: 40,
      hull: 100,
      hullMax: 100,
      data: { runCohort: SURVIVAL_COHORT_TAG, runWave: 1, ai: { archetype: 'swarmer' } },
    });
    const victim1 = rig.spawnEntity({
      type: 'ship',
      team: 1,
      pos: { x: 80, z: 40 },
      vel: { x: 0, z: 0 },
      radius: 9,
      mass: 16,
      hull: 2,
      hullMax: 40,
      data: { runCohort: SURVIVAL_COHORT_TAG, runWave: 1, ai: { archetype: 'swarmer' } },
    });
    const victim2 = rig.spawnEntity({
      type: 'ship',
      team: 1,
      pos: { x: 80, z: 75 },
      vel: { x: 0, z: 0 },
      radius: 9,
      mass: 16,
      hull: 2,
      hullMax: 40,
      data: { runCohort: SURVIVAL_COHORT_TAG, runWave: 1, ai: { archetype: 'swarmer' } },
    });

    // Latch and sling ammo so masslineImpacts owns both whip kills.
    rig.state.player.tether = {
      active: true, targetId: ammo.id, attachmentId: 88, strain: 0.5, load: 0.6, restLength: 80, phase: 'loaded',
    };
    rig.state.tick += 1;
    rig.state.simTime += DT;
    rig.impactsSys.update(DT, rig.state);

    rig.state.player.tether.active = false;
    rig.state.player.tether.targetId = null;
    rig.state.tick += 1;
    rig.state.simTime += DT;
    rig.impactsSys.update(DT, rig.state); // arms sling

    // Hit victim 1. R13-1: hull-on-hull is the collision owner's terrain-crumple verdict now,
    // not combat's small whip packet — physics publishes the receipt, the whip observer claims
    // the same overlap, and collisionConsequences pays the struck hull.
    const strike = (victim, closingSpeed) => {
      ammo.pos.z = victim.pos.z - (ammo.radius + victim.radius - 0.5);
      ammo.vel.z = closingSpeed;
      victim.vel.z = 0;
      rig.bus.emit('physics:impact', {
        consequenceKernelVersion: 1, backend: 'rapier-dynamic', tick: rig.state.tick,
        aId: ammo.id, bId: victim.id,
        dp: Math.min(ammo.mass, victim.mass) * Math.min(40, closingSpeed / 2),
        impulse: Math.min(ammo.mass, victim.mass) * Math.min(40, closingSpeed / 2),
        preSolveClosingSpeed: closingSpeed,
        pos: { x: victim.pos.x, z: victim.pos.z - victim.radius }, normal: { x: 0, z: 1 },
      });
      rig.impactsSys.update(DT, rig.state);
      rig.bus.flush();
    };
    rig.state.tick += 1;
    rig.state.simTime += DT;
    strike(victim1, 140);
    assert.equal(victim1.alive, false, 'victim 1 killed by thrown Wasp');

    // Hit victim 2 within 0.2 s (< 0.6 s window).
    rig.state.tick += 12;
    rig.state.simTime += 12 * DT;
    strike(victim2, 140);
    assert.equal(victim2.alive, false, 'victim 2 killed by the same thrown Wasp');

    const announces = rig.events.filter((e) => e.name === 'swarm:announce');
    const pileup = announces.find((e) => e.payload?.kind === 'pileup');
    assert.ok(pileup, `expected a pileup announcement, saw: ${JSON.stringify(announces.map((a) => a.payload))}`);
    assert.equal(pileup.payload.text, 'Pile-up 2');

    const chains = rig.events.filter((e) => e.name === 'swarm:chain');
    assert.equal(chains.length, 2, 'chain stepped for both kills');
    assert.equal(chains[0].payload.chain, 1);
    assert.equal(chains[1].payload.chain, 2, 'second same-family physics kill steps by +1');
    assert.equal(chainCauseBadge(chains[0].payload.cause, chains[0].payload.step), 'Thrown');
    assert.equal(chainCauseBadge(chains[1].payload.cause, chains[1].payload.step), 'Thrown');
  } finally {
    rig.destroy();
  }
}));

test('CX-018 Gap 3: ui-bench-overlays reads multi-kill word from swarmJuice.js (no hardcoded DOUBLE KILL)', () => {
  const src = readFileSync(new URL('../tools/ui-bench-overlays.js', import.meta.url), 'utf8');
  assert.equal(src.includes('DOUBLE KILL'), false, 'bench fixture must not hardcode DOUBLE KILL');
  assert.ok(src.includes('swarmMultiKillWord'), 'bench fixture reads multi-kill word from swarmJuice.js');
  assert.equal(swarmMultiKillWord(2), 'DOUBLE');
});

function makeMockMesh(rotY = 0, baseScale = 1) {
  let matrixUpdates = 0;
  const scale = {
    x: baseScale,
    y: baseScale,
    z: baseScale,
    set(x, y, z) { this.x = x; this.y = y; this.z = z; },
  };
  return {
    scale,
    rotation: { y: rotY },
    matrixAutoUpdate: false,
    updateMatrix() { matrixUpdates += 1; },
    get matrixUpdates() { return matrixUpdates; },
  };
}

test('CX-018 Gap 1: restrained metallic impact compression - glance=0, solid=8%, crushing=16%, reduced-motion half/no overshoot, cap 12 nearest, player >=2x mass', () => {
  // 1. Glance does nothing; solid peaks at 8%; crushing peaks at 16%.
  assert.equal(evaluateImpactCompression(BODY_IMPACT_COMPRESSION_TIERS.glance, 0.02, false).comp, 0);
  const solidPeak = evaluateImpactCompression(BODY_IMPACT_COMPRESSION_TIERS.solid, BODY_IMPACT_COMPRESSION_TIERS.solid.inS, false);
  const crushPeak = evaluateImpactCompression(BODY_IMPACT_COMPRESSION_TIERS.crushing, BODY_IMPACT_COMPRESSION_TIERS.crushing.inS, false);
  assert.ok(Math.abs(solidPeak.comp - 0.08) < 1e-6, `solid peak ${solidPeak.comp}`);
  assert.ok(Math.abs(crushPeak.comp - 0.16) < 1e-6, `crushing peak ${crushPeak.comp}`);
  assert.ok(crushPeak.comp > solidPeak.comp, 'crushing compresses harder than solid');

  // 2. Reduced motion halves compression and has strictly zero overshoot.
  const rmPeak = evaluateImpactCompression(BODY_IMPACT_COMPRESSION_TIERS.crushing, BODY_IMPACT_COMPRESSION_TIERS.crushing.inS, true);
  assert.ok(Math.abs(rmPeak.comp - 0.08) < 1e-6, 'reduced motion halves crushing peak');
  for (let ms = 0; ms <= 250; ms += 5) {
    const sample = evaluateImpactCompression(BODY_IMPACT_COMPRESSION_TIERS.crushing, ms / 1000, true);
    assert.ok(sample.comp >= 0, `reduced motion has zero overshoot at ${ms} ms (got ${sample.comp})`);
  }

  // 3. Cap 12 nearest bodies to player win.
  const entities = new Map();
  entities.set(1, { id: 1, pos: { x: 0, z: 0 }, mass: 40 });
  for (let i = 2; i <= 17; i++) {
    entities.set(i, { id: i, pos: { x: (i - 1) * 50, z: 0 }, mass: 20 });
  }
  const state = {
    mode: 'flight',
    playerId: 1,
    simTime: 10,
    settings: { video: { fov: 50, motionReduce: false }, accessibility: { flashReduce: false } },
    ui: { screenStack: [], docked: false },
    entities,
    render: {},
  };
  const book = createBodyImpactCompressionBook(BODY_IMPACT_COMPRESSION_CAP);
  // Record far bodies first, then near bodies — nearest 12 must win.
  for (let i = 17; i >= 2; i--) {
    book.record(i, 'crushing', { x: 1, z: 0 }, state, false);
  }
  assert.equal(book.size(), 12, 'at most 12 bodies compress at once');
  for (let i = 2; i <= 13; i++) assert.ok(book.get(i), `nearest body ${i} kept`);
  for (let i = 14; i <= 17; i++) assert.equal(book.get(i), null, `farther body ${i} evicted`);

  // 4. End-to-end through feel.js: whipImpact compresses struck body along world normal and restores base scale;
  //    player compresses only when struck by a body of >= 2x its mass.
  const bus = createBus();
  const host = Object.create(feel);
  host._injectStyle = () => {};
  host._mountVignette = () => {};
  host._ensureVignette = () => null;
  host._ensureHullCrit = () => null;
  host._updateSpeedLines = () => {};
  host._ensureEdge = () => null;
  host.init({ state, bus });

  try {
    // Light body hitting player (mass 60 < 2 * 40 = 80) -> no compression on player.
    entities.set(50, { id: 50, pos: { x: 20, z: 0 }, mass: 60 });
    bus.emit('physics:impact', { aId: 1, bId: 50, playerInvolved: true, preSolveClosingSpeed: 110, normal: { x: 1, z: 0 }, dp: 4000 });
    assert.equal(state.render.bodyImpactCompression.get(1), null, 'body < 2x player mass does not compress player');

    // Heavy body hitting player (mass 120 >= 2 * 40) -> player compresses.
    entities.set(51, { id: 51, pos: { x: 20, z: 0 }, mass: 120 });
    bus.emit('physics:impact', { aId: 1, bId: 51, playerInvolved: true, preSolveClosingSpeed: 110, normal: { x: 1, z: 0 }, dp: 8000 });
    assert.equal(state.render.bodyImpactCompression.get(1)?.tierName, 'crushing', 'body >= 2x player mass compresses player hull');

    // Glance whip impact -> no compression.
    bus.emit('tether:whipImpact', { targetId: 3, victimId: 4, rating: 'glance', normal: { x: 1, z: 0 } });
    assert.equal(state.render.bodyImpactCompression.get(4), null, 'glance does not compress');

    // Crushing whip impact on a hull rotated 90 deg around Y: world +X maps to local +Z -> sz compresses!
    bus.emit('tether:whipImpact', { targetId: 3, victimId: 5, rating: 'crushing', normal: { x: 1, z: 0 } });
    const mesh = makeMockMesh(Math.PI / 2, 2.0);
    // Step to peak (~55 ms).
    host.frame(0.055, state, 0.055);
    applyBodyImpactCompression(5, mesh, state.render.bodyImpactCompression);
    assert.ok(mesh.scale.z < 2.0 * 0.93, `local Z compressed along world +X normal: ${mesh.scale.z}`);
    assert.ok(mesh.scale.x > 2.0 * 1.02, `local X braced perpendicular to normal: ${mesh.scale.x}`);

    // Drain past 220 ms total -> mesh restores exact base scale (2, 2, 2).
    host.frame(0.25, state, 0.25);
    applyBodyImpactCompression(5, mesh, state.render.bodyImpactCompression);
    assert.ok(Math.abs(mesh.scale.x - 2.0) < 1e-6);
    assert.ok(Math.abs(mesh.scale.y - 2.0) < 1e-6);
    assert.ok(Math.abs(mesh.scale.z - 2.0) < 1e-6);
  } finally {
    host.destroy();
  }
});

test('CX-018 Gap 4: round-clear scrap vacuum flies up to 40 nearest ghosts on 0.45 s ease-in staggered over 0.25 s with <= 12 rising ticks', () => {
  const flight = createScrapClearFlight();
  const bus = createBus();
  const cues = [];
  bus.on('audio:cue', (p) => cues.push(p));

  // Spawn 55 chips at varying distances from player at (0, 0), plus 1 already scooped.
  flight.noteCollected(999);
  const chips = [{ entityId: 999, x: 5, y: 0, z: 0, rx: 0, ry: 0, rz: 0, scale: 2.2 }];
  for (let i = 1; i <= 55; i++) {
    chips.push({ entityId: 100 + i, x: (56 - i) * 15, y: 0, z: 0, rx: 0, ry: 0, rz: 0, scale: 2.2 });
  }
  const taken = flight.beginWaveClearSweep(1, chips, { x: 0, y: 0, z: 0 });
  assert.equal(taken, SCRAP_FLIGHT_CAP, 'capped at 40 ghosts');
  assert.equal(flight.isClaimed(999), false, 'already scooped chip is excluded');

  // Nearest leaves first (delay 0), farthest of the 40 leaves at 0.25 s.
  const active = flight.ghosts();
  assert.equal(active[0].delayS, 0, 'nearest ghost leaves immediately');
  assert.ok(Math.abs(active[active.length - 1].delayS - SCRAP_FLIGHT_STAGGER_S) < 1e-6, 'farthest ghost leaves at 0.25 s');
  assert.ok(active[0].startX < active[active.length - 1].startX, 'ghosts ordered nearest first');

  // Mid-flight ease-in check: nearest chip has moved toward player (0, 0) but hasn't vanished in place.
  flight.step(0.225, { x: 0, y: 0, z: 0 }, bus, false);
  const midNearest = flight.ghosts()[0];
  assert.ok(midNearest.x < midNearest.startX && midNearest.x > 0, `nearest chip converging: ${midNearest.x} from ${midNearest.startX}`);

  // Step through completion (0.25 stagger + 0.45 duration = 0.70 s total).
  for (let i = 0; i < 60; i++) {
    flight.step(1 / 60, { x: 0, y: 0, z: 0 }, bus, false);
  }
  assert.equal(flight.activeCount(), 0, 'all ghosts finished within 0.70 s');
  assert.equal(cues.length, SCRAP_FLIGHT_SOUND_CAP, 'at most 12 pickup tick sounds played');
  for (let i = 0; i < cues.length; i++) {
    assert.equal(cues[i].id, SCRAP_ARRIVAL_CUE_ID);
    if (i > 0) assert.ok(cues[i].rate > cues[i - 1].rate, `arrival ${i} pitch rises (${cues[i - 1].rate} -> ${cues[i].rate})`);
  }
});

test('CX-018 Gap 4: an unmounted paid chip flies from its receipt and never claims a reused slot', () => {
  const flight = createScrapClearFlight();
  const pay = { paidReason: 'round_clear' };
  const chip = { entityId: 3, occupantGeneration: 12, x: 70, z: 10, scale: 2.2 };
  flight.noteCollected(chip.entityId);
  assert.equal(flight.beginWaveClearSweep(1, [chip], { x: 0, z: 0 }, pay), 1);
  assert.equal(flight.isClaimed(3, 12), true);
  assert.equal(flight.isClaimed(3, 13), false);
  assert.equal(flight.beginWaveClearSweep(1, [chip], { x: 0, z: 0 }, pay), 0);
  flight.step(0.2, { x: 0, z: 0 }, null, true);
  const [ghost] = flight.ghosts();
  assert.ok(ghost.x < chip.x && ghost.x > 0);
  assert.equal(ghost.y, 0, 'reduced motion suppresses the decorative arc');
  flight.clear();
  assert.equal(flight.activeCount(), 0);
  assert.equal(flight.isClaimed(3, 12), false);
});

test('CX-018 Gap 5: hud.js keeps shield blowout flicker without raising a duplicate Shield down announcement', () => {
  const hudSrc = readFileSync(new URL('../src/ui/hud.js', import.meta.url), 'utf8');
  const alertsSrc = readFileSync(new URL('../src/ui/alerts.js', import.meta.url), 'utf8');
  assert.equal(hudSrc.includes("text: 'Shield down — protect the hull'"), false, 'hud.js must not raise a duplicate shield-down announcement');
  assert.ok(hudSrc.includes('sf-hud--blowout'), 'hud.js retains the shield blowout flicker');
  assert.ok(alertsSrc.includes("text: 'Shield down — protect the hull'"), 'alerts.js owns the single shield-down announcement');
});

test('CX-018: hullHitFlash restores authored material even if a downstream wrapper cloned sfHitFlashClone, and Foundry tintBody skips flash clones', () => {
  const foundrySrc = readFileSync(new URL('../src/render/arenaSets/foundrySet.js', import.meta.url), 'utf8');
  assert.ok(foundrySrc.includes('sfHitFlashClone'), 'foundrySet.js tintBody must skip transient sfHitFlashClone materials');

  const makeMat = (r = 0, g = 0, b = 0) => {
    const mat = {
      transparent: false,
      blending: 1,
      emissiveIntensity: 1,
      emissive: { isColor: true, r, g, b, setRGB(nr, ng, nb) { this.r = nr; this.g = ng; this.b = nb; } },
      userData: {},
      clone() {
        const c = makeMat(this.emissive.r, this.emissive.g, this.emissive.b);
        c.emissiveIntensity = this.emissiveIntensity;
        c.userData = { ...this.userData };
        return c;
      },
    };
    return mat;
  };
  const origMat = makeMat(0, 0, 0);
  const childMesh = { isMesh: true, isInstancedMesh: false, isSkinnedMesh: false, material: origMat, userData: {} };
  const group = { traverse(fn) { fn(childMesh); } };
  const book = createHitFlashBook(8);

  book.noteHit(7, 1.0, 1.0);
  assert.ok(syncHullHitFlash(7, group, 1.0, false, book) > 0, 'flash activates on hit');
  assert.equal(childMesh.material.userData.sfHitFlashClone, true, 'hit-flash clone installed');
  assert.notEqual(childMesh.material, origMat);

  // Simulate an external wrapper cloning the active flash material (reproducing the Foundry bug).
  const wrappedClone = childMesh.material.clone();
  childMesh.material = wrappedClone;

  assert.equal(syncHullHitFlash(7, group, 1.0 + HIT_FLASH_S + 0.05, false, book), 0, 'flash expires after 2 frames');
  assert.equal(childMesh.material, origMat, 'swapOut restores original authored material even after wrapper clone');
  assert.equal(childMesh.material.emissive.r, 0, 'authored emissive stayed untouched');
});
