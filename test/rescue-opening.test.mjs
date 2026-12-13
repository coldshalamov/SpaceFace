// Rescue-opening proof (PQ-163.00): the tow-rig opening on a fixed seed.
//
// Drives the REAL onboarding system over the event bus on seed 47: staging is deterministic, the
// rail opens on the rope beat, and the swing (rock through the wreck) is the opening's one rescue
// verb, opened behind the rope beat (onboarding.js RESCUE_PREREQ_ROUTE). The funnel records
// complete/fail per beat; a failed swing restages its rock and retries without a wall. No invented
// percentages — the funnel events are the deliverable.
//
// The shove and grab verbs are no longer reached by the rail, but the staged scout is still a real
// body: the LIVE GATE below pins that the starter gun's production damage packet moves it by
// Δv = J/m (this file's applyImpulse port; production routes to SG-02's Rapier owner, which a node
// test cannot observe).
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createDamageRouter } from '../src/combat/damage.js';
import { createCombatCatalog } from '../src/combat/runtime.js';
import { WEAPONS } from '../src/data/weapons.js';
import { buildWeaponDamagePacket } from '../src/systems/weapons.js';
import { makeEntity } from '../src/core/entity.js';
import { mulberry32 } from '../src/core/rng.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { COMBAT_FLAGS } from '../src/data/featureFlags.js';
import {
  RESCUE_BEATS,
  RESCUE_ORDER,
  RESCUE_PROOF_SEED,
  RESCUE_SHOVE_PROOF_SPEED_WU,
  freshRescueState,
  makeRescueCastSpecs,
  rescueBeatLine,
  rescueRangeRungId,
  rescueRockHitDerelict,
} from '../src/onboarding/rescueOpening.js';
import { RESCUE_BEAT_LINES } from '../src/ui/hudAttention.js';
import { resolveRescueEntryRung } from '../src/ui/screens/range.js';
import { BEATS, onboarding } from '../src/systems/onboarding.js';

// ── Minimal DOM stub: the system builds its status panel on the presentation route. ──────
function stubElement() {
  return {
    children: [],
    style: {},
    dataset: {},
    textContent: '',
    innerHTML: '',
    classList: {
      contains: () => false,
      add: () => {},
      remove: () => {},
      toggle: () => {},
    },
    appendChild() {},
    prepend() {},
    remove() {},
    setAttribute() {},
    getAttribute: () => null,
    hasAttribute: () => false,
    removeAttribute() {},
    addEventListener() {},
    removeEventListener() {},
    querySelector: () => null,
    getBoundingClientRect: () => ({ width: 100, height: 20 }),
  };
}

globalThis.document = {
  getElementById: () => null,
  querySelector: () => null,
  head: stubElement(),
  body: stubElement(),
  documentElement: null,
  createElement: () => stubElement(),
};

// ── Harness (mirrors flight-drill-onboarding.test.mjs) ────────────────────────────────────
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

function bootRescue() {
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
  const seen = { rescue: [], shove: [], toast: 0 };
  bus.on('rescue:started', (p) => seen.rescue.push({ event: 'rescue:started', ...p }));
  bus.on('rescue:beat', (p) => seen.rescue.push({ event: 'rescue:beat', ...p }));
  bus.on('rescue:complete', (p) => seen.rescue.push({ event: 'rescue:complete', ...p }));
  bus.on('combat:shove', (p) => seen.shove.push(p));
  bus.on('toast', () => { seen.toast += 1; });
  sys.init({ state, bus, helpers, registry: null });
  return { bus, state, sys, helpers, spawned, seen };
}

function launchDefaultRoute(h) {
  h.bus.emit('game:started', {});
  return h.state.onboarding;
}

function tick(h, dt = 0.25) {
  h.sys.update(dt, h.state);
}

function advanceTime(h, seconds = 5) {
  h.state.simTime += seconds;
}

function tutorialLines(h) {
  return (h.state.onboarding.tutorialLog || []).map((entry) => entry.text);
}

function rescueActor(h, slot) {
  const id = h.state.onboarding.rescue.ids[slot];
  return id == null ? null : h.state.entities.get(id);
}

// The leftover starter gun the leftover New Game loadout fits (src/data/newGameDefaults.js).
const STARTER_GUN_ID = 'wpn_pulse_laser_s';

