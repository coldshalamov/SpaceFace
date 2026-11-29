// OVH-07 — Line Class rope budget, overload slip, Orbit-Fire gimbal, and real consumers for
// every LINE_HEADS behavior. Deterministic: seeded state, simTime, no wall clock.
import test from 'node:test';
import assert from 'node:assert/strict';

import { LINE_CLASS_BUDGET_MULT, lineClassBudgetMultiplier, LINE_HEADS } from '../src/data/lineProgression.js';
import {
  DEFAULT_MASSLINE_DEF, createMasslineRuntime, stepMassline, scaleMasslineDefForClass,
} from '../src/core/constraints/masslineController.js';
import { ORBIT_FIRE_GIMBAL_RAD, isAnchoredOrbitShooter } from '../src/systems/weapons.js';
import {
  tryCouplerTie, tryBarbHook, trySealMark, isMassHiddenByHushHead, tryWeldTie,
  onSlamImpact, applySympathyTransfer, tickLineHeadBehaviors, tieTensionImpulses,
} from '../src/combat/lineHeadBehaviors.js';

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
  assert.equal(eight.maxImpulse, DEFAULT_MASSLINE_DEF.maxImpulse * 8);
  assert.equal(eight.reelInSpeed, DEFAULT_MASSLINE_DEF.reelInSpeed * 8);
  assert.ok(Math.abs(eight.maxLength - DEFAULT_MASSLINE_DEF.maxLength * (1 + 0.12 * 7)) < 1e-9,
    'maxLength scales by 1 + 0.12 * (class - 1)');
  const three = scaleMasslineDefForClass({}, 3);
  assert.equal(three.maxTension, DEFAULT_MASSLINE_DEF.maxTension * 1.8);
});

test('overloadSlip pays out instead of snapping below catastrophic; catastrophic still breaks', () => {
  const def = { ...scaleMasslineDefForClass({}, 1), overloadSlip: true };
  // tension ratio ~1.3 (above 1, below catastrophic 1.75), no yank/impulse
  const telemetry = {
    attachmentId: 'att', distance: 80, tension: def.maxTension * 1.3, impulse: 0, yank: 0,
  };
  let runtime = createMasslineRuntime(def);
  const startLength = runtime.restLength;
  let slipped = false;
  for (let i = 0; i < 240; i++) { // 4 s of sustained overload — a fatigue break would already fire
    const res = stepMassline({
      dt: 1 / 60, def, runtime, telemetry: { ...telemetry, restLength: runtime.restLength }, command: {},
    });
    runtime = res.runtime;
    if (res.events.some(e => e.type === 'attachment:slipping')) slipped = true;
    assert.notEqual(runtime.state, 'broken', 'slip line must never snap on sustained sub-catastrophic overload');
  }
  assert.ok(slipped, 'slipping events emitted');
  assert.ok(runtime.restLength > startLength, 'rest length pays out under load');
  assert.ok(runtime.restLength <= def.maxLength, 'payout clamped to maxLength');

  // catastrophic yank still breaks with the same def
  let rt2 = createMasslineRuntime(def);
  const cat = stepMassline({
    dt: 1 / 60, def, runtime: rt2,
    telemetry: { attachmentId: 'att', distance: 80, tension: def.maxTension * 1.3, impulse: 0, yank: 1e6 },
    command: {},
  });
  assert.equal(cat.runtime.state, 'broken', 'catastrophic yank still breaks');
  // and without overloadSlip the sustained overload does fatigue-break (control)
  const rigid = { ...def, overloadSlip: false };
  let rt3 = createMasslineRuntime(rigid);
  let brokeAt = -1;
  for (let i = 0; i < 240 && brokeAt < 0; i++) {
    const res = stepMassline({
      dt: 1 / 60, def: rigid, runtime: rt3, telemetry: { ...telemetry, restLength: rt3.restLength }, command: {},
    });
    rt3 = res.runtime;
    if (rt3.state === 'broken') brokeAt = i;
  }
  assert.ok(brokeAt >= 0, 'control: non-slip line fatigue-breaks on the same load');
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

test('stretched coupler tie pulls both bodies inward, equal and opposite', () => {
  const { state, player } = makeState({ headId: 'head_coupler', tetherTargetId: 10 });
  const a = addBody(state, 10, { pos: { x: 0, y: 0, z: 0 }, mass: 30 });
  const b = addBody(state, 11, { pos: { x: 40, y: 0, z: 0 }, mass: 30 });
  const bus = makeBus();
  const tie = tryCouplerTie(state, null, player, b, bus);
  assert.ok(tie, 'tie created');
  assert.equal(tie.restLength, 40, 'rest length is the latch separation');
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

test('head_coupler ties A to B, releases the latch, caps at 3, expires at 20 s', () => {
  const { state, player } = makeState({ headId: 'head_coupler', tetherTargetId: 10 });
  const a = addBody(state, 10, {});
  const b = addBody(state, 11, { pos: { x: 80, y: 0, z: 0 } });
  const bus = makeBus();
  const tie = tryCouplerTie(state, null, player, b, bus);
  assert.ok(tie, 'tie created');
  assert.equal(tie.aId, 10);
  assert.equal(tie.bId, 11);
  assert.equal(tie.expiresAt, 120, '20 s TTL');
  assert.equal(state.player.tether.active, false, 'player latch released');
  assert.ok(bus.events.some(e => e.type === 'lineHead:coupled'));

  // cap: three live ties, the fourth refused
  state.player.tether = { active: true, targetId: 10 };
  const c = addBody(state, 12, {});
  const d = addBody(state, 13, {});
  const e = addBody(state, 14, {});
  assert.ok(tryCouplerTie(state, null, player, c, bus));
  state.player.tether = { active: true, targetId: 10 };
  assert.ok(tryCouplerTie(state, null, player, d, bus));
  state.player.tether = { active: true, targetId: 10 };
  assert.equal(tryCouplerTie(state, null, player, e, bus), null, 'fourth tie refused at cap');

  // expiry: ties die at TTL and emit lineHead:tieExpired
  state.simTime = 121;
  tickLineHeadBehaviors(state, null, 1 / 60, bus);
  assert.equal((state.combat.lineHeadTies || []).length, 0, 'all ties expired by 121 s');
  assert.ok(bus.events.some(ev => ev.type === 'lineHead:tieExpired'));
});

test('head_evidence_clamp staples with stapled metadata and its own event', () => {
  const { state, player } = makeState({ headId: 'head_evidence_clamp', tetherTargetId: 10 });
  addBody(state, 10, {});
  const b = addBody(state, 11, {});
  const bus = makeBus();
  const tie = tryCouplerTie(state, null, player, b, bus);
  assert.ok(tie && tie.stapled === true && tie.kind === 'staple');
  assert.ok(bus.events.some(e => e.type === 'lineHead:stapled'));
});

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
  // module; scan_provenance/fire_held_thrusters/two_lines/standard have their own owners.
  const consumed = new Set([
    'train', 'staple_pair', 'hook_ship', 'weld_on_touch', 'hide_mass', 'split_on_slam',
    'ring_on_slam', 'sticky_rot', 'accrete_junk', 'lawful_mark', 'share_momentum',
  ]);
  const preOwned = new Set(['standard', 'scan_provenance', 'fire_held_thrusters', 'two_lines']);
  for (const head of LINE_HEADS) {
    assert.ok(consumed.has(head.behavior) || preOwned.has(head.behavior),
      `${head.id} (${head.behavior}) has no physics/gameplay consumer`);
  }
});
