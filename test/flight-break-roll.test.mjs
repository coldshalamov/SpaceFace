/**
 * FND-PLAY-BREAK-ROLL — one press (or two flicks of the stick) snaps the ship through a lateral roll
 * that breaks a guided missile's lock through the countermeasures lock-break path. A locked missile
 * misses after a roll and hits without one; the cooldown holds.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { hash32, mulberry32 } from '../src/core/rng.js';
import {
  BREAK_ROLL_TUNING, breakRollDistance, flightV3, stepBreakRoll, tryRushBreakDir,
} from '../src/systems/flightV3.js';
import { breakHomingLocks, countermeasures } from '../src/systems/countermeasures.js';
import { weapons } from '../src/systems/weapons.js';
import {
  SEEKER_TELL_JAWS_MEET_S, seekerTellClampJaws, seekerTellDangerTone, seekerTellLit, seekerTellUrgency,
} from '../src/render/seekerTell.js';
import { SWARM_FLIGHT_ACTIONS, SWARM_HELP_ROWS } from '../src/data/swarmControls.js';
import { BINDINGS } from '../src/ui/bindings.js';
import { GAMEPAD_DEFAULT_BINDINGS } from '../src/systems/gamepad.js';
import { GAMEPAD_REBINDABLE, GAMEPAD_REBIND_LABELS, REBINDABLE, REBIND_LABELS } from '../src/ui/screens/settings.js';
import { COMBAT_ACTIONS, FLIGHT_ACTIONS } from '../src/data/inputContexts.js';
import { combatVerbRecipe, playAuthoredVerbCue } from '../src/audio/combatVerbCues.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createGamepad } from '../src/systems/gamepad.js';
import { input } from '../src/systems/input.js';
import { resolveActionCodes } from '../src/data/inputBindingLabels.js';
import { createShipMicroMotionTracker } from '../src/render/shipMicroMotion.js';

const DT = 1 / 60;

function makeBus() {
  const events = [];
  const handlers = {};
  return {
    events,
    on(name, fn) { (handlers[name] || (handlers[name] = [])).push(fn); },
    emit(name, payload) {
      events.push({ name, payload });
      for (const fn of handlers[name] || []) fn(payload);
    },
  };
}

function boot() {
  // Player at the origin flying +X at 60 wu/s; an enemy missile ahead-right homes onto it.
  const player = {
    id: 1, type: 'ship', alive: true, team: 0,
    pos: { x: 0, z: 0 }, vel: { x: 60, z: 0 }, rot: 0, radius: 10,
    flags: {}, cap: 100,
    data: { fittings: [], weapons: [], combat: {}, derived: {} },
  };
  const shooter = {
    id: 2, type: 'ship', alive: true, team: 1,
    pos: { x: 500, z: 120 }, vel: { x: 0, z: 0 }, rot: Math.PI, radius: 9,
    data: {
      combat: { lockTarget: 1, lockProgress: 1, lockGeneration: 3, lockTargetGeneration: 0 },
      perceptionContacts: [
        { id: 1, kind: 'ship', visible: true, ageTicks: 0, targetGeneration: 0 },
        { kind: 'lock', id: 2 },
      ],
    },
  };
  const missile = {
    id: 20, type: 'projectile', alive: true, ownerId: 2, team: 1,
    pos: { x: 120, z: 26 }, vel: { x: -90, z: 0 }, rot: Math.PI, radius: 1.5,
    data: {
      kind: 'missile', ownerId: 2, targetId: 1, targetGeneration: 0,
      lockGeneration: 3, turnRate: 2.8, projSpeed: 110, fuelS: 0,
    },
  };
  const entities = new Map([[1, player], [2, shooter], [20, missile]]);
  const state = {
    mode: 'flight', playerId: 1, tick: 0, simTime: 0,
    rng: () => 0.5, meta: { seed: 7 },
    player: { targetId: null, tether: null },
    input: { turnIntent: 0, moveX: 0, moveZ: 0 },
    combat: { beams: [] },
    settings: { gameplay: { physicsBackend: 'rapier-dynamic' } },
    entities,
    entityList: [player, shooter, missile],
    entityIndex: {
      __spacefaceEntityIndexV1: true,
      ships: [player, shooter], weaponShips: [player, shooter], projectiles: [missile],
    },
  };
  const bus = makeBus();
  const helpers = {
    getEntity: (id) => state.entities.get(id),
    spawnEntity() { return null; },
    hash32, mulberry32,
  };
  const cm = Object.create(countermeasures);
  cm.init({ state, bus, helpers });
  const guns = Object.create(weapons);
  guns.init({ state, bus, helpers });
  return { state, bus, cm, guns, player, shooter, missile };
}

function integrate(ship, missile) {
  ship.pos.x += ship.vel.x * DT; ship.pos.z += ship.vel.z * DT;
  missile.pos.x += missile.vel.x * DT; missile.pos.z += missile.vel.z * DT;
}

function closestApproach(player, missile) {
  return Math.hypot(missile.pos.x - player.pos.x, missile.pos.z - player.pos.z);
}

test('a locked missile hits a ship that does not break', () => {
  const { state, cm, guns, player, missile } = boot();
  let minDist = Infinity;
  for (let i = 0; i < 60 * 6; i++) {
    state.tick++; state.simTime += DT;
    cm.update(DT, state);
    guns.update(DT, state);
    integrate(player, missile);
    minDist = Math.min(minDist, closestApproach(player, missile));
    if (minDist < player.radius + missile.radius) break;
  }
  assert.ok(minDist < player.radius + missile.radius,
    `guided missile should reach the hull without a break (closest ${minDist.toFixed(2)} wu)`);
  assert.equal(missile.data.targetId, 1, 'missile keeps its lock without a break');
});

test('one press breaks the lock and the missile sails past', () => {
  const { state, bus, cm, guns, player, missile } = boot();
  const dist = breakRollDistance(player);
  assert.equal(dist, 24, 'radius 10 -> 20 wide -> 1.2 hull widths = 24 wu, inside the 14..30 clamp');

  // input.js raises breakRight for the one tick of a press.
  const step = stepBreakRoll(player, { breakRight: true }, DT, state, { bus });
  assert.equal(step.started, true, 'the press starts the roll');
  assert.equal(step.dir, 1);
  assert.ok(bus.events.some((e) => e.name === 'ship:breakRoll' && e.payload.shipId === 1 && e.payload.dir === 1),
    'the break start is presented (roll pose + vapour)');

  const startZ = player.pos.z;
  let headingAtBreak = Math.atan2(missile.vel.z, missile.vel.x);
  let minDist = Infinity;
  let lockBrokenInWindow = false;
  let brokeAt = null;
  let relockedAt = null;
  let sawDumb = false;
  let velUnitAtClosest = null;
  let wasActive = true;
  let lateralAtRollEnd = null;
  for (let i = 0; i < 60 * 6; i++) {
    state.tick++; state.simTime += DT;
    const br = stepBreakRoll(player, { turnIntent: 0, moveX: 0 }, DT, state, { bus });
    if (wasActive && !br.active && lateralAtRollEnd == null) {
      lateralAtRollEnd = Math.abs(player.pos.z - startZ);
    }
    wasActive = br.active;
    if (br.impulse) {
      player.vel.x += br.impulse.x; player.vel.z += br.impulse.z;
    }
    if (br.lockBreakDue) {
      headingAtBreak = Math.atan2(missile.vel.z, missile.vel.x);
      if (breakHomingLocks(state, player, state.simTime) > 0) {
        lockBrokenInWindow = true;
        if (brokeAt == null) brokeAt = state.simTime;
      }
    }
    const wasTarget = missile.data.targetId;
    cm.update(DT, state);
    if (brokeAt != null && wasTarget == null && missile.data.targetId != null && relockedAt == null) {
      relockedAt = state.simTime;
    }
    if (brokeAt != null && missile.data.targetId == null) sawDumb = true;
    guns.update(DT, state);
    integrate(player, missile);
    const dNow = closestApproach(player, missile);
    if (dNow < minDist) {
      minDist = dNow;
      const sp = Math.hypot(missile.vel.x, missile.vel.z);
      velUnitAtClosest = sp > 0 ? { x: missile.vel.x / sp, z: missile.vel.z / sp } : null;
    }
  }
  assert.equal(lockBrokenInWindow, true, 'locks break during the middle window');
  assert.equal(sawDumb, true, 'the broken missile flies dumb after the break');
  // Spec: a broken round may re-lock only after the 0.6 s hold and only back inside the
  // 100-degree seeker cone. In this geometry any relock comes abeam as the round passes —
  // too late to turn back — so the player outcome is unchanged: it sails past the hull.
  assert.ok(relockedAt == null || relockedAt >= brokeAt + 0.59,
    `no re-lock inside the 0.6 s hold (broke ${brokeAt}, relocked ${relockedAt})`);
  assert.ok(minDist > player.radius + missile.radius + 2,
    `missile should sail past after the break (closest ${minDist.toFixed(2)} wu)`);
  // While dumb (through closest approach) the missile flies on along its last heading.
  const straightX = Math.cos(headingAtBreak), straightZ = Math.sin(headingAtBreak);
  assert.ok(velUnitAtClosest
    && Math.abs(velUnitAtClosest.x - straightX) < 0.05
    && Math.abs(velUnitAtClosest.z - straightZ) < 0.05,
    'a broken missile keeps its last heading through the pass');
  // The ship displaced about 1.2 hull widths sideways and kept its forward speed.
  // (Measured at roll end: the test integrates no flight governor afterward, so the small
  // residual lateral drift of the bare hull is not part of the authored displacement.)
  const lateral = lateralAtRollEnd;
  assert.ok(lateral > dist * 0.55 && lateral < dist * 1.5,
    `lateral displacement ${lateral.toFixed(1)} wu should be about ${dist} wu`);
  assert.equal(player.vel.x, 60, 'the break keeps forward speed (lateral impulse only)');
});

test('the cooldown refuses a second break with an RCS sputter, then re-arms', () => {
  const { state, bus, player } = boot();
  const tap = (t, v) => {
    state.simTime = t;
    return stepBreakRoll(player, { turnIntent: v, breakStickX: v }, DT, state, { bus });
  };
  tap(0, -1); tap(0.01, 0);
  assert.equal(tap(0.18, -1).started, true);
  // Inside the 1.2 s cooldown a fresh double-tap is refused, loudly enough to sputter.
  tap(0.5, 0); tap(0.55, -1); tap(0.6, 0);
  const denied = tap(0.72, -1);
  assert.equal(denied.started, false);
  assert.equal(denied.denied, true, 'a break inside the cooldown does nothing but sputter');
  assert.ok(bus.events.some((e) => e.name === 'ship:breakDenied' && e.payload.shipId === 1));
  // After the cooldown the same gesture breaks again.
  tap(1.35, 0); tap(1.4, -1); tap(1.45, 0);
  assert.equal(tap(1.55, -1).started, true, 'the break re-arms after 1.2 s');
  assert.ok(BREAK_ROLL_TUNING.cooldownS === 1.2);
});

test('a pad double-flick past 0.9 on the raw move-stick axis breaks the same way', () => {
  const { state, bus, player } = boot();
  // breakStickX is the move stick's raw sideways travel (input.js publishes it); hull-frame
  // moveX is NOT the gesture axis — at 45 degrees to the hull a full flick reads 0.707 there.
  const flick = (t, v) => {
    state.simTime = t;
    return stepBreakRoll(player, { turnIntent: 0, breakStickX: v }, DT, state, { bus });
  };
  flick(0, 0.95); flick(0.05, 0.1);
  const step = flick(0.15, -0.95);
  assert.equal(step.started, false, 'opposite flicks do not stack into one break');
  flick(0.2, 0);
  // Two left flicks inside the window break left.
  flick(0.3, -0.95); flick(0.35, 0);
  assert.equal(flick(0.45, -0.95).dir, -1);
});

test('a button pressed in the middle of a double flick is one roll', () => {
  const { state, bus, player } = boot();
  const at = (t, input) => { state.simTime = t; return stepBreakRoll(player, input, DT, state, { bus }); };
  at(0, { breakStickX: 1 }); at(0.06, {});
  assert.equal(at(0.1, { breakStickX: 1, breakRight: true }).started, true);
  at(0.12, {}); at(0.16, { breakStickX: 1 }); at(0.2, {});
  assert.equal(bus.events.filter((e) => e.name === 'ship:breakRoll').length, 1);
  assert.equal(bus.events.some((e) => e.name === 'ship:breakDenied'), false, 'the flick under the press does not sputter');
});

test('hull-frame moveX alone and aim-derived turnIntent never trip the gesture', () => {
  const { state, bus, player } = boot();
  const flick = (t, raw) => {
    state.simTime = t;
    return stepBreakRoll(player, raw, DT, state, { bus });
  };
  // moveX is the hull-frame drive component (and the brake decomposition overwrites it):
  // double full moveX flicks must not read as a gesture.
  flick(0, { turnIntent: 0, moveX: 1 }); flick(0.05, { turnIntent: 0, moveX: 0 });
  assert.equal(flick(0.15, { turnIntent: 0, moveX: 1 }).started, false,
    'moveX flicks do not break');
  // A right-stick aim sweep far off the nose and back synthesizes turnIntentFromAim=1 then
  // <0.5 then 1 again inside 0.25 s — the accidental-break case. It must never fire.
  const aim = (v) => ({ turnIntent: v, turnIntentFromAim: true, breakStickX: 0 });
  flick(1.5, aim(0)); flick(1.55, aim(1)); flick(1.6, aim(0.2));
  assert.equal(flick(1.7, aim(1)).started, false, 'aim sweeps do not break');
  assert.equal(flick(1.75, aim(0)).started, false);
  assert.equal(flick(1.85, aim(-1)).started, false, 'aim sweeps the other way do not break either');
  // A bot, autopilot or assist writes the blended helm demand directly and flickers across the
  // threshold (the swarm test pilot did, every few ticks): only the pilot's own device rolls.
  const helm = (v) => ({ turnIntent: v });
  flick(3, helm(0)); flick(3.05, helm(1)); flick(3.1, helm(0)); flick(3.15, helm(1)); flick(3.2, helm(0));
  assert.equal(flick(3.25, helm(1)).started, false, 'a flickering helm demand never rolls the ship');
  // Two presses 2 ticks apart are key chatter, not a finger: they never complete a double-tap.
  const key = (v) => ({ breakStickX: v });
  flick(5, key(1)); flick(5 + DT, key(0));
  assert.equal(flick(5 + 2 * DT, key(1)).started, false, 'a press 33 ms after the last is chatter');
});

test('a broken seeker re-locks only back inside its cone after 0.6 s', () => {
  const { state, cm, player, missile } = boot();
  state.simTime = 2;
  assert.equal(breakHomingLocks(state, player, 2), 1, 'all locks on the ship break, not one lineage');
  assert.equal(missile.data.targetId, null);
  assert.equal(player.data.combat.lockTarget, undefined); // player holds no lock record to break
  // Before the 0.6 s hold expires there is no re-lock even dead ahead.
  missile.pos = { x: player.pos.x + 80, z: player.pos.z };
  missile.vel = { x: -90, z: 0 };
  state.simTime = 2.4;
  cm.update(DT, state);
  assert.equal(missile.data.targetId, null, 'no re-lock inside the 0.6 s hold');
  // At 0.6 s, back in the cone: re-locks.
  state.simTime = 2.65;
  cm.update(DT, state);
  assert.equal(missile.data.targetId, 1, 're-locks when the ship is back in the seeker cone');
  // Broken again, then the ship is behind the seeker's heading: no re-lock.
  state.simTime = 3;
  breakHomingLocks(state, player, 3);
  missile.pos = { x: player.pos.x - 80, z: player.pos.z };
  missile.vel = { x: -90, z: 0 };
  state.simTime = 3.7;
  cm.update(DT, state);
  assert.equal(missile.data.targetId, null, 'no re-lock from outside the seeker cone');
  // The seeker cone is the weapons guidance cone (100° half-angle), not the 25° shooter lock
  // cone: 60° off the nose re-locks after the hold, 120° off does not.
  const placeAt = (degOffNose) => {
    const a = Math.PI + degOffNose * Math.PI / 180; // missile heading is -X (pi)
    missile.pos = { x: 0, z: 0 };
    missile.vel = { x: -90, z: 0 };
    player.pos = { x: Math.cos(a) * 80, z: Math.sin(a) * 80 };
  };
  state.simTime = 4;
  missile.data.targetId = 1; // a fresh lock to break (the t=3 break left it dumb)
  breakHomingLocks(state, player, 4);
  placeAt(60);
  state.simTime = 4.7;
  cm.update(DT, state);
  assert.equal(missile.data.targetId, 1, 're-locks at 60 degrees (inside the 100-degree seeker cone)');
  state.simTime = 5;
  breakHomingLocks(state, player, 5);
  placeAt(120);
  state.simTime = 5.7;
  cm.update(DT, state);
  assert.equal(missile.data.targetId, null, 'no re-lock at 120 degrees (outside the seeker cone)');
});

test('the break still fires while roped, and the Rope stays attached', () => {
  const { state, bus, player } = boot();
  const rope = { active: true, phase: 'loaded', targetId: 2 };
  state.player.tether = rope;
  stepBreakRoll(player, { turnIntent: 1, breakStickX: 1 }, DT, state, { bus });
  stepBreakRoll(player, { turnIntent: 0 }, DT, state, { bus });
  state.simTime = 0.15;
  const step = stepBreakRoll(player, { turnIntent: 1, breakStickX: 1 }, DT, state, { bus });
  assert.equal(step.started, true, 'a roped ship may break');
  assert.equal(state.player.tether, rope, 'the Rope record is untouched by the break');
  assert.equal(rope.active, true);
});

test('a Rush-job fighter breaks once when the pilot\'s own missile locks it', () => {
  const { state, player, missile } = boot();
  const rusher = {
    id: 3, type: 'ship', alive: true, team: 1,
    pos: { x: 200, z: 40 }, vel: { x: 0, z: 0 }, rot: 0.4, radius: 8,
    data: { combatJob: 'rush', combat: {} },
  };
  missile.data.targetId = 3;
  missile.data.ownerId = 1; // the pilot's own missile
  missile.ownerId = 1;
  state.entityList.push(rusher);
  state.entities.set(3, rusher);
  const dir = tryRushBreakDir(state, rusher, 1);
  assert.ok(dir === 1 || dir === -1, 'the rusher answers the pilot\u2019s lock with a break');
  const step = stepBreakRoll(rusher, null, DT, state, { triggerDir: dir });
  assert.equal(step.started, true);
  assert.equal(tryRushBreakDir(state, rusher, 1), 0, 'only once');
});

test('the seeker tell pulses faster inside 1.2 s of impact and the clamp jaws close', () => {
  // Closing head-on: 100 wu out at 100 wu/s closing -> ~1 s to impact.
  const urgent = seekerTellUrgency(100, 0, -60, 0, 0, 0, 40, 0, 10);
  assert.ok(urgent > 0.1 && urgent <= 1, `urgency ${urgent} inside the window`);
  const calm = seekerTellUrgency(600, 0, -60, 0, 0, 0, 40, 0, 10);
  assert.equal(calm, 0, 'no urgency outside 1.2 s');
  // Rising urgency at a NON-TRIVIAL simTime: the lamp phase must stay continuous as the
  // period shrinks (dividing absolute t=60 by a shrinking period aliases into random
  // on/off at frame rate). Sampled at 60 fps over the 1.2 s window starting at t=60, the
  // final 0.36 s should show a few clean rising edges at the climbed rate (~3-4 at up to
  // 4x cruise), never frame-rate noise, and more than cruise over the same span.
  const risingEdges = (from, spanS, urgencyOf) => {
    let n = 0;
    let was = false;
    for (let t = from; t < from + spanS; t += 1 / 60) {
      const lit = seekerTellLit('m1', t, false, false, 0, urgencyOf(t));
      if (lit && !was) n++;
      was = lit;
    }
    return n;
  };
  const cruiseEdges = risingEdges(60, 0.36, () => 0);
  const climbedEdges = risingEdges(60 + 1.2 - 0.36, 0.36, (t) => Math.min(1, Math.max(0, (t - 60) / 1.2)));
  assert.ok(cruiseEdges >= 1, `cruise lamp blinks (got ${cruiseEdges})`);
  assert.ok(climbedEdges > cruiseEdges,
    `lamp pulses faster as impact nears at t=60 (cruise ${cruiseEdges}, climbed ${climbedEdges})`);
  assert.ok(climbedEdges <= 6,
    `climbed lamp stays a clean ~4x pulse, not aliased frame noise (got ${climbedEdges} edges)`);
  const open = seekerTellClampJaws(0);
  const shut = seekerTellClampJaws(1);
  assert.ok(shut.offsetFrac < open.offsetFrac, 'the chase-view jaws close as the window arrives');
  // The climbing danger tone: silent outside the window; inside, the tick interval
  // shortens and the playback rate climbs with urgency.
  assert.equal(seekerTellDangerTone(0).intervalS, 0, 'no danger tone outside the break window');
  const toneLo = seekerTellDangerTone(0.25);
  const toneHi = seekerTellDangerTone(1);
  assert.ok(toneHi.intervalS < toneLo.intervalS, 'danger ticks quicken as impact nears');
  assert.ok(toneHi.rate > toneLo.rate && toneLo.rate > 1, 'danger tone pitch climbs with urgency');
});

test('the roll has a key, a pad button, a Settings row and a help line in both doors', () => {
  assert.deepEqual(resolveActionCodes({ settings: {} }, 'breakRoll'), ['Space']);
  assert.deepEqual([...GAMEPAD_DEFAULT_BINDINGS.breakRoll], ['r1']);
  assert.ok(REBINDABLE.includes('breakRoll') && REBIND_LABELS.breakRoll === 'Roll');
  assert.ok(SWARM_HELP_ROWS.some((row) => row[2] === 'breakRoll'), 'the Swarm help card teaches the roll');
  assert.ok(BINDINGS.breakLeft && BINDINGS.breakRight, 'prompts can print the flick');
  for (const action of ['breakRoll', 'breakLeft', 'breakRight']) {
    assert.ok(SWARM_FLIGHT_ACTIONS.includes(action), `${action} admitted in Swarm`);
    assert.ok(GAMEPAD_REBINDABLE.includes(action), `${action} has a Settings pad row`);
    assert.ok(GAMEPAD_REBIND_LABELS[action]?.length > 0, `${action} has a Settings label`);
    assert.ok(FLIGHT_ACTIONS.includes(action), `${action} admitted in flight`);
    assert.ok(COMBAT_ACTIONS.includes(action), `${action} admitted in combat`);
  }
});

test('the roll is voiced for the pilot and nobody else', () => {
  // Voiced through the verb-cue table, gated to the pilot's own hull.
  assert.equal(combatVerbRecipe('ship:breakRoll'), 'sfx_tumble_whoosh');
  assert.equal(combatVerbRecipe('ship:breakDenied'), '', 'a refused break is the drawn RCS sputter only: no refusal tick or caption');
  const played = [];
  const options = [];
  const host = {
    state: { playerId: 1 },
    play(recipe, opts) { played.push(recipe); options.push(opts); return { recipe }; },
  };
  playAuthoredVerbCue(host, 'ship:breakRoll', { shipId: 99 });
  assert.deepEqual(played, [], 'an NPC break does not whoosh in the pilot’s ears');
  playAuthoredVerbCue(host, 'ship:breakRoll', { shipId: 1 });
  assert.deepEqual(played, ['sfx_tumble_whoosh'], 'the pilot’s own break whooshes');
  assert.equal(options[0].captionOwned, true,
    'the borrowed whoosh must not caption the pilot’s dodge as a hull tumbling past');
});

test('a maneuver-owned Rush fighter breaks through flight’s own step (pack AI route)', () => {
  const { state, bus, player, missile } = boot();
  const rusher = {
    id: 3, type: 'ship', alive: true, team: 1, occupantGeneration: 0,
    pos: { x: 200, z: 40 }, vel: { x: 0, z: 0 }, rot: 0.4, radius: 8, mass: 400,
    flags: {}, cap: 100,
    data: {
      combatJob: 'rush', combat: {}, fittings: [], weapons: [], derived: {},
      intent: { moveX: 0, moveZ: 0, turnIntent: 0, boost: false, brake: false },
    },
  };
  missile.data.targetId = 3;
  missile.data.targetGeneration = 0;
  missile.data.ownerId = 1; // the pilot's own missile
  missile.ownerId = 1;
  state.entityList.push(rusher);
  state.entities.set(3, rusher);
  state.entityIndex.ships.push(rusher);
  state.entityIndex.weaponShips.push(rusher);
  const flight = Object.create(flightV3);
  flight.init({ state, bus, helpers: { getEntity: (id) => state.entities.get(id), hash32, mulberry32 } });
  // writeControl=false is exactly the pack/squad maneuver-owned call flight makes in update().
  flight._stepCraft(rusher, rusher.data.intent, DT, state, false, false);
  assert.ok(bus.events.some((e) => e.name === 'ship:breakRoll' && e.payload.shipId === 3),
    'the maneuver-owned rusher rolls when the pilot’s missile locks it');
  assert.ok(rusher._breakRoll?.active, 'the rusher’s roll is in flight');
  // Into the middle lock window the step breaks the pilot missile’s lock through countermeasures.
  state.simTime = 0.2;
  flight._stepCraft(rusher, rusher.data.intent, DT, state, false, false);
  assert.equal(missile.data.targetId, null, 'the rusher’s break shakes the pilot missile loose');
  assert.ok(player.alive, 'fixture sanity');
});

test('the live pad producer publishes a clean break axis at 45 degrees and the rebound button', () => {
  const BTN = { accept: 0, cancel: 1, action: 2, alt: 3, l1: 4, r1: 5, l2: 6, r2: 7, view: 8, menu: 9, l3: 10, r3: 11, dUp: 12, dDown: 13, dLeft: 14, dRight: 15, home: 16 };
  const runPad = (setup, { bindings = null, rot = Math.PI / 4 } = {}) => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0, touched: false }));
    const pad = {
      id: 'break-roll synthetic pad', index: 0, connected: true, mapping: 'standard', timestamp: 1,
      axes: [0, 0, 0, 0], buttons,
      vibrationActuator: { playEffect() { return Promise.resolve('complete'); }, reset() {} },
    };
    Object.defineProperty(globalThis, 'navigator', {
      value: { getGamepads: () => [pad] }, configurable: true, writable: true,
    });
    const state = createGameState(7107);
    state.mode = 'flight';
    state.playerId = 1;
    state.ui = { screenStack: [], dockInRange: false };
    state.player = {
      id: 1, targetId: null,
      tether: { active: false, targetId: null, strain: 0, load: 0, restLength: 0, phase: 'slack' },
    };
    state.entities = new Map([[1, {
      id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot,
    }]]);
    if (bindings) state.settings.controls.gamepad.bindings = bindings;
    const gp = createGamepad({ bus: createBus(), state });
    const host = Object.create(input);
    host._keys = Object.create(null);
    host._ndc = { x: 0, y: 0 };
    host._screen = { x: 0, y: 0, active: false };
    host._m0 = host._m1 = host._m2 = false;
    host.helpers = { raycastToPlane: () => ({ x: 0, z: 0 }) };
    host.bus = { emit() {} };
    host.gamepad = gp;
    host.touch = null;
    try {
      gp.tick(1 / 60, state);
      setup(pad);
      state.tick += 1;
      host.update(1 / 60, state);
      return state;
    } finally {
      for (const b of pad.buttons) { b.pressed = false; b.value = 0; }
    }
  };
  // Full left-stick flick with the hull at 45 degrees: raw breakStickX crosses 0.9 while the
  // hull-frame moveX reads ~0.707 — the gesture reads full stick travel on the hull's side.
  // The hull faces down-right on screen, so a screen-right flick is toward its port side (-1):
  // the ship rolls toward the flick, never away from it.
  const flicked = runPad((pad) => { pad.axes = [0.98, 0, 0, 0]; pad.timestamp += 1; });
  assert.ok(flicked.input.breakStickX < -0.9,
    `full flick crosses the threshold toward the flick's side (breakStickX ${flicked.input.breakStickX})`);
  // A flick along the nose is thrust, never a break.
  const nose = runPad((pad) => { pad.axes = [0.7, -0.7, 0, 0]; pad.timestamp += 1; });
  assert.equal(nose.input.breakStickX ?? 0, 0, `a flick along the nose never reads as a break (${nose.input.breakStickX})`);
  assert.ok(Math.abs(flicked.input.moveX || 0) < 0.85,
    `hull-frame moveX stays shrunk at 45 degrees (moveX ${flicked.input.moveX})`);
  // Rebinding breakLeft to D-pad left publishes the held button input.breakLeft.
  const bound = runPad((pad) => {
    pad.buttons[BTN.dLeft] = { pressed: true, value: 1, touched: true };
    pad.timestamp += 1;
  }, { bindings: { breakLeft: ['dLeft'] } });
  assert.equal(bound.input.breakLeft, true, 'a rebound pad button publishes breakLeft');
});

/** The real input owner on a keyboard, stepped a tick at a time beside the real roll. */
function keyboardPilot({ sightZ = 0, sightX = 100, bindings = null } = {}) {
  Object.defineProperty(globalThis, 'navigator', {
    value: { getGamepads: () => [] }, configurable: true, writable: true,
  });
  const state = createGameState(7108);
  state.mode = 'flight';
  state.playerId = 1;
  state.ui = { screenStack: [], dockInRange: false };
  state.player = {
    id: 1, targetId: null,
    tether: { active: false, targetId: null, strain: 0, load: 0, restLength: 0, phase: 'slack' },
  };
  const ship = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 10 };
  state.entities = new Map([[1, ship]]);
  if (bindings) state.settings.controls.bindings = bindings;
  const host = Object.create(input);
  host.state = state;
  host._keys = Object.create(null);
  host._ndc = { x: 0, y: 0 };
  host._screen = { x: 0, y: 0, active: true };
  host._m0 = host._m1 = host._m2 = false;
  host.helpers = { raycastToPlane: () => ({ x: sightX, z: sightZ }) };
  host.bus = { emit() {} };
  host.gamepad = createGamepad({ bus: createBus(), state });
  host.touch = null;
  const bus = makeBus();
  const step = (n = 1) => {
    for (let i = 0; i < n; i++) {
      state.tick += 1; state.simTime += DT;
      host.update(DT, state);
      stepBreakRoll(ship, state.input, DT, state, { bus });
    }
  };
  return {
    state, host, step,
    rolls: () => bus.events.filter((e) => e.name === 'ship:breakRoll').map((e) => e.payload.dir),
    denied: () => bus.events.filter((e) => e.name === 'ship:breakDenied').length,
  };
}

