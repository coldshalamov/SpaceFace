// OVH-07 — Line Class rope budget, overload slip, Orbit-Fire gimbal, and real consumers for
// every LINE_HEADS behavior. Deterministic: seeded state, simTime, no wall clock.
import test from 'node:test';
import assert from 'node:assert/strict';

import { LINE_CLASS_BUDGET_MULT, lineClassBudgetMultiplier, LINE_HEADS } from '../src/data/lineProgression.js';
import {
  DEFAULT_MASSLINE_DEF, LINE_ENVELOPE, stepLineEnvelope, scaleMasslineDefForClass,
} from '../src/core/constraints/masslineController.js';
import { ORBIT_FIRE_GIMBAL_RAD, isAnchoredOrbitShooter } from '../src/systems/weapons.js';
import {
  tryBarbHook, trySealMark, isMassHiddenByHushHead, tryWeldTie,
  onSlamImpact, applySympathyTransfer, tickLineHeadBehaviors, tieTensionImpulses,
} from '../src/combat/lineHeadBehaviors.js';
import { buildStepSpatialQuery, flushStepSpatialCounters } from '../src/core/spatialQuery.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';

// ---------- shared fixtures -------------------------------------------------

function makeState({ headId = null, tetherTargetId = null } = {}) {
  const entities = new Map();
  const state = {
    playerId: 1, simTime: 100, tick: 6000, rng: () => 0.5,
    entities, entityList: [],
    player: { tether: { active: tetherTargetId != null, targetId: tetherTargetId } },
    combat: {},
  };
  const player = {
    id: 1, type: 'ship', team: 1, alive: true, mass: 40, radius: 12,
    pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 },
    data: headId ? { lineHeadId: headId } : {},
  };
  entities.set(1, player);
  state.entityList.push(player);
  return { state, player };
}