// The leftover packet the leftover live route emits: built by leftover production
// `buildWeaponDamagePacket` from the leftover authored `wpn_pulse_laser_s` def, not written by
// hand here. Production derives leftover magnitude as `impulsePerHit * (damage / authoredDmg)`,
// so a leftover hand-written 84 only matches a leftover FULL-strength hit; letting the builder
// compute it keeps the leftover force identity a leftover derivation instead of a leftover claim.
// Must be called with `weaponImpulseConsequences` ON — the builder reads the flag and strips the
// leftover impulse identity when it is off.
function starterPulseDef() {
  const def = WEAPONS.find((entry) => entry.id === STARTER_GUN_ID);
  assert.ok(def, 'the leftover starter gun is still an authored weapon');
  return def;
}

function starterPulsePacket(pos = null) {
  const def = starterPulseDef();
  return buildWeaponDamagePacket({ defId: def.id }, def, def.dmg, def.damageType, pos);
}

// Production Δv = J/m. The leftover harness has no Rapier port; this is the same
// leftover applyImpulse contract damage.js already calls, not a leftover force table.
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

function withWeaponImpulse(fn) {
  const previous = COMBAT_FLAGS.weaponImpulseConsequences;
  COMBAT_FLAGS.weaponImpulseConsequences = true;
  try {
    return fn();
  } finally {
    COMBAT_FLAGS.weaponImpulseConsequences = previous;
  }
}

function shoveScoutWithStarterGun(state, attacker, scout, shots = 4) {
  const results = [];
  withWeaponImpulse(() => {
    for (let shot = 0; shot < shots; shot++) {
      results.push(fireStarterAt(state, attacker.id, scout.id));
    }
  });
  return results;
}

// The live route to the swing: the rope beat stages its derelict, the first latch and release
// finish it, and after the silence gate the swing is the current lesson.
function reachSwing(h) {
  launchDefaultRoute(h);
  tick(h);
  const derelictId = h.sys._derelictId;
  assert.ok(derelictId != null, 'the rope beat stages its derelict');
  h.state.player.targetId = derelictId;
  h.bus.emit('tether:latched', { targetId: derelictId });
  h.bus.emit('tether:released', { targetId: derelictId });
  tick(h);
  assert.ok(h.state.onboarding.beatDoneAt.rope != null, 'the first latch and release finish the rope beat');
  advanceTime(h);
  tick(h);
  assert.equal(h.state.onboarding.rescue.current, 'swing', 'the swing opens behind the rope beat');
}

// Complete the swing the honest way the fiction demands: the released rock goes through the wreck.
function completeSwing(h) {
  const rock = rescueActor(h, 'rock');
  const derelict = rescueActor(h, 'derelict');
  assert.ok(rock && derelict, 'the swing needs its rock and its wreck');
  h.bus.emit('tether:latched', { targetId: rock.id });
  h.bus.emit('tether:reel', { targetId: rock.id, before: 80, after: 50 });
  h.bus.emit('tether:released', { targetId: rock.id });
  rock.pos.x = derelict.pos.x + 20;
  rock.pos.z = derelict.pos.z;
  rock.vel.x = -30;
  rock.vel.z = 0;
  assert.ok(rescueRockHitDerelict(rock, derelict), 'the proof setup is a genuine hit');
  tick(h);
}

// ── Contract ──────────────────────────────────────────────────────────────────────────────
test('rescue contract: three verbs in order, one line each, range-backed', () => {
  assert.deepEqual(RESCUE_ORDER, ['swing', 'shove', 'grab']);
  assert.deepEqual(RESCUE_BEATS.map((b) => b.key), RESCUE_ORDER);
  for (const key of RESCUE_ORDER) {
    const line = rescueBeatLine(key);
    assert.ok(line, `rescue beat needs its verb line: ${key}`);
    assert.equal(line, RESCUE_BEAT_LINES[key], 'copy is owned by hudAttention');
    assert.ok(line.trim().split(/\s+/).length <= 12, `rescue line too long: ${line}`);
    assert.doesNotMatch(line, /\b(?:Key[A-Z]|Arrow|LMB|RMB|Space|Shift|[WASDFG])\b/,
      `copy must not hard-code a physical binding: ${line}`);
  }
  assert.equal(rescueRangeRungId('swing'), 'swing_do_not_pull', 'the swing owns the first drill rung');
  assert.equal(rescueRangeRungId('shove'), null, 'no rung, no pointer: never a wrong lesson');
  assert.equal(rescueRangeRungId('grab'), null, 'no rung, no pointer: never a wrong lesson');
  // The Range entry helper lands a mid-rescue player on the swing drill, else rail top.
  assert.equal(resolveRescueEntryRung({ onboarding: { rescue: { current: 'swing' } } }), 2);
  assert.equal(resolveRescueEntryRung({ onboarding: { rescue: { current: 'shove' } } }), 0);
  assert.equal(resolveRescueEntryRung({ onboarding: null }), 0);
  // Fresh funnel state is plain JSON (save-safe).
  assert.deepEqual(JSON.parse(JSON.stringify(freshRescueState())), freshRescueState());
});