test('Space rolls toward the turn key held, otherwise away from the sight', () => {
  const press = (codes, options) => {
    const pilot = keyboardPilot(options);
    pilot.step();
    for (const code of codes) pilot.host._keys[code] = true;
    pilot.step(3);
    return pilot.rolls();
  };
  assert.deepEqual(press(['KeyA', 'Space']), [-1], 'A rolls left');
  assert.deepEqual(press(['KeyD', 'Space']), [1], 'D rolls right');
  assert.deepEqual(press(['Space'], { sightZ: 80 }), [-1], 'a sight to the right rolls left');
  assert.deepEqual(press(['Space'], { sightZ: -80 }), [1], 'a sight to the left rolls right');
  assert.deepEqual(press(['Space']), [-1], 'a sight dead ahead rolls left');
  assert.deepEqual(press(['KeyD', 'Space'], { sightZ: 80 }), [1], 'the held key beats the sight');
  assert.deepEqual(press(['Period']), [], 'a strafe key only strafes');
  assert.deepEqual(press(['Space'], { bindings: { shove: ['Space'] } }), [], 'a player who gave Space to something else keeps it');
});

test('holding Space rolls once, and a tap inside one tick still rolls', () => {
  const held = keyboardPilot();
  held.step();
  held.host._keys.Space = true;
  held.step(180);
  assert.deepEqual(held.rolls(), [-1]);
  assert.equal(held.denied(), 0, 'a held key does not keep asking');
  const tapped = keyboardPilot();
  tapped.step();
  const key = (type) => ({ type, code: 'Space', key: ' ', pressed: type === 'keydown' });
  tapped.host.ingestLaneDomEvent(key('keydown'));
  tapped.host.ingestLaneDomEvent(key('keyup'));
  tapped.step(3);
  assert.deepEqual(tapped.rolls(), [-1]);
  assert.equal(tapped.state.input.breakLeft, undefined, 'the press lasts one tick');
});

