// Opening proof (FND-PLAY-ONE-OPENER): one rail, one voice.
//
// Drives the REAL onboarding system over the event bus on seed 47: staging is
// deterministic, the five-beat rail opens on the rope beat, and the swing the
// old rescue rail taught (latch the loose rock, reel tight, let go through
// the wreck) is now the rope beat's own DONE. The shove and grab situations
// folded into the raider and dock beats; their cast (scout, pod, beacon) is
// no longer staged at all. A lost lesson rock restages — retry, never a wall.

import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createDamageRouter } from '../src/combat/damage.js';
import { createCombatCatalog } from '../src/combat/runtime.js';
import { WEAPONS } from '../src/data/weapons.js';
import { buildWeaponDamagePacket } from '../src/systems/weapons.js';
import { makeEntity } from '../src/core/entity.js';
import { mulberry32 } from '../src/core/rng.js';
import {
  RESCUE_PROOF_SEED,
  makeRescueCastSpecs,
  rescueRangeRungId,
  rescueRockHitDerelict,
} from '../src/onboarding/rescueOpening.js';
import { BEATS, onboarding, taughtVerbLine } from '../src/systems/onboarding.js';
import { claimJumperSpec } from '../src/onboarding/claimJumper.js';
import { stubElement } from './helpers/onboardingElement.mjs';

// ── Minimal DOM stub: the system builds its status panel on the presentation route. ──────

globalThis.document = {
  getElementById: () => null,
  querySelector: () => null,
  head: stubElement(),
  body: stubElement(),
  documentElement: null,
  createElement: () => stubElement(),
};

// ── Harness (mirrors the production boot shape) ───────────────────────────────────────────
function makeState() {
  const player = makeEntity({
    type: 'ship',
    team: 0,
    pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
    radius: 8,
    data: {
      weapons: [{ defId: 'pulse_laser_s', _heat: 0, heatMax: 100 }],
      combat: {},
      ai: {},
    },
  });
  player.id = 1;
  return {
    meta: { seed: RESCUE_PROOF_SEED },
    simTime: 10,
    tick: 0,
    mode: 'flight',
    settings: { gameplay: { tutorialHints: true } },
    playerId: 1,
    player: { hints: {}, targetId: null },
    entities: new Map([[1, player]]),
    entityList: [player],
    nextEntityId: 10,
    nav: {},
    combat: { attachments: { byId: {} } },
    world: { activeSector: { stations: [], gates: [] } },
    story: { beatIndex: 0 },
  };
}

function bootOpening() {
  const bus = createBus();
  const state = makeState();
  const spawned = [];
  const helpers = {
    spawnEntity(spec) {
      const entity = makeEntity(spec);
      entity.id = state.nextEntityId++;
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      spawned.push(entity);
      return entity;
    },
    removeEntity(id) {
      const entity = state.entities.get(id);
      if (entity) entity.alive = false;
    },
  };
  const sys = Object.create(onboarding);
  sys.init({ state, bus, helpers, registry: null });
  return { bus, state, sys, helpers, spawned };
}

function launchDefaultRoute(h) {
  h.bus.emit('game:started', {});
  return h.state.onboarding;
}

function tick(h, dt = 0.25) {
  h.sys.update(dt, h.state);
}

function tutorialLines(h) {
  return (h.state.onboarding.tutorialLog || []).map((entry) => entry.text);
}

function castActor(h, slot) {
  const id = h.state.onboarding.openingCast[slot];
  return id == null ? null : h.state.entities.get(id);
}

// The live route into the rope beat's swing: the beat stages its rock, the
// first latch speaks the let-go line, a tight reel arms the release.
function reachSwing(h) {
  launchDefaultRoute(h);
  tick(h);
  const rockId = h.sys._derelictId;
  assert.ok(rockId != null, 'the rope beat stages its lesson rock');
  h.state.player.targetId = rockId;
  h.bus.emit('tether:latched', { targetId: rockId });
  assert.ok(h.state.onboarding.beatDoneAt.rope == null,
    'the latch alone no longer completes the beat — the swing folded in');
  h.bus.emit('tether:reel', { targetId: rockId, before: 80, after: 50 });
  tick(h);
  return rockId;
}