test('the rail opens on the rope beat and no rescue verb speaks before it is done', () => {
  const h = bootRescue();
  launchDefaultRoute(h);
  tick(h);
  assert.equal(BEATS[h.state.onboarding.currentBeat].key, 'rope', 'the rope beat opens the rail');
  const lines = tutorialLines(h);
  assert.ok(lines.length >= 1, 'the rope beat speaks');
  assert.equal(h.state.onboarding.rescue.current, null, 'no rescue verb is current before the rope beat is done');
  assert.ok(!lines.some((t) => t === rescueBeatLine('swing')), 'no rescue verb before its prereq');
});

test('staging is deterministic on the fixed seed and stages a towable tableau', () => {
  const first = makeRescueCastSpecs({ x: 0, z: 0 }, mulberry32(RESCUE_PROOF_SEED));
  const second = makeRescueCastSpecs({ x: 0, z: 0 }, mulberry32(RESCUE_PROOF_SEED));
  assert.deepEqual(first, second, 'same seed stages the same tableau');
  const other = makeRescueCastSpecs({ x: 0, z: 0 }, mulberry32(RESCUE_PROOF_SEED + 1));
  assert.notDeepEqual(first, other, 'the tableau is seeded, not static');

  const h = bootRescue();
  launchDefaultRoute(h);
  const ids = h.state.onboarding.rescue.ids;
  assert.deepEqual(Object.keys(ids).sort(), ['asteroid', 'beacon', 'derelict', 'pod', 'rock', 'scout']);
  for (const slot of Object.keys(ids)) {
    assert.ok(ids[slot] != null, `rescue slot staged in play: ${slot}`);
  }
  const scout = rescueActor(h, 'scout');
  assert.equal(!!scout.flags.invuln, false, 'the scout is a leftover lesson body, not invulnerable');
  assert.notEqual(scout._invulnUntil, Infinity, 'spawn must not restamp leftover scout invuln');
  // PQ-163.00 receipt leftover: hull 500 was a ~5x sponge overshoot (96 shots to kill) that
  // invited grinding on a body the beat never asks you to kill. The load-bearing property is
  // "a ~20-shot starter burst cannot kill the shove target" — a landed hit spends ~5.2 hull
  // (default difficulty), so 120 survives the ~105-hull burst. The upper bound keeps the
  // sponge from quietly regrowing; killing it (~24 deliberate shots) stays a restaged retry.
  assert.ok(scout.hull >= 120 && scout.hullMax >= 120, 'the shove body survives a 20-shot starter burst');
  assert.ok(scout.hull <= 200 && scout.hullMax <= 200, 'no sponge overshoot: the lesson body is not a 90-shot grind');
  assert.deepEqual(scout.data.weapons, [], 'the scout cannot shoot back');
  assert.equal(scout.data.ai.passive, true, 'the scout never acts tactically');
  assert.equal(scout.mass, 16, 'the scout is light enough for the starter gun to shove');
  assert.equal(scout.team, 1, 'the scout is not on the player team');
  const derelict = rescueActor(h, 'derelict');
  const beacon = rescueActor(h, 'beacon');
  assert.equal(derelict.flags.invuln, true, 'the derelict stays leftover invuln');
  assert.equal(derelict._invulnUntil, Infinity, 'spawn restamps leftover derelict invuln');
  assert.equal(beacon.flags.invuln, true, 'the beacon stays leftover invuln');
  assert.equal(beacon._invulnUntil, Infinity, 'spawn restamps leftover beacon invuln');
  const pod = rescueActor(h, 'pod');
  assert.equal(pod.data.tetherPayload, true, 'the pod is a towable payload');
  const started = h.seen.rescue.find((e) => e.event === 'rescue:started');
  assert.ok(started, 'the funnel opens with rescue:started');
  assert.deepEqual(started.beats, ['swing', 'shove', 'grab']);
});