test('keeping Space held turns the side keys into the side jets, and letting go gives the helm back', () => {
  const pilot = keyboardPilot();
  pilot.step();
  const { host, state } = pilot;
  host._keys.KeyD = true;
  pilot.step(2);
  assert.equal(state.input.turnIntent, 1, 'D turns');
  host._keys.Space = true;
  pilot.step(3);
  assert.deepEqual(pilot.rolls(), [1], 'the press still rolls at once, toward the turn');
  assert.equal(state.input.turnIntent, 1, 'a tap never costs the turn');
  pilot.step(12);
  assert.equal(state.input.turnIntent, 0, 'held, the nose stays put');
  assert.equal(state.input.moveX, 1, 'and D slides right');
  delete host._keys.KeyD; host._keys.KeyA = true; host._keys.KeyW = true;
  pilot.step();
  assert.equal(state.input.moveX, -1, 'A slides left without letting go of Space');
  assert.equal(state.input.moveZ, 1, 'thrust still works in a slide');
  assert.equal(pilot.rolls().length, 1, 'changing sides is not another roll');
  delete host._keys.Space;
  pilot.step();
  assert.equal(state.input.moveX, 0);
  assert.equal(state.input.turnIntent, -1, 'the key steers again');
});

function mockHullMesh() {
  return {
    userData: {
      hull: {
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
      },
    },
  };
}

