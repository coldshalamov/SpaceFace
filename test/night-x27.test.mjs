// X27: Massline release and impact chain — pilot cut -> body release -> next-tick
// validation -> sweep/whip receipts -> kinetic impact damage -> rebound / owner
// despawn / next-tick plough. Expectations are hand-derived from the base owners:
//
//   cut        tetherGameplay._cutPayload/_cutActive emits `tether:cut` {targetId, ...}
//              before the mirror clears (src/systems/tetherGameplay.js:2335,2475-2486).
//   release    masslineThrow._releaseBody reads live payload velocity, flung at
//              speed >= 25 (FLING_MIN_SPEED, src/systems/masslineThrow.js:28,116),
//              emits `massline:throw`, never writes velocity (:13-14).
//   validation queued at the cut, settled the next tick with the velocity physics
//              gave the body (:183-231). X27 fix: the entry carries the queued
//              occupantGeneration and settle revalidates it (a dead body or a reused
//              id slot emits nothing).
//   sweep      masslineImpacts emits `massline:sweepImpact` per victim per latch;
//              damage lives in masslineImpactDamage._onSweepImpact
//              (min(35, momentum/1600), src/systems/masslineImpactDamage.js:38-39,120).
//   whip       masslineImpacts emits `tether:whipImpact` ({targetId club, victimId});
//              recoil on the club is masslineImpactDamage._onWhipImpact:
//              min(300, momentum * 1/100 * 0.65) (:32-34,107), held/ploughing clubs
//              scaled by HELD_BODY_CONTACT_DAMAGE_SCALE 0.15 capped at 0.2 of hull
//              left (src/systems/collisionConsequences.js:1379-1380).
//   tumble     the unmarked physics:impact fallback damages tumbling hulls at
//              min(300, dp/40) above dp 300 (:35-37,98-105); consequenceKernelVersion
//              1 payloads are collisionConsequences' route and never reach it (:97).
//   exactly-once (X27 fix): one contact reaching this owner over two simultaneous
//              paths (whip receipt derived from the physics contact + the unmarked
//              fallback), or as a duplicated receipt, claims once per (tick, pair,
//              damaged body) — masslineImpactDamage._claimImpact.
//   plough     collisionConsequences.update calls trackPloughReleases every flight
//              tick (src/systems/collisionConsequences.js:238); it stamps the release
//              speed and queues the carry impulse physics applies next step
//              (src/combat/ploughFlight.js:110-168). X27 fix: records for gone/dead/
//              reused-slot bodies are forgotten, not carried forever (:134-143,196-203).
//
// Harnesses drive the real system objects with a recording bus and a capturing
// kernel (routeDamage arguments copied at the call). Velocity writes below stand
// in for the physics step between receipts; the systems under test never write
// velocity themselves.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import {
  masslineImpactDamage,
  MOMENTUM_DAMAGE_SCALE,
  WHIP_RECOIL_FRACTION,
  MONOFILAMENT_DAMAGE_SCALE,
  MONOFILAMENT_DAMAGE_MAX,
  TUMBLE_DAMAGE_SCALE,
} from '../src/systems/masslineImpactDamage.js';
import {
  trackPloughReleases, isPloughing, ploughKill,
  PLOUGH_MIN_SPEED, PLOUGH_KILL_SPEED_COST,
} from '../src/combat/ploughFlight.js';
import { consumePhysicsCommand, clearPhysicsAuthority } from '../src/core/physicsAuthority.js';
import {
  HELD_BODY_CONTACT_DAMAGE_SCALE, HELD_BODY_MAX_SHARE_PER_HIT,
} from '../src/systems/collisionConsequences.js';

const PLAYER_ID = 8;
const CLUB_ID = 200;
const VICTIM_ID = 201;
const VICTIM2_ID = 202;
const DT = 1 / 60;

function fakeBus() {
  const handlers = new Map();
  const emitted = [];
  const dispatch = (name, payload) => {
    for (const fn of handlers.get(name) || []) fn(payload);
  };
  return {
    emitted,
    on(name, fn) {
      if (!handlers.has(name)) handlers.set(name, []);
      handlers.get(name).push(fn);
      return () => {};
    },
    emit(name, payload) { emitted.push({ name, payload }); dispatch(name, payload); },
    fire(name, payload) { dispatch(name, payload); },
  };
}

function ship(id, { pos = { x: 0, z: 0 }, vel = { x: 0, z: 0 }, team = 1, hull = 1000,
  shield = 0, mass = 16, generation = 1, hostile = true } = {}) {
  return {
    id, type: 'ship', alive: true, team,
    pos: { ...pos }, vel: { ...vel }, rot: 0, angVel: 0, radius: 10, mass,
    hull, shield, hullMax: hull, shieldMax: shield,
    occupantGeneration: generation,
    data: { combat: {}, ai: hostile ? { huntPlayer: true } : {} },
  };
}

function createHarness() {
  const state = createGameState(0x27);
  state.mode = 'flight';
  state.tick = 100;
  state.simTime = 100 / 60;
  state.playerId = PLAYER_ID;
  state.entities.clear();
  state.entityList = state.entityList || [];
  state.entityList.length = 0;

  const bus = fakeBus();
  const routed = [];
  const kernel = {
    routeDamage(args) {
      // Copy at the call: the owner reuses scratch objects across simultaneous routes.
      routed.push({
        attackerId: args.attackerId,
        targetId: args.targetId,
        damage: args.packet.channels.kinetic,
        kind: args.packet.source && args.packet.source.kind,
        originKind: args.origin && args.origin.kind,
        originId: args.origin && args.origin.id,
        pos: args.packet.hit ? { ...args.packet.hit.pos } : null,
      });
      return { ok: true };
    },
  };
  const registry = { get: (name) => (name === 'combat' ? { kernel } : null) };

  const player = ship(PLAYER_ID, { team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, hull: 500, mass: 200, hostile: false });
  const add = (...entities) => {
    for (const e of entities) { state.entities.set(e.id, e); state.entityList.push(e); }
  };
  add(player);
  state.player.tether = { active: false, targetId: null, phase: 'slack', restLength: 0, strain: 0, load: 0, attachmentId: null };

  masslineThrow.init({ state, bus });
  masslineImpactDamage.init({ state, bus, registry });

  const emittedNamed = (name) => bus.emitted.filter((e) => e.name === name).map((e) => e.payload);
  const latchClub = (club) => {
    state.player.tether = {
      active: true, targetId: club.id, phase: 'loaded', restLength: 110,
      strain: 0.4, load: 0.5, attachmentId: 'att-x27',
    };
  };
  const cutClub = (club) => bus.fire('tether:cut', { targetId: club.id });

  return { state, bus, routed, player, add, emittedNamed, latchClub, cutClub };
}