test('craft and learner rock impacts leave the opening derelict in place', async () => {
  const h = bootRescue();
  launchDefaultRoute(h);
  const derelict = rescueActor(h, 'derelict');
  const rock = rescueActor(h, 'rock');
  const origin = derelict.pos.clone();
  const approach = origin.clone().sub(rock.pos).normalize();
  const traffic = makeEntity({
    type: 'ship',
    pos: { x: origin.x - 60 * approach.z, z: origin.z + 60 * approach.x },
    vel: { x: 100 * approach.z, z: -100 * approach.x },
    radius: 8,
    mass: 220,
  });
  traffic.id = 1000;
  rock.vel.copy(approach).multiplyScalar(120);

  const dt = 1 / 60;
  const physics = await createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: dt });
  try {
    physics.syncFromEntities([derelict, rock, traffic]);
    const impactors = new Set();
    for (let tick = 0; tick < 120; tick += 1) {
      physics.step(dt);
      for (const { aId, bId } of physics.drainContactImpacts()) {
        if (aId === derelict.id) impactors.add(bId);
        if (bId === derelict.id) impactors.add(aId);
      }
    }

    assert.ok(impactors.has(traffic.id), 'traffic can collide with the derelict');
    assert.ok(derelict.pos.distanceTo(origin) < 0.01, 'the target stays at its authored position');
    assert.ok(impactors.has(rock.id), 'the rock still strikes a solid throw target');
  } finally {
    physics.dispose();
  }
});

test('harness boots with a scenario payload never stage the rescue (golden-safe)', () => {
  const h = bootRescue();
  h.bus.emit('game:started', { source: 'sf-sim', scenario: '47a' });
  assert.equal(h.state.onboarding.rescue, undefined, 'the slice harness keeps its own cast');
  assert.equal(h.state.entityList.length, 1, 'no rescue bodies enter the harness snapshot');
  assert.deepEqual(h.seen.rescue, [], 'no funnel events on a harness boot');
});

test('the swing opens behind the rope beat, owns the marker, and the rock through the wreck completes it', () => {
  const h = bootRescue();
  reachSwing(h);
  const st = h.state;
  const latchLine = st.nav.waypoint.reason;
  assert.match(latchLine, /^Rope the loose rock/);
  assert.equal(tutorialLines(h).at(-1), latchLine, 'the tracker and the voice say the same line');
  assert.equal(st.nav.waypoint.markerId, 'rescue:swing');

  const pickupsBefore = h.spawned.filter((e) => e.type === 'pickup').length;
  completeSwing(h);
  assert.equal(st.onboarding.rescue.beats.swing.state, 'done');
  assert.equal(st.onboarding.rescue.current, null);
  assert.ok(h.spawned.filter((e) => e.type === 'pickup').length >= pickupsBefore + 2,
    'the vacuum shows itself: scrap shakes loose');
  const swingDone = h.seen.rescue.find((e) => e.event === 'rescue:beat' && e.beat === 'swing');
  assert.deepEqual({ beat: swingDone.beat, result: swingDone.result }, { beat: 'swing', result: 'complete' });
});

test('a failed swing records the beat, restages the rock, and retries without a wall', () => {
  const h = bootRescue();
  reachSwing(h);

  // The rock is destroyed mid-swing: fail, fresh rock, same verb still current.
  const rockId = h.state.onboarding.rescue.ids.rock;
  h.bus.emit('entity:killed', { id: rockId, killerId: 999, type: 'asteroid' });
  const fail = h.seen.rescue.find((e) => e.event === 'rescue:beat' && e.result === 'fail');
  assert.ok(fail, 'destruction records a fail');
  assert.equal(fail.beat, 'swing', 'the fail names its beat');
  assert.equal(h.state.onboarding.rescue.beats.swing.fails, 1);
  assert.equal(h.state.onboarding.rescue.current, 'swing', 'the beat retries: no wall');
  const freshRockId = h.state.onboarding.rescue.ids.rock;
  assert.ok(freshRockId != null && freshRockId !== rockId, 'a fresh rock is staged');
  assert.match(tutorialLines(h).at(-1), /^Rope the loose rock/, 'the retry re-speaks the latch');

  // Finish the swing after the fail: the funnel carries the fail count.
  completeSwing(h);
  const done = h.seen.rescue.find((e) => e.event === 'rescue:beat' && e.beat === 'swing' && e.result === 'complete');
  assert.ok(done, 'the retried swing completes');
  assert.equal(done.fails, 1);
});