// ── Contract ──────────────────────────────────────────────────────────────────────────────
test('opening contract: one tableau, no second rail, swing rung kept for the Range', () => {
  const specs = makeRescueCastSpecs({ x: 0, z: 0 }, mulberry32(RESCUE_PROOF_SEED));
  assert.deepEqual(Object.keys(specs).sort(), ['asteroid', 'derelict', 'rock'],
    'the shove scout and grab pod/beacon are folded away, not staged');
  assert.equal(rescueRangeRungId('rope'), 'swing_do_not_pull', 'the rope beat owns the first drill rung');
  assert.equal(rescueRangeRungId('swing'), 'swing_do_not_pull', 'the retired verb name still resolves');
  assert.equal(rescueRangeRungId('raider'), null, 'no rung, no pointer: never a wrong lesson');
  assert.equal(rescueRangeRungId('shove'), null, 'the folded shove has no rung of its own');
  // The rail lines carry the live key glyph (FND-PLAY-ONE-OPENER call 5).
  const latchLine = BEATS.find((b) => b.key === 'rope').followups.find((f) => f.on === 'tether:latched').line;
  assert.equal(latchLine, 'Rope again — let go.');
  assert.equal(taughtVerbLine({ input: { promptDevice: 'kbm' }, settings: {} }, 'rope:tether:latched', latchLine),
    '[F] again — let go.');
});

test('the rail opens on the rope beat and the latch speaks the let-go glyph line', () => {
  const h = bootOpening();
  launchDefaultRoute(h);
  tick(h);
  assert.equal(BEATS[h.state.onboarding.currentBeat].key, 'rope', 'the rope beat opens the rail');
  assert.ok(h.state.onboarding.openingCast, 'the opening tableau is staged');
  const lines = tutorialLines(h);
  assert.ok(lines.length >= 1, 'the rope beat speaks');
  reachSwing(h);
  assert.ok(tutorialLines(h).some((t) => /again — let go\./.test(t)),
    'the latch followup names the let-go verb (the target-acquired bark may speak after it)');
});

test('staging is deterministic on the fixed seed and stages the folded tableau', () => {
  const first = makeRescueCastSpecs({ x: 0, z: 0 }, mulberry32(RESCUE_PROOF_SEED));
  const second = makeRescueCastSpecs({ x: 0, z: 0 }, mulberry32(RESCUE_PROOF_SEED));
  assert.deepEqual(first, second, 'same seed stages the same tableau');
  const other = makeRescueCastSpecs({ x: 0, z: 0 }, mulberry32(RESCUE_PROOF_SEED + 1));
  assert.notDeepEqual(first, other, 'the tableau is seeded, not static');

  const h = bootOpening();
  launchDefaultRoute(h);
  const cast = h.state.onboarding.openingCast;
  assert.deepEqual(Object.keys(cast).sort(), ['asteroid', 'derelict', 'rock']);
  for (const slot of Object.keys(cast)) {
    assert.ok(cast[slot] != null, `cast slot staged in play: ${slot}`);
  }
  const derelict = castActor(h, 'derelict');
  assert.equal(derelict.flags.invuln, true, 'the derelict stays invulnerable');
  assert.equal(derelict._invulnUntil, Infinity, 'spawn restamps derelict invuln');
  const rock = castActor(h, 'rock');
  assert.equal(rock.data.tetherPayload, true, 'the lesson rock is a towable dynamic body');
});

test('harness boots with a scenario payload never stage the tableau (golden-safe)', () => {
  const h = bootOpening();
  h.bus.emit('game:started', { source: 'sf-sim', scenario: '47a' });
  assert.equal(h.state.onboarding.openingCast, undefined, 'the slice harness keeps its own cast');
  assert.equal(h.state.entityList.length, 1, 'no tableau bodies enter the harness snapshot');
});