const approx = (actual, expected, label) => {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${label}: expected ${expected}, got ${actual}`);
};

test('X27a pilot cut + release + validation + whip impact: correct body damaged exactly once, momentum and credit preserved', () => {
  const h = createHarness();
  const club = ship(CLUB_ID, { pos: { x: 110, z: 0 }, vel: { x: 0, z: 120 }, hull: 260, shield: 40, generation: 3 });
  const victim = ship(VICTIM_ID, { pos: { x: 110, z: 200 }, vel: { x: 0, z: 0 }, generation: 1 });
  h.add(club, victim);
  h.latchClub(club);

  h.cutClub(club); // tick 100, cut speed = hypot(0,120) = 120 >= FLING_MIN_SPEED 25

  const throws = h.emittedNamed('massline:throw');
  assert.equal(throws.length, 1, 'one fling receipt for the cut');
  assert.equal(throws[0].payloadId, CLUB_ID);
  assert.equal(throws[0].payloadGeneration, 3);
  assert.equal(throws[0].payloadSpeed, 120);
  assert.equal(throws[0].exitSpeed, 120);
  approx(throws[0].exitAngle, Math.PI / 2, 'exit angle atan2(120, 0)');
  assert.equal(throws[0].tick, 100);
  assert.equal(throws[0].releaseId, `massline:throw:100:${CLUB_ID}`);
  assert.deepEqual(club.vel, { x: 0, z: 120 }, 'the Throw system never writes velocity (masslineThrow.js:13-14)');

  // Validation settles the tick AFTER the release, reading physics' velocity by then.
  masslineThrow.update(DT, h.state);
  assert.equal(h.emittedNamed('massline:releaseValidated').length, 0,
    'same-tick settle keeps the entry queued (masslineThrow.js:200)');
  h.state.tick = 101;
  h.state.simTime = 101 / 60;
  club.vel = { x: 30, z: 40 }; // physics moved the released body: speed 50
  masslineThrow.update(DT, h.state);
  const validated = h.emittedNamed('massline:releaseValidated');
  assert.equal(validated.length, 1, 'exactly one validation receipt');
  assert.equal(validated[0].entityId, CLUB_ID);
  assert.equal(validated[0].releaseTick, 100);
  assert.equal(validated[0].validatedTick, 101);
  assert.deepEqual(validated[0].actual.velocity, { x: 30, z: 40 });
  assert.equal(validated[0].actual.speed, 50);
  assert.deepEqual(validated[0].releasePosition, { x: 110, z: 0 });
  assert.equal(h.state.massline2.throw.lastThrow.validation, validated[0],
    'the validation lands on the throw receipt it names');

  // The released club strikes the victim at tick 101: recoil is the club's packet.
  // Hand-derived: min(300, 1600 * (1/100) * 0.65) = 10.4, credited to the player.
  assert.equal(MOMENTUM_DAMAGE_SCALE, 1 / 100);
  assert.equal(WHIP_RECOIL_FRACTION, 0.65);
  h.bus.fire('tether:whipImpact', {
    rating: 'solid', targetId: CLUB_ID, victimId: VICTIM_ID,
    targetGeneration: 3, victimGeneration: 1,
    momentum: 1600, slung: true, tick: 101, pos: { x: 110, z: 150 },
  });
  assert.equal(h.routed.length, 1, 'the club pays its recoil exactly once');
  assert.equal(h.routed[0].targetId, CLUB_ID, 'recoil lands on the thrown body, not the victim');
  assert.equal(h.routed[0].attackerId, PLAYER_ID, 'chain credit stays with the pilot (masslineImpactDamage.js:140)');
  assert.equal(h.routed[0].originKind, 'massline_whip_recoil');
  approx(h.routed[0].damage, 10.4, 'recoil = 1600/100*0.65');
  assert.deepEqual(h.routed[0].pos, { x: 110, z: 150 });
});

test('X27a2 held-club cap and the player invariant: held recoil scales/caps, the pilot is never the whipped mass', () => {
  const h = createHarness();
  const club = ship(CLUB_ID, { pos: { x: 110, z: 0 }, vel: { x: 0, z: 120 }, hull: 60, shield: 40, generation: 3 });
  const victim = ship(VICTIM_ID, { pos: { x: 110, z: 200 }, generation: 1 });
  h.add(club, victim);
  h.latchClub(club); // still on the line at contact

  // Raw recoil would be 10.4 (as X27a). Held: min(10.4 * 0.15, (60+40) * 0.2) = min(1.56, 20) = 1.56.
  assert.equal(HELD_BODY_CONTACT_DAMAGE_SCALE, 0.15);
  assert.equal(HELD_BODY_MAX_SHARE_PER_HIT, 0.2);
  h.bus.fire('tether:whipImpact', {
    rating: 'solid', targetId: CLUB_ID, victimId: VICTIM_ID,
    targetGeneration: 3, victimGeneration: 1,
    momentum: 1600, slung: false, tick: 100, pos: { x: 110, z: 150 },
  });
  assert.equal(h.routed.length, 1);
  approx(h.routed[0].damage, Math.min(1600 * (1 / 100) * 0.65 * 0.15, 100 * 0.2),
    'held recoil takes the hammer-rule scale and share cap');

  // The pilot as whipped mass is refused before any claim, so it cannot burn the
  // tick's slot for the legitimate receipt that follows (masslineImpactDamage.js:105).
  h.bus.fire('tether:whipImpact', {
    rating: 'solid', targetId: PLAYER_ID, victimId: VICTIM_ID,
    momentum: 1600, slung: true, tick: 100, pos: { x: 0, z: 0 },
  });
  assert.equal(h.routed.length, 1, 'the player never takes whip recoil');
});

test('X27b simultaneous contact: one contact over two paths claims once, distinct contacts in the same tick each claim once', () => {
  const h = createHarness();
  const club = ship(CLUB_ID, { pos: { x: 110, z: 0 }, vel: { x: 0, z: 120 }, generation: 3 });
  const victim = ship(VICTIM_ID, { pos: { x: 110, z: 200 }, generation: 1 });
  const victim2 = ship(VICTIM2_ID, { pos: { x: 110, z: 260 }, generation: 1 });
  h.add(club, victim, victim2);
  // The club is tumbling (massline tumble status), so the unmarked fallback applies to it.
  h.state.combat = {
    entities: {
      [String(CLUB_ID)]: { statuses: { status_tumbling: { id: 'status_tumbling', data: { kind: 'massline_tumble' } } } },
    },
  };
  h.state.tick = 110;
  h.state.simTime = 110 / 60;

  // Live tick order: the physics contact lands first, the whip receipt follows.
  // dp 800 -> tumble damage min(300, 800/40) = 20 on the tumbling club.
  h.bus.fire('physics:impact', { aId: CLUB_ID, bId: VICTIM_ID, dp: 800, tick: 110, pos: { x: 110, z: 150 } });
  assert.equal(h.routed.length, 1, 'the fallback route damages the tumbling club once');
  assert.equal(h.routed[0].kind, 'massline_tumble_impact');
  approx(h.routed[0].damage, Math.min(300, 800 * TUMBLE_DAMAGE_SCALE), 'tumble damage = dp/40');

  // The whip receipt for the SAME contact must not pay the club a second time.
  h.bus.fire('tether:whipImpact', {
    rating: 'solid', targetId: CLUB_ID, victimId: VICTIM_ID,
    targetGeneration: 3, victimGeneration: 1,
    momentum: 1600, slung: true, tick: 110, pos: { x: 110, z: 150 },
  });
  assert.equal(h.routed.length, 1, 'same contact, second path: no double damage (X27 claim)');

  // A distinct contact in the same tick (club into the second victim) claims its own once:
  // recoil min(300, 3200/100*0.65) = 20.8.
  h.bus.fire('tether:whipImpact', {
    rating: 'crushing', targetId: CLUB_ID, victimId: VICTIM2_ID,
    targetGeneration: 3, victimGeneration: 1,
    momentum: 3200, slung: true, tick: 110, pos: { x: 110, z: 210 },
  });
  assert.equal(h.routed.length, 2, 'the second legitimate contact is not lost');
  assert.equal(h.routed[1].originKind, 'massline_whip_recoil');
  approx(h.routed[1].damage, 20.8, 'second contact recoil');

  // A duplicated receipt of that second contact claims nothing more.
  h.bus.fire('tether:whipImpact', {
    rating: 'crushing', targetId: CLUB_ID, victimId: VICTIM2_ID,
    targetGeneration: 3, victimGeneration: 1,
    momentum: 3200, slung: true, tick: 110, pos: { x: 110, z: 210 },
  });
  assert.equal(h.routed.length, 2, 'a duplicated receipt never re-damages');

  // The monofilament sweep is its own contact (line segment, victim-side packet):
  // min(35, 48000/1600) = 30 exactly once, duplicated receipt included.
  assert.equal(MONOFILAMENT_DAMAGE_MAX, 35);
  assert.equal(MONOFILAMENT_DAMAGE_SCALE, 1 / 1600);
  const sweep = {
    headId: 'monofilament_sweep', rating: 'solid', targetId: CLUB_ID, victimId: VICTIM_ID,
    momentum: 48000, tick: 110, pos: { x: 110, z: 100 },
  };
  h.bus.fire('massline:sweepImpact', sweep);
  h.bus.fire('massline:sweepImpact', sweep);
  assert.equal(h.routed.length, 3, 'sweep victim damaged once, not per duplicate receipt');
  assert.equal(h.routed[2].targetId, VICTIM_ID);
  assert.equal(h.routed[2].originKind, 'massline_monofilament_sweep');
  assert.equal(h.routed[2].attackerId, PLAYER_ID);
  approx(h.routed[2].damage, 30, 'sweep damage = 48000/1600');

  assert.ok(h.routed.every((r) => r.targetId !== PLAYER_ID), 'the pilot is never damaged by this chain');
});

test('X27c rebound: a post-bounce second contact on a later tick damages again, exactly per base rules', () => {
  const h = createHarness();
  const club = ship(CLUB_ID, { pos: { x: 110, z: 0 }, vel: { x: 0, z: 120 }, generation: 3 });
  const victim = ship(VICTIM_ID, { pos: { x: 110, z: 200 }, generation: 1 });
  h.add(club, victim);

  const hit = (tick) => h.bus.fire('tether:whipImpact', {
    rating: 'crushing', targetId: CLUB_ID, victimId: VICTIM_ID,
    targetGeneration: 3, victimGeneration: 1,
    momentum: 1600, slung: true, tick, pos: { x: 110, z: 150 },
  });
  h.state.tick = 120;
  hit(120);
  assert.equal(h.routed.length, 1);
  approx(h.routed[0].damage, 10.4, 'first contact recoil');

  club.vel = { x: 0, z: -80 }; // physics bounced the club back off the victim
  h.state.tick = 121;
  hit(121);
  assert.equal(h.routed.length, 2, 'the rebound contact is a new legitimate impact');
  approx(h.routed[1].damage, 10.4, 'rebound recoil is the same base law, neither free nor doubled');
  assert.equal(h.routed[1].targetId, CLUB_ID);
  assert.ok(h.routed.every((r) => r.targetId !== PLAYER_ID), 'the rebound never bills the pilot');
});

test('X27d owner/body despawn between release and impact: no validation, no recoil, no sweep damage', () => {
  // Body despawns before the validation settles.
  const h = createHarness();
  const club = ship(CLUB_ID, { pos: { x: 110, z: 0 }, vel: { x: 0, z: 120 }, generation: 3 });
  h.add(club);
  h.latchClub(club);
  h.cutClub(club);
  assert.equal(h.emittedNamed('massline:throw').length, 1, 'the cut itself was live');
  h.state.entities.delete(CLUB_ID);
  h.state.entityList = h.state.entityList.filter((e) => e.id !== CLUB_ID);
  h.state.tick = 101;
  masslineThrow.update(DT, h.state);
  assert.equal(h.emittedNamed('massline:releaseValidated').length, 0,
    'a despawned body validates nothing');
  assert.equal(masslineThrow._pendingValidations.length, 0, 'the entry is dropped, not kept');

  // Body despawns before the impact receipt: no body to recoil on.
  h.bus.fire('tether:whipImpact', {
    rating: 'solid', targetId: CLUB_ID, victimId: VICTIM_ID,
    targetGeneration: 3, momentum: 1600, slung: true, tick: 101, pos: { x: 110, z: 150 },
  });
  assert.equal(h.routed.length, 0, 'no recoil for a body that is gone');

  // Owner (pilot) despawns before a sweep receipt: the sweep gate needs the live
  // pilot entity, so nothing routes (masslineImpactDamage.js:117-118).
  const h2 = createHarness();
  const victim = ship(VICTIM_ID, { pos: { x: 110, z: 200 }, generation: 1 });
  h2.add(victim);
  h2.state.entities.delete(PLAYER_ID);
  h2.state.entityList = h2.state.entityList.filter((e) => e.id !== PLAYER_ID);
  h2.bus.fire('massline:sweepImpact', {
    headId: 'monofilament_sweep', rating: 'solid', targetId: CLUB_ID, victimId: VICTIM_ID,
    momentum: 48000, tick: 100, pos: { x: 110, z: 100 },
  });
  assert.equal(h2.routed.length, 0, 'no sweep damage is credited to a despawned owner');
});

test('X27e next-tick plough: release stamps carry speed, contact loss is handed back next step, a kill costs 30%, a rebound toward the pilot gets nothing back', () => {
  const h = createHarness();
  const club = ship(CLUB_ID, { pos: { x: 110, z: 0 }, vel: { x: 0, z: 200 }, mass: 16, generation: 2 });
  h.add(club);
  h.state.tick = 100;
  h.latchClub(club);
  trackPloughReleases(h.state); // latched: prevHeld = 200, no record yet

  h.state.tick = 101;
  h.state.player.tether.active = false;
  h.state.player.tether.targetId = null;
  trackPloughReleases(h.state); // the release tick: stamp tick + speed 200
  const rec = h.state.massline2.plough;
  assert.equal(rec.released[CLUB_ID], 101);
  assert.equal(rec.speed[CLUB_ID], 200);
  assert.equal(isPloughing(h.state, club), true, 'released at 200 WU/s >= PLOUGH_MIN_SPEED 40');

  // Tick 102: a contact took the club from 200 to 120. The carry hands the lost
  // speed back as an impulse physics applies on its next step: (200-120)*16 = 1280.
  h.state.tick = 102;
  club.vel = { x: 0, z: 120 };
  trackPloughReleases(h.state);
  const carry1 = consumePhysicsCommand(club);
  assert.ok(carry1, 'the plough queued its carry impulse');
  assert.equal(carry1.impulses.length, 1);
  approx(carry1.impulses[0].z, 1280, 'carry impulse restores lost speed along heading');
  approx(carry1.impulses[0].x, 0, 'carry impulse has no sideways component');

  // A kill by the ploughing body costs 30% of the carried speed (200 -> 140).
  ploughKill(h.state, club);
  assert.equal(PLOUGH_KILL_SPEED_COST, 0.3);
  approx(rec.speed[CLUB_ID], 140, 'carried speed after one plough kill');

  // Tick 103: the next contact took it to 100; hand-back is capped at the reduced
  // carry: (140-100)*16 = 640. This is the next-tick continuation of the same throw.
  h.state.tick = 103;
  club.vel = { x: 0, z: 100 };
  trackPloughReleases(h.state);
  const carry2 = consumePhysicsCommand(club);
  assert.ok(carry2 && carry2.impulses.length === 1, 'continuation queued one impulse');
  approx(carry2.impulses[0].z, 640, 'continuation hand-back respects the kill cost');

  // Tick 104: the club rebounded toward the pilot (pilot at origin, club at x=110
  // moving -x). PLOUGH-02 edge 2: no hand-back along a return heading, and the
  // carried-speed record is untouched.
  h.state.tick = 104;
  club.vel = { x: -100, z: 0 };
  trackPloughReleases(h.state);
  assert.equal(consumePhysicsCommand(club), null, 'a rebound toward the thrower queues no carry');
  approx(rec.speed[CLUB_ID], 140, 'the rebound neither spends nor restores carry');
  assert.equal(isPloughing(h.state, club), true, 'still inside the flight window at >= 40 WU/s');
  clearPhysicsAuthority(club);
});

test('X27f stale validation pin: death or id-reuse between cut and settle emits no receipt for the wrong body', () => {
  // Death between cut and settle: the body is still in the map with a velocity,
  // which the pre-fix settle would have validated.
  const h = createHarness();
  const club = ship(CLUB_ID, { pos: { x: 110, z: 0 }, vel: { x: 0, z: 120 }, generation: 3 });
  h.add(club);
  h.latchClub(club);
  h.cutClub(club);
  club.alive = false;
  h.state.tick = 101;
  masslineThrow.update(DT, h.state);
  assert.equal(h.emittedNamed('massline:releaseValidated').length, 0,
    'a body that died inside the settle tick validates nothing');
  assert.equal(masslineThrow._pendingValidations.length, 0, 'the stale entry drops instead of lingering');
  assert.equal(h.state.massline2.throw.lastThrow.validation, undefined);

  // Id-slot reuse: a successor occupant (generation 4) must never inherit the
  // queued receipt or lend it its velocity.
  const h2 = createHarness();
  const original = ship(CLUB_ID, { pos: { x: 110, z: 0 }, vel: { x: 0, z: 120 }, generation: 3 });
  h2.add(original);
  h2.latchClub(original);
  h2.cutClub(original);
  const successor = ship(CLUB_ID, { pos: { x: 500, z: 500 }, vel: { x: 999, z: 0 }, generation: 4 });
  h2.state.entities.set(CLUB_ID, successor); // same id, new occupant, sentinel velocity
  h2.state.tick = 101;
  masslineThrow.update(DT, h2.state);
  assert.equal(h2.emittedNamed('massline:releaseValidated').length, 0,
    'the successor occupant is not the body that left the line');
  assert.equal(h2.state.massline2.throw.lastThrow.validation, undefined);
  assert.equal(masslineThrow._pendingValidations.length, 0);
});

test('X27f2 stale plough pin: a despawned body record is forgotten and a reused id slot inherits no carry or protection', () => {
  const h = createHarness();
  const club = ship(CLUB_ID, { pos: { x: 110, z: 0 }, vel: { x: 0, z: 200 }, mass: 16, generation: 2 });
  h.add(club);
  h.state.tick = 100;
  h.latchClub(club);
  trackPloughReleases(h.state);
  h.state.tick = 101;
  h.state.player.tether.active = false;
  h.state.player.tether.targetId = null;
  trackPloughReleases(h.state);
  assert.equal(isPloughing(h.state, club), true, 'setup: the released body is ploughing');

  // Despawn: the next track forgets every record for the id (pre-fix it skipped
  // the missing body forever, leaving released/speed/spent/killedAt entries).
  h.state.entities.delete(CLUB_ID);
  h.state.entityList = h.state.entityList.filter((e) => e.id !== CLUB_ID);
  h.state.tick = 102;
  trackPloughReleases(h.state);
  const rec = h.state.massline2.plough;
  assert.equal(rec.released[CLUB_ID], undefined, 'released record forgotten at despawn');
  assert.equal(rec.speed[CLUB_ID], undefined, 'carried speed forgotten at despawn');
  assert.equal(rec.generation[CLUB_ID], undefined, 'generation record forgotten at despawn');

  // A successor on the same id slot (next generation) is not ploughing and is
  // queued no carry impulse from the dead body's speed.
  const successor = ship(CLUB_ID, { pos: { x: 110, z: 0 }, vel: { x: 0, z: 150 }, mass: 16, generation: 3 });
  h.state.entities.set(CLUB_ID, successor);
  h.state.entityList.push(successor);
  assert.equal(isPloughing(h.state, successor), false, 'no inherited plough protection');
  h.state.tick = 103;
  successor.vel = { x: 0, z: 90 }; // speed lost, the carry gate trips on contact ticks
  trackPloughReleases(h.state);
  assert.equal(consumePhysicsCommand(successor), null, 'no carry impulse is queued for the successor');
  clearPhysicsAuthority(successor);
});

test('X27f3 stale plough pin (unfavourable ordering): id reused before the first track that observes the release — successor inherits no carry or plough protection', () => {
  // Mutant reasoning: pre-fix, the release stamp read entityById(prevHeld) at
  // transition time. Here that first observing track lands after despawn +
  // reuse, so it stamped the successor's generation (3) and speed (150); the
  // generation guard then compared the successor against itself and passed,
  // isPloughing(successor) was true (hammer-rule scaling keys off it), and
  // once the successor slowed below 150 a carry impulse was queued for a body
  // never thrown. Capturing the latched generation (2) while held stamps 2,
  // so the existing loop forgets the record in the same call that stamps it.
  const h = createHarness();
  const club = ship(CLUB_ID, { pos: { x: 110, z: 0 }, vel: { x: 0, z: 200 }, mass: 16, generation: 2 });
  h.add(club);
  h.state.tick = 100;
  h.latchClub(club);
  trackPloughReleases(h.state); // latched: capture generation 2, no record yet

  // Release, despawn and id-slot reuse all happen before the next track call:
  // the track at tick 102 is the first to observe the release transition.
  h.state.tick = 101;
  h.state.player.tether.active = false;
  h.state.player.tether.targetId = null;
  h.state.entities.delete(CLUB_ID);
  h.state.entityList = h.state.entityList.filter((e) => e.id !== CLUB_ID);
  const successor = ship(CLUB_ID, { pos: { x: 110, z: 0 }, vel: { x: 0, z: 150 }, mass: 16, generation: 3 });
  h.state.entities.set(CLUB_ID, successor);
  h.state.entityList.push(successor);

  h.state.tick = 102;
  trackPloughReleases(h.state);
  const rec = h.state.massline2.plough;
  assert.equal(rec.released[CLUB_ID], undefined, 'record stamped under the latched generation is forgotten in the same call');
  assert.equal(rec.speed[CLUB_ID], undefined, 'the successor speed is never stamped as carried speed');
  assert.equal(rec.generation[CLUB_ID], undefined, 'no stale generation record survives for the successor');
  assert.equal(isPloughing(h.state, successor), false, 'no inherited plough protection / hammer-rule scaling');
  assert.equal(consumePhysicsCommand(successor), null, 'no carry impulse from the first observing track');

  // The speed drop that would trip the carry gate had 150 been stamped.
  h.state.tick = 103;
  successor.vel = { x: 0, z: 90 };
  trackPloughReleases(h.state);
  assert.equal(consumePhysicsCommand(successor), null, 'a successor never thrown gets no carry impulse');
  assert.equal(isPloughing(h.state, successor), false, 'still not ploughing after the speed drop');
  clearPhysicsAuthority(successor);
});

test('X27f4 stale plough pin (overwrite-while-held): a successor reusing the slot while the mirror still names the id never becomes the captured body', () => {
  // Mutant trace (recapture on every held track): tick 100 captures gen 2;
  // tick 101 the slot holds the gen-3 successor and the held block overwrites
  // the capture to 3; tick 102 stamps 3 + successor speed 150, the guard
  // compares the successor against itself and passes — isPloughing true
  // (hammer-rule scaling, whip-recoil scaling), and tick 103's speed drop
  // queues a fabricated carry. Fixed: capture once per attachmentId and
  // never overwrite it; tick 102 stamps 2 and the loop forgets the record
  // in the same call.
  const h = createHarness();
  const club = ship(CLUB_ID, { pos: { x: 110, z: 0 }, vel: { x: 0, z: 200 }, mass: 16, generation: 2 });
  h.add(club);
  h.state.tick = 100;
  h.latchClub(club);
  trackPloughReleases(h.state); // capture gen 2 / club, once

  // Despawn + LIFO id-slot reuse while the tether mirror still names the id.
  h.state.entities.delete(CLUB_ID);
  h.state.entityList = h.state.entityList.filter((e) => e.id !== CLUB_ID);
  const successor = ship(CLUB_ID, { pos: { x: 110, z: 0 }, vel: { x: 0, z: 150 }, mass: 16, generation: 3 });
  h.state.entities.set(CLUB_ID, successor);
  h.state.entityList.push(successor);

  h.state.tick = 101;
  trackPloughReleases(h.state); // still held on the reused slot: no recapture
  const rec = h.state.massline2.plough;
  assert.equal(rec.heldCapture.generation, 2, 'capture is not overwritten by the successor occupant');
  assert.equal(rec.heldCapture.entity, club, 'capture still names the latched body');

  h.state.tick = 102;
  h.state.player.tether.active = false;
  h.state.player.tether.targetId = null;
  trackPloughReleases(h.state);
  assert.equal(rec.released[CLUB_ID], undefined, 'record stamped under gen 2 is forgotten for the gen-3 successor');
  assert.equal(rec.speed[CLUB_ID], undefined, 'successor speed is never stamped as carried speed');
  assert.equal(rec.generation[CLUB_ID], undefined, 'no generation record survives for the successor');
  assert.equal(isPloughing(h.state, successor), false, 'no inherited plough protection / hammer-rule scaling');

  h.state.tick = 103;
  successor.vel = { x: 0, z: 90 }; // the drop that would trip a fabricated carry at stamped 150
  trackPloughReleases(h.state);
  assert.equal(consumePhysicsCommand(successor), null, 'no fabricated carry impulse for a body never thrown');
  assert.equal(isPloughing(h.state, successor), false, 'still not ploughing after the speed drop');
  clearPhysicsAuthority(successor);
});

test('X27f5 stale plough pin (empty-slot retain): despawn while held keeps the capture, and a later refill of the slot does not replace it', () => {
  // Mutant trace (clear or replace the capture when the slot is empty):
  // tick 100 captures gen 2; tick 101 the empty slot clears it; tick 102 the
  // gen-3 successor refills the slot and is captured; tick 103 stamps 3 +
  // speed 150 and the successor ploughs. Fixed: the capture is retained
  // across the empty slot and never overwritten for the same attachmentId,
  // so tick 103 stamps 2 and the loop forgets the successor record.
  const h = createHarness();
  const club = ship(CLUB_ID, { pos: { x: 110, z: 0 }, vel: { x: 0, z: 200 }, mass: 16, generation: 2 });
  h.add(club);
  h.state.tick = 100;
  h.latchClub(club);
  trackPloughReleases(h.state); // capture gen 2 / club

  h.state.entities.delete(CLUB_ID);
  h.state.entityList = h.state.entityList.filter((e) => e.id !== CLUB_ID);
  h.state.tick = 101;
  trackPloughReleases(h.state); // held, slot empty: capture retained, not cleared
  const rec = h.state.massline2.plough;
  assert.equal(rec.heldCapture.generation, 2, 'capture retained while the slot is empty');
  assert.equal(rec.heldCapture.entity, club, 'captured entity retained while the slot is empty');

  const successor = ship(CLUB_ID, { pos: { x: 110, z: 0 }, vel: { x: 0, z: 150 }, mass: 16, generation: 3 });
  h.state.entities.set(CLUB_ID, successor);
  h.state.entityList.push(successor);
  h.state.tick = 102;
  trackPloughReleases(h.state); // held on the refilled slot: still no recapture
  assert.equal(rec.heldCapture.generation, 2, 'refill of the slot does not replace the capture');

  h.state.tick = 103;
  h.state.player.tether.active = false;
  h.state.player.tether.targetId = null;
  trackPloughReleases(h.state);
  assert.equal(rec.released[CLUB_ID], undefined, 'record stamped under gen 2 is forgotten for the gen-3 successor');
  assert.equal(rec.speed[CLUB_ID], undefined, 'successor speed is never stamped as carried speed');
  assert.equal(rec.generation[CLUB_ID], undefined, 'no generation record survives for the successor');
  assert.equal(isPloughing(h.state, successor), false, 'no inherited plough protection / hammer-rule scaling');

  h.state.tick = 104;
  successor.vel = { x: 0, z: 90 };
  trackPloughReleases(h.state);
  assert.equal(consumePhysicsCommand(successor), null, 'no fabricated carry impulse for a body never thrown');
  clearPhysicsAuthority(successor);
});

test('X27f6 stale plough pin (first-track race via attachment record): despawn+reuse before the first held track still stamps the latched generation', () => {
  // Mutant trace (capture from entityById at the first held track, ignoring
  // the attachment record): no track runs while club gen 2 occupies the
  // slot; despawn+reuse puts gen-3 successor there; the first held track at
  // tick 101 captures 3 (and the successor entity); tick 102 stamps 3 +
  // speed 150 and the successor ploughs. Fixed: generation comes preferred
  // from combat.attachments.byId[attachmentId] (targetGeneration 2,
  // targetId matches the held id); the entity is adopted only when its
  // generation matches that record, so the gen-3 successor is not adopted;
  // tick 102 stamps 2 and the loop forgets the record in the same call.
  const h = createHarness();
  const club = ship(CLUB_ID, { pos: { x: 110, z: 0 }, vel: { x: 0, z: 200 }, mass: 16, generation: 2 });
  h.add(club);
  h.state.combat = {
    attachments: {
      byId: { 'att-x27': { id: 'att-x27', targetId: CLUB_ID, targetGeneration: 2, state: 'active' } },
    },
  };
  h.state.tick = 100;
  h.latchClub(club); // deliberately NO track while the club occupies the slot

  h.state.entities.delete(CLUB_ID);
  h.state.entityList = h.state.entityList.filter((e) => e.id !== CLUB_ID);
  const successor = ship(CLUB_ID, { pos: { x: 110, z: 0 }, vel: { x: 0, z: 150 }, mass: 16, generation: 3 });
  h.state.entities.set(CLUB_ID, successor);
  h.state.entityList.push(successor);

  h.state.tick = 101;
  trackPloughReleases(h.state); // first held track, mirror still names the id
  const rec = h.state.massline2.plough;
  assert.equal(rec.heldCapture.generation, 2, 'generation comes from the attachment record, not the successor in the slot');
  assert.equal(rec.heldCapture.entity, null, 'successor entity not adopted: its generation does not match the record');

  h.state.tick = 102;
  h.state.player.tether.active = false;
  h.state.player.tether.targetId = null;
  trackPloughReleases(h.state);
  assert.equal(rec.released[CLUB_ID], undefined, 'record stamped under gen 2 is forgotten for the gen-3 successor');
  assert.equal(rec.speed[CLUB_ID], undefined, 'successor speed is never stamped as carried speed');
  assert.equal(rec.generation[CLUB_ID], undefined, 'no generation record survives for the successor');
  assert.equal(isPloughing(h.state, successor), false, 'no inherited plough protection / hammer-rule scaling');

  h.state.tick = 103;
  successor.vel = { x: 0, z: 90 };
  trackPloughReleases(h.state);
  assert.equal(consumePhysicsCommand(successor), null, 'no fabricated carry impulse for a body never thrown');
  clearPhysicsAuthority(successor);
});

test('X27f7 stale plough pin (generationless): an unstamped successor inherits nothing, while the unstamped latched body itself still ploughs and carries', () => {
  // Mutant traces:
  //  - fallback-to-released-body: capture generation is null, so the tick-102
  //    transition stamps generationOf(successor) = null; null matches null,
  //    the guard passes, and the successor ploughs at its own speed 150.
  //  - overwrite-while-held: the tick-101 held track recaptures the successor
  //    as the captured entity; tick 102 then stamps null for what is now
  //    "the captured entity" and the successor likewise ploughs.
  //  - sentinel-only (no entity memory on the stamped record): the legitimate
  //    unstamped release below still carries, but a post-release unstamped
  //    reuse also matches the stamped null and inherits.
  // Fixed: a generationless capture stamps the sentinel when the released
  // body is not the captured entity (pre-transition reuse forgotten in the
  // same call), stamps null only when they are the same body, and a null-gen
  // record then matches only that captured entity — so neither reuse timing
  // inherits, and the legitimate unstamped body keeps its plough and carry.
  const h = createHarness();
  const club = ship(CLUB_ID, { pos: { x: 110, z: 0 }, vel: { x: 0, z: 200 }, mass: 16, generation: null });
  h.add(club);
  h.state.tick = 100;
  h.latchClub(club);
  trackPloughReleases(h.state); // capture { generation: null, entity: club }

  h.state.entities.delete(CLUB_ID);
  h.state.entityList = h.state.entityList.filter((e) => e.id !== CLUB_ID);
  const successor = ship(CLUB_ID, { pos: { x: 110, z: 0 }, vel: { x: 0, z: 150 }, mass: 16, generation: null });
  h.state.entities.set(CLUB_ID, successor);
  h.state.entityList.push(successor);

  h.state.tick = 101;
  trackPloughReleases(h.state); // held on the reused slot: capture unchanged
  h.state.tick = 102;
  h.state.player.tether.active = false;
  h.state.player.tether.targetId = null;
  trackPloughReleases(h.state);
  const rec = h.state.massline2.plough;
  assert.equal(rec.released[CLUB_ID], undefined, 'generationless reuse before the transition is forgotten (sentinel)');
  assert.equal(rec.speed[CLUB_ID], undefined, 'successor speed is never stamped as carried speed');
  assert.equal(rec.generation[CLUB_ID], undefined, 'no generation record survives for the successor');
  assert.equal(isPloughing(h.state, successor), false, 'an unstamped successor does not inherit from a different captured entity');

  h.state.tick = 103;
  successor.vel = { x: 0, z: 90 };
  trackPloughReleases(h.state);
  assert.equal(consumePhysicsCommand(successor), null, 'no fabricated carry impulse for a body never thrown');
  clearPhysicsAuthority(successor);

  // Legitimate unstamped body (throw-01 fixture shape): same entity released.
  const h2 = createHarness();
  const body = ship(CLUB_ID, { pos: { x: 110, z: 0 }, vel: { x: 0, z: 200 }, mass: 16, generation: null });
  h2.add(body);
  h2.state.tick = 100;
  h2.latchClub(body);
  trackPloughReleases(h2.state);
  h2.state.tick = 101;
  h2.state.player.tether.active = false;
  h2.state.player.tether.targetId = null;
  trackPloughReleases(h2.state);
  const rec2 = h2.state.massline2.plough;
  assert.equal(rec2.generation[CLUB_ID], null, 'legitimate unstamped release stamps no generation');
  assert.equal(isPloughing(h2.state, body), true, 'the unstamped latched body itself still ploughs');

  h2.state.tick = 102;
  body.vel = { x: 0, z: 120 }; // contact took 200 -> 120: carry (200-120)*16 = 1280
  trackPloughReleases(h2.state);
  const carry = consumePhysicsCommand(body);
  assert.ok(carry && carry.impulses.length === 1, 'legitimate unstamped body still gets its carry impulse');
  approx(carry.impulses[0].z, 1280, 'unstamped carry restores the lost speed');
  clearPhysicsAuthority(body);

  // Post-release generationless reuse: despawn the ploughing body, an
  // unstamped successor takes the slot. Null must not match null here:
  // the record remembers the captured entity object itself.
  h2.state.entities.delete(CLUB_ID);
  h2.state.entityList = h2.state.entityList.filter((e) => e.id !== CLUB_ID);
  const successor2 = ship(CLUB_ID, { pos: { x: 110, z: 0 }, vel: { x: 0, z: 150 }, mass: 16, generation: null });
  h2.state.entities.set(CLUB_ID, successor2);
  h2.state.entityList.push(successor2);
  h2.state.tick = 103;
  trackPloughReleases(h2.state);
  assert.equal(rec2.released[CLUB_ID], undefined, 'post-release generationless reuse is forgotten (entity identity)');
  assert.equal(isPloughing(h2.state, successor2), false, 'no inherited plough for the unstamped successor');

  h2.state.tick = 104;
  successor2.vel = { x: 0, z: 90 };
  trackPloughReleases(h2.state);
  assert.equal(consumePhysicsCommand(successor2), null, 'no carry impulse is queued for the unstamped successor');
  clearPhysicsAuthority(successor2);
});

test('X27f8 stale plough pin (pre-track isPloughing guard): a successor reusing the slot between tracks reads not-ploughing before any track observes it', () => {
  // Mutant trace (generationMismatch branch deleted from isPloughing,
  // ploughFlight.js:270): the gen-2 record below is still stamped when the
  // gen-3 successor takes the slot, so the mutant falls through to the
  // flight-window and speed checks — 1 tick elapsed, successor speed 150
  // >= PLOUGH_MIN_SPEED 40 — and returns true, leaving the stale record in
  // place. Live, contact handlers (collisionConsequences.js:1031,1399) ask
  // isPloughing before that tick's trackPloughReleases, so this branch is
  // the only guard on such a pre-track contact: the successor would get
  // hammer-rule scaling for a throw it never made.
  // Why f2-f7 cannot see that mutant: f2 despawns under a track first, so
  // the record is already forgotten (at == null) before its successor
  // exists; f3-f7 call trackPloughReleases with the successor present
  // before asking isPloughing, and the track loop's own generationMismatch
  // check (ploughFlight.js:207) forgets the record first. Fixed: here NO
  // track runs between the swap and the isPloughing call, so only the
  // isPloughing branch itself can answer false and forget the record.
  const h = createHarness();
  const club = ship(CLUB_ID, { pos: { x: 110, z: 0 }, vel: { x: 0, z: 200 }, mass: 16, generation: 2 });
  h.add(club);
  h.state.tick = 100;
  h.latchClub(club);
  trackPloughReleases(h.state); // latched: capture generation 2, no record yet

  h.state.tick = 101;
  h.state.player.tether.active = false;
  h.state.player.tether.targetId = null;
  trackPloughReleases(h.state); // release observed: record stamped under gen 2
  const rec = h.state.massline2.plough;
  assert.equal(rec.released[CLUB_ID], 101, 'setup: release stamped at tick 101');
  assert.equal(rec.speed[CLUB_ID], 200, 'setup: carried speed stamped at 200');
  assert.equal(rec.generation[CLUB_ID], 2, 'setup: record stamped under the latched generation');
  assert.equal(isPloughing(h.state, club), true, 'setup: the released gen-2 body itself is ploughing');

  // Despawn + id-slot reuse between tracks. Deliberately NO
  // trackPloughReleases after the swap: the next isPloughing call is the
  // first code to observe the successor.
  h.state.entities.delete(CLUB_ID);
  h.state.entityList = h.state.entityList.filter((e) => e.id !== CLUB_ID);
  const successor = ship(CLUB_ID, { pos: { x: 110, z: 0 }, vel: { x: 0, z: 150 }, mass: 16, generation: 3 });
  h.state.entities.set(CLUB_ID, successor);
  h.state.entityList.push(successor);
  h.state.tick = 102;
  assert.equal(rec.released[CLUB_ID], 101, 'no track has run since the swap: the stale gen-2 record is still present');
  assert.equal(isPloughing(h.state, successor), false, 'generation mismatch alone answers false, before any track observes the successor');
  assert.equal(rec.released[CLUB_ID], undefined, 'the isPloughing guard forgets the stale released record');
  assert.equal(rec.speed[CLUB_ID], undefined, 'the isPloughing guard forgets the stale carried speed');
  assert.equal(rec.generation[CLUB_ID], undefined, 'the isPloughing guard forgets the stale generation stamp');
  assert.equal(rec.entity[CLUB_ID], undefined, 'the isPloughing guard forgets the stale captured entity');

  // Control: the next track now runs with the successor slowed below the
  // stamped 200 — it must stay not-ploughing and queue no carry impulse.
  h.state.tick = 103;
  successor.vel = { x: 0, z: 90 };
  trackPloughReleases(h.state);
  assert.equal(isPloughing(h.state, successor), false, 'still not ploughing after the observing track');
  assert.equal(consumePhysicsCommand(successor), null, 'no carry impulse is queued for a body never thrown');
  clearPhysicsAuthority(successor);
});

test('X27f9 clear-on-transition pin (fracture rebind): a piece rebound under the same attachment captures and stamps its own generation, ploughs, and carries', () => {
  // Mutant trace (delete `rec.heldCapture = null` at ploughFlight.js:179):
  // tick 100 captures {generation: 2, attachmentId: 'att-x27', entity: club}
  // for the swinging ship. The ship fractures: carryBreakSockets
  // (tetherGameplay.js:1462-1464) retargets the SAME attachment to the
  // piece, attachmentWorlds.js:70-74 moves the mirror targetId to the
  // piece, and attachments.js:1028-1030 restamps that same record to the
  // piece id/generation. Tick 101 is the first track to observe the
  // rebind: prevHeld (ship) !== held (piece), so the transition stamps
  // the ship release and — fixed — clears the capture, letting the held
  // block recapture from the restamped record as {generation: piece,
  // entity: piece}. Mutant: capture-once keyed by attachmentId sees
  // 'att-x27' unchanged and never recaptures, keeping generation 2 /
  // the ship under the same attachment. Tick 102 the pilot cuts the
  // piece loose: fixed stamps the piece generation and it ploughs;
  // mutant stamps generation 2 for the piece id, and the loop's
  // generationMismatch guard (ploughFlight.js:207) forgets that record
  // in the same call — no plough protection, and tick 103's speed drop
  // queues no carry. Why monotonic generations do not save the mutant:
  // the piece generation (5) is newer than the ship's (2), exactly like
  // a slot-reuse successor (f4-f6), so "strictly newer occupant" cannot
  // tell a producer-authorized rebind from an unauthorized reuse. The
  // distinguishing signal is authoritative, not monotonic: the record
  // and mirror were restamped/retargeted to the piece by the fracture
  // producers and prevHeld !== held at the observing track. The guard
  // alone only proves safety (a wrong body never inherits); without
  // the clear it also discards the right body, because the piece
  // release is stamped under a ship generation it can never match.
  const h = createHarness();
  const PIECE_ID = 203;
  const PIECE_GENERATION = 5;
  const club = ship(CLUB_ID, { pos: { x: 110, z: 0 }, vel: { x: 0, z: 200 }, mass: 16, generation: 2 });
  h.add(club);
  const attachment = { id: 'att-x27', targetId: CLUB_ID, targetGeneration: 2, state: 'active' };
  h.state.combat = {
    attachments: {
      byId: { 'att-x27': attachment },
    },
  };
  h.state.tick = 100;
  h.latchClub(club);
  trackPloughReleases(h.state); // capture gen 2 / club under 'att-x27', once
  const rec = h.state.massline2.plough;
  assert.equal(rec.heldCapture.generation, 2, 'setup: capture stamps the swinging ship generation');
  assert.equal(rec.heldCapture.entity, club, 'setup: capture names the swinging ship');

  // Fracture: the hull is gone into the piece, which inherits the swing
  // velocity. The same attachment record is restamped to the piece
  // (attachments.js:1028-1030) and the mirror retargeted to it
  // (attachmentWorlds.js:73, tetherGameplay.js:1463) — same attachmentId.
  const piece = ship(PIECE_ID, { pos: { x: 110, z: 0 }, vel: { x: 0, z: 200 }, mass: 16, generation: PIECE_GENERATION });
  h.add(piece);
  h.state.entities.delete(CLUB_ID);
  h.state.entityList = h.state.entityList.filter((e) => e.id !== CLUB_ID);
  attachment.targetId = PIECE_ID;
  attachment.targetGeneration = PIECE_GENERATION;
  h.state.player.tether.targetId = PIECE_ID;

  h.state.tick = 101;
  trackPloughReleases(h.state); // first track observing the rebind: transition clears, held block recaptures the piece
  assert.equal(rec.heldCapture.attachmentId, 'att-x27', 'same attachmentId across the rebind — a rebind, not a new latch');
  assert.equal(rec.heldCapture.generation, PIECE_GENERATION, 'clear-on-transition recaptures the piece generation from the restamped record');
  assert.equal(rec.heldCapture.entity, piece, 'recapture adopts the piece entity: its generation matches the record');
  assert.equal(rec.released[CLUB_ID], undefined, 'the ship transition stamp is forgotten with the gone hull');

  // The pilot cuts the piece loose.
  h.state.tick = 102;
  h.state.player.tether.active = false;
  h.state.player.tether.targetId = null;
  trackPloughReleases(h.state);
  assert.equal(rec.released[PIECE_ID], 102, 'piece release stamped at the cut tick');
  assert.equal(rec.speed[PIECE_ID], 200, 'carried speed stamped at the piece swing speed');
  assert.equal(rec.generation[PIECE_ID], PIECE_GENERATION, 'the piece stamps its OWN generation, not the ship generation held by the mutant capture');
  assert.equal(isPloughing(h.state, piece), true, 'the piece ploughs pre-drop at 200 WU/s >= PLOUGH_MIN_SPEED 40');

  // Tick 103: a contact took the piece from 200 to 120. The carry hands
  // the lost speed back: (200-120)*16 = 1280 along the piece heading.
  h.state.tick = 103;
  piece.vel = { x: 0, z: 120 };
  trackPloughReleases(h.state);
  assert.equal(isPloughing(h.state, piece), true, 'the piece is still ploughing after the contact speed drop');
  const carry = consumePhysicsCommand(piece);
  assert.ok(carry && carry.impulses.length === 1, 'the speed drop queues the carry impulse for the piece');
  approx(carry.impulses[0].z, 1280, 'carry impulse restores the lost speed along heading');
  approx(carry.impulses[0].x, 0, 'carry impulse has no sideways component');
  clearPhysicsAuthority(piece);
});