// ── The live gate ────────────────────────────────────────────────────────────────────────
// Production routeDamage + leftover Pulse Laser S packet against the leftover staged scout.
// Hits must land (not leftover target_invulnerable) and leftover applyImpulse must raise
// leftover speed. Hull is leftover-high so twenty leftover shots do not kill the lesson body.
test('LIVE GATE: the starter gun applies impulse to the staged scout', () => {
  const specs = makeRescueCastSpecs({ x: 0, z: 0 }, mulberry32(RESCUE_PROOF_SEED));
  const scout = makeEntity(specs.scout);
  scout.id = 2;
  assert.equal(!!scout.flags.invuln, false, 'leftover scout is leftover hittable');
  assert.notEqual(scout._invulnUntil, Infinity);

  const derelict = makeEntity(specs.derelict);
  const beacon = makeEntity(specs.beacon);
  assert.equal(derelict.flags.invuln, true, 'leftover derelict stays leftover invuln');
  assert.equal(beacon.flags.invuln, true, 'leftover beacon stays leftover invuln');
  assert.equal(specs.beacon.physicsBody && specs.beacon.physicsBody.dynamic, false,
    'the exit ring is a fixed body — contact impulses cannot punt the finish line');
  assert.ok(
    (specs.beacon.physicsBody && specs.beacon.physicsBody.radius || specs.beacon.radius) + 8
      <= specs.beacon.radius,
    'the collider core is smaller than the delivery ring — a solid 60-radius body makes the pod delivery physically impossible',
  );

  const player = makeEntity({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 14, mass: 320 });
  player.id = 1;
  const state = {
    tick: 0,
    simTime: 100,
    playerId: 1,
    combat: { traces: [] },
    entities: new Map([[1, player], [2, scout]]),
    settings: { gameplay: { difficulty: 'veteran' } },
  };

  // The leftover packet is the leftover production one, so its leftover magnitude is whatever the
  // leftover authored def plus leftover resolveWeaponImpulseForHit produce for a leftover
  // full-strength hit. Pin the leftover IDENTITY (Δv = J/m against the leftover authored mass),
  // never a leftover balance float — catalog and difficulty multipliers own those.
  const magnitude = withWeaponImpulse(() => starterPulsePacket().impulse.magnitude);
  assert.ok(magnitude > 0, 'the leftover production builder carries a leftover impulse identity');
  const expectedDeltaV = magnitude / scout.mass;

  const hullBefore = scout.hull;
  const speedBefore = Math.hypot(scout.vel.x, scout.vel.z);
  const velBefore = { x: scout.vel.x, z: scout.vel.z };
  const oneHit = shoveScoutWithStarterGun(state, player, scout, 1);
  assert.equal(oneHit[0].ok, true, 'leftover starter-gun packet is leftover admitted');
  assert.notEqual(oneHit[0].reason, 'target_invulnerable');
  assert.equal(oneHit[0].impulseApplied, true, 'leftover applyImpulse ran leftover Δv = J/m');
  const appliedDeltaV = Math.hypot(scout.vel.x - velBefore.x, scout.vel.z - velBefore.z);
  assert.ok(Math.abs(appliedDeltaV - expectedDeltaV) < 1e-9,
    'one leftover hit moves the leftover scout by leftover J/m, not a leftover invented number');

  const hits = shoveScoutWithStarterGun(state, player, scout, 19);
  for (const result of hits) {
    assert.equal(result.ok, true, 'leftover starter-gun packet is leftover admitted');
    assert.notEqual(result.reason, 'target_invulnerable');
    assert.equal(result.impulseApplied, true, 'leftover applyImpulse ran leftover Δv = J/m');
  }
  const speedAfter = Math.hypot(scout.vel.x, scout.vel.z);
  assert.ok(speedAfter > speedBefore, 'twenty leftover starter hits raise leftover scout speed');
  assert.ok(speedAfter >= RESCUE_SHOVE_PROOF_SPEED_WU,
    'leftover gun impulse reaches leftover shove completion speed');
  assert.ok(scout.alive !== false && scout.hull > 0, 'leftover scout survives leftover twenty shots');
  assert.ok(scout.hull < hullBefore, 'leftover hits spend leftover hull; leftover invuln is gone');
});

// Removing the leftover scout's invuln made this leftover path reachable for the first time:
// the leftover rail teaches shooting one beat earlier and then marks the leftover scout, so a
// leftover player who reads "put the scout into the asteroid" as "kill it" can now destroy the
// leftover lesson body. `_onRescueKilled` has no leftover scout branch — the leftover catch is
// the 0.2 s leftover resolve tick, which sees no live actor and fails/restages. No leftover wall.
test('a kill before its beat never yanks the rail', () => {
  const h = bootRescue();
  launchDefaultRoute(h);
  const podId = h.state.onboarding.rescue.ids.pod;
  h.bus.emit('entity:killed', { id: podId, killerId: 999, type: 'payload' });
  assert.equal(h.state.onboarding.rescue.current, null, 'no beat is current yet, none starts early');
  assert.deepEqual(h.seen.rescue.filter((e) => e.result === 'fail'), [], 'no fail without an attempt');
  assert.ok(h.state.onboarding.rescue.ids.pod !== podId, 'the body is still restaged');
});