test('the break roll streams wingtip vapour and a denied break sputters under reduced motion', () => {
  const run = (emitEvent, options) => {
    const bus = createBus();
    const pulses = [];
    bus.on('ship:rcsPulse', (p) => pulses.push({ ...p }));
    const ship = {
      id: 7, type: 'ship', alive: true, mass: 400, radius: 12, rot: 0,
      pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, flags: {},
    };
    const tracker = createShipMicroMotionTracker();
    tracker.bindEvents(bus, (id) => (id === 7 ? ship : null));
    const mesh = mockHullMesh();
    tracker.updateCraftMicroMotion(ship, mesh, 1.0, 1 / 60, options);
    bus.emit(emitEvent, { shipId: 7, dir: 1, at: 1.0 });
    for (let t = 1.0 + 1 / 60; t < 1.35; t += 1 / 60) {
      tracker.updateCraftMicroMotion(ship, mesh, t, 1 / 60, options);
    }
    tracker.unbindEvents();
    return pulses;
  };
  const vapour = run('ship:breakRoll', { playerId: 7 });
  assert.ok(vapour.length >= 2, `wingtip vapour puffs are drawn (got ${vapour.length})`);
  assert.ok(vapour.some((p) => p.z > 8) && vapour.some((p) => p.z < -8),
    'vapour streams from BOTH wingtips');
  assert.ok(vapour.every((p) => p.shipId === 7), 'vapour pulses belong to the rolling hull');
  const denied = run('ship:breakDenied', { playerId: 7, motionReduce: true });
  assert.ok(denied.length >= 1,
    `a denied break sputters visibly even with reduced motion (got ${denied.length} puffs)`);
  assert.ok(denied.some((p) => p.intensity > 0 && p.z > 4),
    'the sputter comes from the break-side corner jet');
});