test('reel-tight release completes the rope beat and shakes scrap loose', () => {
  const h = bootOpening();
  const rockId = reachSwing(h);
  const pickupsBefore = h.spawned.filter((e) => e.type === 'pickup').length;
  h.bus.emit('tether:released', { targetId: rockId });
  tick(h);
  assert.ok(h.state.onboarding.beatDoneAt.rope != null, 'the folded swing completes the rope beat');
  assert.ok(h.spawned.filter((e) => e.type === 'pickup').length >= pickupsBefore + 2,
    'the vacuum shows itself: scrap shakes loose');
});

test('the first throw of the lesson rock completes the rope beat without a reel', () => {
  const h = bootOpening();
  launchDefaultRoute(h);
  tick(h);
  const rockId = h.sys._derelictId;
  h.bus.emit('tether:latched', { targetId: rockId });
  h.bus.emit('massline:throw', { payloadId: rockId });
  tick(h);
  assert.ok(h.state.onboarding.beatDoneAt.rope != null, 'the throw is the lesson (OPENING-1b, folded)');
});

test('a released rock crossing the wreck at speed completes the rope beat', () => {
  const h = bootOpening();
  const rockId = reachSwing(h);
  const rock = castActor(h, 'rock');
  const derelict = castActor(h, 'derelict');
  assert.ok(rock && derelict, 'the swing needs its rock and its wreck');
  rock.pos.x = derelict.pos.x + 20;
  rock.pos.z = derelict.pos.z;
  rock.vel.x = -30;
  rock.vel.z = 0;
  assert.ok(rescueRockHitDerelict(rock, derelict), 'the proof setup is a genuine hit');
  tick(h);
  assert.ok(h.state.onboarding.beatDoneAt.rope != null, 'the crossing completes the beat');
});

test('a destroyed lesson rock restages and the beat retries without a wall', () => {
  const h = bootOpening();
  const rockId = reachSwing(h);
  h.helpers.removeEntity(rockId); // the body is actually gone, as a kill leaves it
  h.bus.emit('entity:killed', { id: rockId, killerId: 999, type: 'asteroid' });
  tick(h);
  tick(h);
  assert.equal(h.state.onboarding.beatDoneAt.rope, undefined, 'destruction does not complete the beat');
  const freshRock = castActor(h, 'rock');
  assert.ok(freshRock && freshRock.id !== rockId, 'a fresh rock is staged for the retry');
  // Finish the swing after the loss: the retried rock completes the beat.
  h.state.player.targetId = freshRock.id;
  h.bus.emit('tether:latched', { targetId: freshRock.id });
  h.bus.emit('tether:reel', { targetId: freshRock.id, before: 80, after: 50 });
  h.bus.emit('tether:released', { targetId: freshRock.id });
  tick(h);
  assert.ok(h.state.onboarding.beatDoneAt.rope != null, 'the retried swing completes');
});

test('a replacement rock leaves the parked ship room to fly', () => {
  // Seed 4242, sim host: a station bus knocks the first rock away while the pilot sits 88 from the
  // wreck. The replacement came down on the hull and threw the idle ship off at about 100 a second,
  // because the straight seat was 90 from the wreck whatever the ship's distance.
  // Boot run 52984481063 (W held three minutes against this rock) is not explained by this: in the
  // same host W always flew clear of the rock.
  const h = bootOpening();
  launchDefaultRoute(h);
  tick(h);
  const ship = h.state.entities.get(1);
  const wreck = castActor(h, 'derelict');
  const out = Math.atan2(ship.pos.z - wreck.pos.z, ship.pos.x - wreck.pos.x);
  for (const range of [40, 75, 90, 105, 125, 160, 240]) {
    for (const nose of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const rock = castActor(h, 'rock');
      ship.pos.x = wreck.pos.x + Math.cos(out) * range;
      ship.pos.z = wreck.pos.z + Math.sin(out) * range;
      ship.rot = nose;
      h.helpers.removeEntity(rock.id);
      tick(h);
      const fresh = castActor(h, 'rock');
      assert.ok(fresh && fresh !== rock && fresh.alive !== false, `${range}: the lost rock is replaced`);
      const gap = Math.hypot(fresh.pos.x - ship.pos.x, fresh.pos.z - ship.pos.z) - fresh.radius - ship.radius;
      assert.ok(gap >= 20, `${range} from the wreck, nose ${nose.toFixed(1)}: ${gap.toFixed(1)} of open space`);
      assert.ok(Math.hypot(fresh.pos.x - wreck.pos.x, fresh.pos.z - wreck.pos.z) <= 141,
        'the rock still stands beside the wreck it is swung at');
    }
  }
});