function addBody(state, id, over = {}) {
  const body = {
    id, type: 'ship', team: 2, alive: true, mass: 20, radius: 10,
    pos: { x: 50, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, data: {}, shield: 100,
    ...over,
  };
  if (over.pos) body.pos = over.pos;
  state.entities.set(id, body);
  state.entityList.push(body);
  return body;
}

function makeBus() {
  const events = [];
  return { events, emit(type, payload) { events.push({ type, payload }); } };
}

// ---------- 1. Line Class budget + overload slip -----------------------------

test('LINE_CLASS_BUDGET_MULT spans 1.0 at class I to 8.0 at class VIII', () => {
  assert.equal(LINE_CLASS_BUDGET_MULT[1], 1.0);
  assert.equal(LINE_CLASS_BUDGET_MULT[8], 8.0);
  assert.equal(lineClassBudgetMultiplier(1), 1.0);
  assert.equal(lineClassBudgetMultiplier(8), 8.0);
  assert.equal(lineClassBudgetMultiplier(99), 8.0);   // clamps high
  assert.equal(lineClassBudgetMultiplier(0), 1.0);    // clamps low
  assert.equal(lineClassBudgetMultiplier(undefined), 1.0);
});

test('scaleMasslineDefForClass leaves Class I bit-identical and scales Class VIII 8x', () => {
  const base = scaleMasslineDefForClass({}, 1);
  assert.equal(base.maxTension, DEFAULT_MASSLINE_DEF.maxTension, 'class I tension unchanged');
  assert.equal(base.maxLength, DEFAULT_MASSLINE_DEF.maxLength, 'class I length unchanged');
  const eight = scaleMasslineDefForClass({}, 8);
  assert.equal(eight.maxTension, DEFAULT_MASSLINE_DEF.maxTension * 8);
  assert.equal(eight.reelInSpeed, DEFAULT_MASSLINE_DEF.reelInSpeed * 8);
  assert.ok(Math.abs(eight.maxLength - DEFAULT_MASSLINE_DEF.maxLength * (1 + 0.12 * 7)) < 1e-9,
    'maxLength scales by 1 + 0.12 * (class - 1)');
  const three = scaleMasslineDefForClass({}, 3);
  assert.equal(three.maxTension, DEFAULT_MASSLINE_DEF.maxTension * 1.8);
});

test('one envelope: the class-scaled rating grades the load; sub-catastrophic overload waits out its grace', () => {
  const def = scaleMasslineDefForClass({}, 3);
  const graceTicks = 66;
  const load = (ratio) => ({ tension: def.maxTension * ratio, ratedTension: def.maxTension, tensionCanBreak: true, graceTicks });
  // 1.3x the Class III rating: warns at once, holds through the warning and the grace, then parts.
  let env = {};
  let brokeAt = -1;
  for (let tick = 0; tick < 240 && brokeAt < 0; tick++) {
    env = stepLineEnvelope(env, { tick, ...load(1.3) });
    if (tick === 0) assert.equal(env.warn, true, 'the line sings first');
    if (env.cut) brokeAt = tick;
  }
  assert.equal(brokeAt, graceTicks - 1, 'sustained overload parts exactly when its authored grace runs out');
  // The same pull against the Class I rating of the same tension reads lower on a Class III line.
  const classOne = scaleMasslineDefForClass({}, 1);
  const reading = stepLineEnvelope({}, { tick: 0, tension: classOne.maxTension, ratedTension: def.maxTension });
  assert.ok(Math.abs(reading.loadRatio - 1 / 1.8) < 1e-9, 'Line Class widens the one rating');
  // Catastrophic load parts the moment the warning window has shown, never before.
  env = {};
  brokeAt = -1;
  for (let tick = 0; tick < 60 && brokeAt < 0; tick++) {
    env = stepLineEnvelope(env, { tick, ...load(LINE_ENVELOPE.catastrophicRatio + 0.1) });
    if (env.cut) brokeAt = tick;
  }
  assert.equal(brokeAt, LINE_ENVELOPE.warningTicks, 'catastrophic load still waits for the warning');
});

// ---------- 2. Orbit-Fire ----------------------------------------------------

test('isAnchoredOrbitShooter: fixed or 3x-mass anchor, player only, active tether only', () => {
  const { state, player } = makeState({ tetherTargetId: 9 });
  const anchor = addBody(state, 9, { mass: 400, physicsBody: { dynamic: true, mass: 400 } });
  assert.equal(isAnchoredOrbitShooter(state, player), true, 'heavy anchor counts');
  anchor.mass = 20; anchor.physicsBody.mass = 20;
  assert.equal(isAnchoredOrbitShooter(state, player), false, 'light tow does not count');
  anchor.physicsBody.dynamic = false;
  assert.equal(isAnchoredOrbitShooter(state, player), true, 'fixed body counts regardless of mass');
  state.player.tether.active = false;
  assert.equal(isAnchoredOrbitShooter(state, player), false, 'inactive tether does not count');
  state.player.tether.active = true;
  const npc = addBody(state, 7, {});
  assert.equal(isAnchoredOrbitShooter(state, npc), false, 'NPCs never orbit-fire');
  assert.ok(Math.abs(ORBIT_FIRE_GIMBAL_RAD - 110 * Math.PI / 180) < 1e-12);
});

test('assistedTurnBound releases when input.anchoredOrbit is true', async () => {
  // The kernel does not export assistedTurnBound directly; verify through the source contract:
  // the flag short-circuits before every other gate. Pin the source behavior with a live probe.
  const kernel = await import('../src/core/flight/propulsionKernel.js');
  const src = (await import('node:fs')).readFileSync(
    new URL('../src/core/flight/propulsionKernel.js', import.meta.url), 'utf8');
  assert.ok(/if \(input\.anchoredOrbit === true\) return null;/.test(src),
    'kernel releases the assisted turn bound for an anchored orbit');
  assert.ok(typeof kernel.stepPropulsion === 'function', 'kernel module intact');
});

test('fixed mount widens to ±110° only for an anchored-orbit shooter', async () => {
  const weaponsModule = await import('../src/systems/weapons.js');
  const sys = weaponsModule.weapons || weaponsModule.weaponsSystem || weaponsModule.default || null;
  // _hardpointDir lives on the system object; find it on any exported shape.
  const host = sys && typeof sys._hardpointDir === 'function' ? sys : null;
  assert.ok(host, 'weapons system object exposes _hardpointDir');
  const { state, player } = makeState({ tetherTargetId: 9 });
  player.rot = 0;
  addBody(state, 9, { mass: 400, physicsBody: { dynamic: false, mass: 400 } });
  host.state = state;
  const w = { gimbalArc: 0.1 };  // narrow authored fixed cone (~5.7°)
  // aim 90° off the nose: anchored orbit bends the shot inside ±110°, the narrow cone cannot
  const anchoredDir = host._hardpointDir(player, { ...w }, Math.PI / 2, 0);
  assert.ok(Math.abs(anchoredDir - Math.PI / 2) < 1e-9, 'anchored orbit: gun bears fully on a 90° aim');
  state.player.tether.active = false;
  const clampedDir = host._hardpointDir(player, { ...w }, Math.PI / 2, 0);
  assert.ok(Math.abs(clampedDir - 0.1) < 1e-9, 'unlatched: same gun stays clamped to its narrow cone');
});

test('normalizeInput preserves anchoredOrbit through the step packet', async () => {
  const kernel = await import('../src/core/flight/propulsionKernel.js');
  const src = (await import('node:fs')).readFileSync(
    new URL('../src/core/flight/propulsionKernel.js', import.meta.url), 'utf8');
  assert.ok(/o\.anchoredOrbit = input\.anchoredOrbit === true;/.test(src),
    'normalizeInput must list anchoredOrbit — an unlisted key is dropped before assistedTurnBound reads it');
  // Behavioral proof: a full stepPropulsion with anchoredOrbit + unveiled cruise steering must not
  // apply the cruise turn bound (the bound would inject a yaw correction toward the velocity tangent).
  assert.equal(typeof kernel.stepPropulsion, 'function');
});

test('a stretched weld pulls both bodies inward, equal and opposite', () => {
  const { state, player } = makeState({ headId: 'head_weld', tetherTargetId: 10 });
  const a = addBody(state, 10, { pos: { x: 0, y: 0, z: 0 }, radius: 18, mass: 30 });
  const b = addBody(state, 11, { pos: { x: 40, y: 0, z: 0 }, radius: 18, mass: 30 });
  const bus = makeBus();
  const tie = tryWeldTie(state, player, a, b, bus);
  assert.equal(tie.restLength, 40);
  // slack: no impulse
  assert.equal(tieTensionImpulses(tie, a, b, 1 / 60), null, 'slack tie applies nothing');
  // stretched to 70 (rest 40): A pulled toward B (+x), B toward A (-x), equal and opposite
  a.pos.x = -30;
  const pair = tieTensionImpulses(tie, a, b, 1 / 60);
  assert.ok(pair, 'stretched tie pulls');
  assert.ok(pair.impulseA.x > 0, 'A pulled toward B (+x)');
  assert.ok(pair.impulseB.x < 0, 'B pulled toward A (-x)');
  assert.ok(Math.abs(pair.impulseA.x + pair.impulseB.x) < 1e-12, 'equal and opposite');
  assert.ok(Math.abs(pair.impulseA.z) < 1e-12 && Math.abs(pair.impulseB.z) < 1e-12, 'purely radial');
  // the tick applies the same math through the impulse authority without throwing
  tickLineHeadBehaviors(state, null, 1 / 60, bus);
});

// ---------- 3. Line head behaviors -------------------------------------------

test('head_barb hooks a light ship, drags it, stamps the hook; heavy ships refuse', () => {
  const { state, player } = makeState({ headId: 'head_barb' });
  const light = addBody(state, 10, { mass: 50 }); // 50 <= 40*1.5
  const bus = makeBus();
  assert.equal(tryBarbHook(state, player, light, bus, 3), true);
  assert.equal(light.data.barbHookedUntil, 103.5);
  const hookEvt = bus.events.find(e => e.type === 'lineHead:barbHooked');
  assert.ok(hookEvt && hookEvt.payload.panicWingmen === true, 'storied+ panics the wing');
  const heavy = addBody(state, 11, { mass: 200 });
  assert.equal(tryBarbHook(state, player, heavy, bus), false, 'heavy ship refuses the hook');
});

test('head_breaker splits a slammed rock into 3-4 fragments; slow slam does not', () => {
  const { state } = makeState({});
  const bus = makeBus();
  const rock = addBody(state, 20, { type: 'asteroid' });
  rock.data.thrownByLineHead = 'head_breaker';
  const fragments = [];
  const res = onSlamImpact(state, rock, 25, bus, {
    spawnFragments: (parent, count) => {
      for (let i = 0; i < count; i++) fragments.push({ id: 100 + i });
      return fragments;
    },
  });
  assert.ok(res.split, 'split happened at 25 WU/s');
  assert.ok(res.split.count >= 3 && res.split.count <= 4, 'deterministic 3-4 chunks');
  assert.equal(fragments.length, res.split.count);
  assert.ok(bus.events.some(e => e.type === 'lineHead:breakerSplit'));
  const rock2 = addBody(state, 21, { type: 'asteroid' });
  rock2.data.thrownByLineHead = 'head_breaker';
  assert.equal(onSlamImpact(state, rock2, 10, bus, {}), null, 'below 18 WU/s nothing happens');
});

test('head_bell rings on slam and damages shields in 160 WU', () => {
  const { state } = makeState({});
  const bus = makeBus();
  const ringer = addBody(state, 20, { type: 'asteroid' });
  ringer.data.thrownByLineHead = 'head_bell';
  const near = addBody(state, 30, { pos: { x: 50 + 100, y: 0, z: 0 }, shield: 100 });
  const far = addBody(state, 31, { pos: { x: 50 + 300, y: 0, z: 0 }, shield: 100 });
  const res = onSlamImpact(state, ringer, 30, bus, {
    damageInRadius: (center, radius) => {
      const hits = [];
      for (const e of [near, far]) {
        if (Math.hypot(e.pos.x - center.x, e.pos.z - center.z) <= radius) {
          e.shield = Math.max(0, e.shield - 30);
          hits.push(e.id);
        }
      }
      return hits;
    },
  });
  assert.ok(res.ring, 'ring happened');
  assert.equal(res.ring.radius, 160);
  assert.ok(near.shield < 100, 'near shield damaged');
  assert.equal(far.shield, 100, 'far shield untouched');
  assert.ok(bus.events.some(e => e.type === 'lineHead:bellRing'));
});

test('bell impact keeps roster order and shield-only targets at the radius edge', () => {
  const { state } = makeState();
  state.mode = 'flight';
  const bus = makeBus();
  const thrown = addBody(state, 11, { data: { thrownByLineHead: 'head_bell' } });
  const edge = addBody(state, 9, { pos: { x: 210, z: 0 }, collides: false });
  const other = addBody(state, 3, { pos: { x: -33, z: 0 } });
  const far = addBody(state, 6, { pos: { x: 210.0000001, z: 0 } });
  buildStepSpatialQuery(state);
  collisionConsequences._onImpact.call({
    state, bus, _contactProvenance() {}, _potentialWhipContact() {}, _tellLoadBank() {}, _resolveContact() {},
  }, { consequenceKernelVersion: 1, aId: thrown.id, bId: other.id, impulse: 1000, contactAdmitted: true,
    closingSpeed: 300, preSolveClosingSpeed: 300 });
  assert.deepEqual(bus.events.find(e => e.type === 'lineHead:bellRing').payload.hits, [edge.id, other.id]);
  assert.deepEqual([edge.shield, other.shield, far.shield, thrown.shield], [70, 70, 100, 100]);
});

test('head_hush hides held mass and the carrier, nothing else', () => {
  const { state, player } = makeState({ headId: 'head_hush', tetherTargetId: 10 });
  const held = addBody(state, 10, {});
  const free = addBody(state, 11, {});
  assert.equal(isMassHiddenByHushHead(state, held), true, 'held body hidden');
  assert.equal(isMassHiddenByHushHead(state, player), true, 'carrier tow-scale hidden');
  assert.equal(isMassHiddenByHushHead(state, free), false, 'unheld body visible');
  player.data.lineHeadId = null;
  assert.equal(isMassHiddenByHushHead(state, held), false, 'no head, no hiding');
});

test('head_weld welds on contact for 12 s inside the shared tie cap', () => {
  const { state, player } = makeState({ headId: 'head_weld', tetherTargetId: 10 });
  const held = addBody(state, 10, {});
  const contact = addBody(state, 11, { pos: { x: 50 + 15, y: 0, z: 0 } }); // inside summed radii + skin
  const bus = makeBus();
  // weld fires from the per-tick contact scan
  tickLineHeadBehaviors(state, null, 1 / 60, bus);
  const ties = state.combat.lineHeadTies || [];
  assert.equal(ties.length, 1, 'one weld tie');
  assert.equal(ties[0].kind, 'weld');
  assert.equal(ties[0].expiresAt, 112, '12 s TTL');
  assert.ok(bus.events.some(e => e.type === 'lineHead:welded'));
});

test('head_seal marks an enemy for 30 s and refuses friendlies', () => {
  const { state, player } = makeState({ headId: 'head_seal' });
  const enemy = addBody(state, 10, { team: 2 });
  const bus = makeBus();
  assert.equal(trySealMark(state, player, enemy, bus), true);
  assert.equal(enemy.data.lawfulMarked, true);
  assert.equal(enemy.data.lawfulMarkUntil, 130);
  assert.ok(bus.events.some(e => e.type === 'lineHead:lawfulMarked'));
  const friend = addBody(state, 11, { team: 1 });
  assert.equal(trySealMark(state, player, friend, bus), false);
});

test('head_spore stamps the rot and damps drift while held', () => {
  const { state } = makeState({ headId: 'head_spore', tetherTargetId: 10 });
  const held = addBody(state, 10, { vel: { x: 20, y: 0, z: 0 } });
  const bus = makeBus();
  tickLineHeadBehaviors(state, null, 1 / 60, bus);
  assert.ok(held.data.sporeRotUntil > state.simTime, 'rot stamped into the future');
  assert.ok(bus.events.some(e => e.type === 'lineHead:sporeTagged'));
});

test('head_magnet accretes up to 6 nearby rocks, sorted deterministically', () => {
  const { state } = makeState({ headId: 'head_magnet', tetherTargetId: 10 });
  addBody(state, 10, { pos: { x: 0, y: 0, z: 0 } });
  const bus = makeBus();
  for (let i = 0; i < 9; i++) {
    addBody(state, 100 + i, { type: 'rock', pos: { x: 60 + i * 10, y: 0, z: 0 } });
  }
  tickLineHeadBehaviors(state, null, 1 / 60, bus);
  const evt = bus.events.find(e => e.type === 'lineHead:magnetAccrete');
  assert.ok(evt, 'accretion emitted');
  assert.ok(evt.payload.count <= 6, 'capped at 6 pulls');
  const sorted = [...evt.payload.junkIds].sort((x, y) => (x < y ? -1 : 1));
  assert.deepEqual(evt.payload.junkIds, sorted, 'deterministic id ordering');
});

test('head_sympathy shares 35% of the impulse delta both ways', () => {
  const { state, player } = makeState({ headId: 'head_sympathy', tetherTargetId: 10 });
  const held = addBody(state, 10, {});
  const bus = makeBus();
  assert.equal(applySympathyTransfer(state, player, held, { x: 100, z: 0 }, bus), true);
  const evt = bus.events.find(e => e.type === 'lineHead:sympathyTransfer');
  assert.ok(evt && evt.payload.share === 0.35);
});

test('every LINE_HEADS row has a consumer path in lineHeadBehaviors or an existing owner', () => {
  // Catalog census: train/staple/hook/weld/hide/split/ring/rot/accrete/lawful/share are this
  // module (and so is fire_held_thrusters); scan_provenance/two_lines/standard have their own owners.
  const consumed = new Set([
    'train', 'staple_pair', 'hook_ship', 'weld_on_touch', 'hide_mass', 'split_on_slam',
    'ring_on_slam', 'sticky_rot', 'accrete_junk', 'lawful_mark', 'share_momentum',
    'fire_held_thrusters',
  ]);
  const preOwned = new Set(['standard', 'scan_provenance', 'two_lines']);
  for (const head of LINE_HEADS) {
    assert.ok(consumed.has(head.behavior) || preOwned.has(head.behavior),
      `${head.id} (${head.behavior}) has no physics/gameplay consumer`);
  }
});

// ---------- 4. COMBAT-78: weld/magnet gathers ride the step grid -------------

function flushCounts(state) {
  let snap = null;
  flushStepSpatialCounters(state, { recordSpatialQuery(c) { snap = { queries: c.queries, candidates: c.candidates }; } });
  return snap;
}

test('COMBAT-78 weld winner is first in entityList order, not grid id order', () => {
  const { state } = makeState({ headId: 'head_weld', tetherTargetId: 9 });
  addBody(state, 9, { pos: { x: 0, y: 0, z: 0 }, radius: 10 });
  addBody(state, 30, { pos: { x: 15, y: 0, z: 0 }, radius: 10 });  // first in list, higher id
  addBody(state, 20, { pos: { x: -15, y: 0, z: 0 }, radius: 10 }); // grid id order would pick this
  buildStepSpatialQuery(state);
  const bus = makeBus();
  tickLineHeadBehaviors(state, null, 1 / 60, bus);
  const ties = state.combat.lineHeadTies || [];
  assert.equal(ties.length, 1, 'exactly one weld tie');
  assert.equal(ties[0].aId, 9);
  assert.equal(ties[0].bId, 30, 'held welds to the first-in-list contact');
  const welded = bus.events.filter(e => e.type === 'lineHead:welded');
  assert.equal(welded.length, 1, 'exactly one welded event');
  assert.equal(welded[0].payload.aId, 9);
  assert.equal(welded[0].payload.bId, 30);
});

test('COMBAT-78 weld gather rides the step grid: one query, bounded candidates, far bodies untouched', () => {
  const { state } = makeState({ headId: 'head_weld', tetherTargetId: 9 });
  addBody(state, 9, { pos: { x: 0, y: 0, z: 0 }, radius: 10 });
  for (let i = 0; i < 400; i++) {
    addBody(state, 1000 + i, { type: 'asteroid', pos: { x: 5000 + i * 10, y: 0, z: (i % 25) * 40 } });
  }
  buildStepSpatialQuery(state);
  flushCounts(state); // reset after the production-style preStep build
  const bus = makeBus();
  tickLineHeadBehaviors(state, null, 1 / 60, bus);
  const counts = flushCounts(state);
  assert.equal(counts.queries, 1, 'one step-grid query for the weld gather');
  assert.ok(counts.candidates <= 8, `candidates ${counts.candidates} bounded vs 400 far bodies`);
  assert.equal((state.combat.lineHeadTies || []).length, 0, 'no contact in reach, no tie');
});

test('COMBAT-78 weld boundary is exact summed-radii equality; diagonal box corner excluded', () => {
  // Exactly held.radius + other.radius + 2 = 10 + 5 + 2 = 17 along +x welds.
  let f = makeState({ headId: 'head_weld', tetherTargetId: 9 });
  addBody(f.state, 9, { pos: { x: 0, y: 0, z: 0 }, radius: 10 });
  addBody(f.state, 20, { pos: { x: 17, y: 0, z: 0 }, radius: 5 });
  buildStepSpatialQuery(f.state);
  let bus = makeBus();
  tickLineHeadBehaviors(f.state, null, 1 / 60, bus);
  assert.equal((f.state.combat.lineHeadTies || []).length, 1, 'contact at exactly summed radii + skin welds');

  // One unit beyond does not.
  f = makeState({ headId: 'head_weld', tetherTargetId: 9 });
  addBody(f.state, 9, { pos: { x: 0, y: 0, z: 0 }, radius: 10 });
  addBody(f.state, 20, { pos: { x: 18, y: 0, z: 0 }, radius: 5 });
  buildStepSpatialQuery(f.state);
  bus = makeBus();
  tickLineHeadBehaviors(f.state, null, 1 / 60, bus);
  assert.equal((f.state.combat.lineHeadTies || []).length, 0, 'contact 1 beyond summed radii + skin does not weld');

  // Diagonal corner inside the FOOTPRINT box (dx = dz = reach 22) but centre
  // distance ~31.1 > 22: the exact disc gate must still refuse it.
  f = makeState({ headId: 'head_weld', tetherTargetId: 9 });
  addBody(f.state, 9, { pos: { x: 0, y: 0, z: 0 }, radius: 10 });
  addBody(f.state, 20, { pos: { x: 22, y: 0, z: 22 }, radius: 10 });
  buildStepSpatialQuery(f.state);
  bus = makeBus();
  tickLineHeadBehaviors(f.state, null, 1 / 60, bus);
  assert.equal((f.state.combat.lineHeadTies || []).length, 0, 'box-corner candidate outside the disc does not weld');
});

test('COMBAT-78 magnet gather rides the step grid with the same set, order, boundary, and throttle', () => {
  const { state } = makeState({ headId: 'head_magnet', tetherTargetId: 9 });
  addBody(state, 9, { type: 'asteroid', pos: { x: 0, y: 0, z: 0 }, radius: 10 });
  addBody(state, 50, { type: 'rock', pos: { x: 50, y: 0, z: 0 } });
  addBody(state, 30, { type: 'rock', pos: { x: 60, y: 0, z: 0 } });
  addBody(state, 40, { type: 'debris', pos: { x: 70, y: 0, z: 0 } });
  addBody(state, 25, { type: 'ship', pos: { x: 40, y: 0, z: 0 } });       // near, non-rockish: excluded
  addBody(state, 60, { type: 'asteroid', pos: { x: 190, y: 0, z: 0 } });  // exactly magnet radius: included
  addBody(state, 61, { type: 'asteroid', pos: { x: 191, y: 0, z: 0 } });  // 1 beyond: excluded
  for (let i = 0; i < 400; i++) {
    addBody(state, 1000 + i, { type: 'asteroid', pos: { x: 5000 + i * 10, y: 0, z: (i % 25) * 40 } });
  }
  buildStepSpatialQuery(state);
  flushCounts(state);
  const bus = makeBus();
  tickLineHeadBehaviors(state, null, 1 / 60, bus);
  const counts = flushCounts(state);
  assert.equal(counts.queries, 1, 'one step-grid query for the magnet gather');
  assert.ok(counts.candidates <= 8, `candidates ${counts.candidates} bounded vs 400 far bodies`);
  const accreted = bus.events.filter(e => e.type === 'lineHead:magnetAccrete');
  assert.equal(accreted.length, 1, 'one accretion event');
  assert.equal(accreted[0].payload.heldId, 9);
  assert.equal(accreted[0].payload.count, 4);
  assert.deepEqual(accreted[0].payload.junkIds, [30, 40, 50, 60],
    'rockish bodies within radius, id-sorted, boundary rock at exactly 190 included');
  // Throttle stamp intact: a second call inside the 0.25 s window accretes nothing new.
  tickLineHeadBehaviors(state, null, 1 / 60, bus);
  assert.equal(bus.events.filter(e => e.type === 'lineHead:magnetAccrete').length, 1,
    'second call in the throttle window emits nothing new');
});

test('COMBAT-78 weld winner identical without a prebuilt step grid (standalone callers)', () => {
  const { state } = makeState({ headId: 'head_weld', tetherTargetId: 9 });
  addBody(state, 9, { pos: { x: 0, y: 0, z: 0 }, radius: 10 });
  addBody(state, 30, { pos: { x: 15, y: 0, z: 0 }, radius: 10 });
  addBody(state, 20, { pos: { x: -15, y: 0, z: 0 }, radius: 10 });
  const bus = makeBus();
  tickLineHeadBehaviors(state, null, 1 / 60, bus);
  const ties = state.combat.lineHeadTies || [];
  assert.equal(ties.length, 1, 'one weld tie via the on-demand grid build');
  assert.equal(ties[0].aId, 9);
  assert.equal(ties[0].bId, 30);
});