test('a break pressed as the chase-view jaws meet shakes the missile, head-on and from behind', () => {
  // The tell must teach the timing that works: the jaws shut SEEKER_TELL_JAWS_MEET_S before
  // impact, and a break started at that moment misses whichever way the round comes in.
  const fly = (mpos, mvel, breakTick) => {
    const { state, bus, cm, guns, player, missile } = boot();
    missile.pos.x = mpos.x; missile.pos.z = mpos.z;
    missile.vel.x = mvel.x; missile.vel.z = mvel.z;
    missile.rot = Math.atan2(mvel.z, mvel.x);
    let jawsAtBreak = null;
    for (let i = 0; i < 360; i++) {
      state.tick++; state.simTime += DT;
      if (i === breakTick) {
        jawsAtBreak = seekerTellClampJaws(seekerTellUrgency(
          missile.pos.x, missile.pos.z, missile.vel.x, missile.vel.z,
          player.pos.x, player.pos.z, player.vel.x, player.vel.z,
          player.radius + missile.radius)).offsetFrac;
      }
      const rolling = player._breakRoll && player._breakRoll.active;
      if (i === breakTick || rolling) {
        const br = stepBreakRoll(player, null, DT, state,
          { bus, gesture: false, triggerDir: i === breakTick ? 1 : 0 });
        if (br.impulse) { player.vel.x += br.impulse.x; player.vel.z += br.impulse.z; }
        if (br.lockBreakDue) breakHomingLocks(state, player, state.simTime);
      }
      cm.update(DT, state);
      guns.update(DT, state);
      integrate(player, missile);
      if (closestApproach(player, missile) < player.radius + missile.radius) return { hit: i, jawsAtBreak };
    }
    return { hit: -1, jawsAtBreak };
  };
  // The first whole tick at which the jaws are fully shut.
  const meetTicks = Math.floor(SEEKER_TELL_JAWS_MEET_S * 60) - 1;
  for (const [name, mpos, mvel] of [
    ['head-on', { x: 200, z: 10 }, { x: -110, z: 0 }],
    ['from behind', { x: -160, z: 5 }, { x: 170, z: 0 }],
  ]) {
    const impact = fly(mpos, mvel, -1).hit;
    assert.ok(impact > meetTicks, `${name}: the unbroken round lands (tick ${impact})`);
    const late = fly(mpos, mvel, impact - 3);
    assert.ok(late.hit >= 0, `${name}: a break in the last instant is too late and is hit`);
    const onCue = fly(mpos, mvel, impact - meetTicks);
    assert.ok(onCue.jawsAtBreak <= 0.16, `${name}: the jaws have met when the break is pressed (${onCue.jawsAtBreak})`);
    assert.equal(onCue.hit, -1, `${name}: a break pressed as the jaws meet shakes the round`);
  }
});