// ── The live gate ────────────────────────────────────────────────────────────────────────
// Production routeDamage + the Pulse Laser S packet against the staged lesson
// rock. Hits must land (not target_invulnerable) and the impulse port must
// raise speed by Δv = J/m — the identity, never an invented balance float.
const STARTER_GUN_ID = 'wpn_pulse_laser_s';

function starterPulseDef() {
  const def = WEAPONS.find((entry) => entry.id === STARTER_GUN_ID);
  assert.ok(def, 'the starter gun is still an authored weapon');
  return def;
}

function starterPulsePacket(pos = null) {
  const def = starterPulseDef();
  return buildWeaponDamagePacket({ defId: def.id }, def, def.dmg, def.damageType, pos);
}

function applyWeaponImpulse(entities) {
  return {
    applyImpulse(input) {
      const entity = entities.get(input.entityId);
      if (!entity || !entity.vel || !input.impulse) return false;
      const mass = Math.max(0.1, Number(entity.mass) || 1);
      entity.vel.x += (Number(input.impulse.x) || 0) / mass;
      entity.vel.z += (Number(input.impulse.z) || 0) / mass;
      return true;
    },
  };
}

function fireStarterAt(state, attackerId, targetId) {
  const router = createDamageRouter(
    {
      state,
      catalog: createCombatCatalog(),
      bus: { emit: () => {} },
      attachments: null,
      helpers: { combatPhysics: applyWeaponImpulse(state.entities) },
    },
    { schedule: () => {} },
  );
  const target = state.entities.get(targetId);
  return router({
    attackerId,
    targetId,
    packet: starterPulsePacket(target && target.pos ? { x: target.pos.x, z: target.pos.z } : null),
    origin: { kind: 'weapon', weaponId: STARTER_GUN_ID },
  });
}

test('LIVE GATE: the starter gun applies impulse to the raider-beat hull', () => {
  // The folded shove's hostile body is the raider beat's raider, staged by the
  // production claimJumperSpec the raid cast spawns from. Asteroids refuse
  // this packet (target_not_damageable); a hull does not.
  const raiderSpec = claimJumperSpec(false, { x: 120, z: 0 }, 0);
  assert.ok(raiderSpec, 'the raider beat still stages its hull spec');
  const raider = makeEntity(raiderSpec);
  raider.id = 2;
  assert.equal(!!raider.flags.invuln, false, 'the raider is hittable');

  const player = makeEntity({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 14, mass: 320 });
  player.id = 1;
  const state = {
    tick: 0,
    simTime: 100,
    playerId: 1,
    combat: { traces: [] },
    entities: new Map([[1, player], [2, raider]]),
    settings: { gameplay: { difficulty: 'veteran' } },
  };

  const magnitude = starterPulsePacket().impulse.magnitude;
  assert.ok(magnitude > 0, 'the production builder carries an impulse identity');
  const expectedDeltaV = magnitude / raider.mass;

  const velBefore = { x: raider.vel.x, z: raider.vel.z };
  const oneHit = fireStarterAt(state, player.id, raider.id);
  assert.equal(oneHit.ok, true, `starter-gun packet is admitted (reason=${oneHit.reason})`);
  assert.notEqual(oneHit.reason, 'target_invulnerable');
  assert.equal(oneHit.impulseApplied, true, 'applyImpulse ran Δv = J/m');
  const appliedDeltaV = Math.hypot(raider.vel.x - velBefore.x, raider.vel.z - velBefore.z);
  assert.ok(Math.abs(appliedDeltaV - expectedDeltaV) < 1e-9,
    'one hit moves the raider by J/m, not an invented number');
});