// PLAY-PAD-TELEKINESIS: LB is telekinesis alone, deferred to its release. A left-stick double
// flick under a held LB still rolls (the flick spends nothing), and the LB release afterwards
// still opens the box.
test('a left-stick double flick while LB is held rolls, and releasing LB still opens the box', () => {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0, touched: false }));
  const pad = {
    id: 'break-roll LB synthetic pad', index: 0, connected: true, mapping: 'standard', timestamp: 1,
    axes: [0, 0, 0, 0], buttons,
    vibrationActuator: { playEffect() { return Promise.resolve('complete'); }, reset() {} },
  };
  Object.defineProperty(globalThis, 'navigator', {
    value: { getGamepads: () => [pad] }, configurable: true, writable: true,
  });
  const state = createGameState(7119);
  state.mode = 'flight';
  state.playerId = 1;
  state.ui = { screenStack: [], dockInRange: false };
  state.player = {
    id: 1, targetId: null, pilot: { nodes: ['conjurer_telekinesis'] },
    tether: { active: false, targetId: null, strain: 0, load: 0, restLength: 0, phase: 'slack' },
  };
  const ship = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: Math.PI / 4, radius: 10 };
  state.entities = new Map([[1, ship]]);
  state.entityList = [ship];
  const gp = createGamepad({ bus: createBus(), state });
  const host = Object.create(input);
  host._keys = Object.create(null);
  host._ndc = { x: 0, y: 0 };
  host._screen = { x: 0, y: 0, active: false };
  host._m0 = host._m1 = host._m2 = false;
  host.helpers = { raycastToPlane: () => ({ x: 0, z: 0 }) };
  host.bus = { emit() {} };
  host.gamepad = gp;
  host.touch = null;
  const bus = makeBus();
  const step = (mutate) => {
    if (mutate) mutate(pad);
    state.tick += 1; state.simTime += DT;
    host.update(DT, state);
    stepBreakRoll(ship, state.input, DT, state, { bus });
  };
  const flick = (v) => (p) => { p.axes = [v, 0, 0, 0]; p.timestamp += 1; };
  step();
  step(flick(0.5));
  step(flick(0));
  step((p) => { p.buttons[4] = { pressed: true, value: 1, touched: true }; p.timestamp += 1; });
  assert.equal(gp.actions.telekinesis.pressed, false, 'LB held: the box edge waits for the release');
  step(flick(0.98));
  step(flick(0));
  for (let n = 0; n < 8; n++) step();
  step(flick(0.98));
  assert.ok(bus.events.some((e) => e.name === 'ship:breakRoll'),
    `the double flick under held LB rolls (breakStickX ${state.input.breakStickX}, events ${bus.events.map((e) => e.name).join(',')})`);
  step(flick(0));
  step((p) => { p.buttons[4] = { pressed: false, value: 0, touched: false }; p.timestamp += 1; });
  assert.equal(gp.actions.telekinesis.pressed, true, 'releasing LB after the flicks still opens the box');
  assert.ok((state.input.telekinesisEdges || []).some((e) => e.kind === 'right' && e.pressed),
    'the box edge reaches the telekinesis input');
});
