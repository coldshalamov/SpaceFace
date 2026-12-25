// Telepathic tether aim contracts: dynamic aim-vs-proximity weighting, flyby urgency,
// large-station painting, helm-assist turnIntentFromAim immunity, cursor-move wake, and
// margin-scaled preview stability across asteroids, ships, stations, and salvage.

import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createAttachmentService } from '../src/combat/attachments.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';
import {
  aimAffinity,
  createAimField,
  rankMasslineIntent,
  stabilizeMasslineSelection,
} from '../src/combat/masslineTargetScoring.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';

const DT = 1 / 60;

const mkPlayer = (overrides = {}) => ({
  id: 1,
  type: 'ship',
  team: 0,
  alive: true,
  pos: { x: 0, z: 0 },
  vel: { x: 0, z: 0 },
  rot: 0,
  radius: 8,
  mass: 200,
  maxSpeed: 218,
  flags: {},
  data: { combat: {}, weapons: [] },
  ...overrides,
});

const mkBody = (id, type, x, z, overrides = {}) => ({
  id,
  type,
  alive: true,
  team: overrides.team ?? null,
  pos: { x, z },
  vel: { x: overrides.vx ?? 0, z: overrides.vz ?? 0 },
  radius: overrides.radius ?? 14,
  mass: overrides.mass ?? 500,
  collides: overrides.collides ?? true,
  flags: {},
  data: overrides.data || {},
});

function buildLiveHarness(contacts, options = {}) {
  const player = mkPlayer(options.player);
  const entityList = [player, ...contacts];
  const entities = new Map(entityList.map((e) => [e.id, e]));
  const state = {
    mode: 'flight',
    simTime: options.simTime ?? 1,
    tick: options.tick ?? 60,
    playerId: player.id,
    player: {
      heat: 0,
      targetId: null,
      tether: { active: false, targetId: null, strain: 0, load: 0, attachmentId: null, restLength: 0, phase: 'slack' },
      flybyFocus: { active: false, targetId: null },
    },
    entities,
    entityList,
    nav: { route: null, waypoint: null, autopilot: { targetEntityId: null } },
    input: {
      aimWorld: options.aimWorld || { x: 180, z: 0 },
      aimAngle: options.aimAngle ?? 0,
      aimIntentActive: options.aimIntentActive ?? true,
      aimFromStick: options.aimFromStick ?? false,
      pointerScreen: { active: options.aimIntentActive ?? true, x: 0, y: 0 },
      turnIntent: options.turnIntent ?? 0,
      turnIntentFromAim: options.turnIntentFromAim ?? false,
      moveX: options.moveX ?? 0,
      moveZ: options.moveZ ?? 1,
      actions: { tetherFire: false, tetherCut: false, reelDelta: 0 },
    },
    combat: null,
  };
  ensureCombatState(state);
  const bus = createBus();
  const latched = [];
  bus.on('tether:latched', (ev) => latched.push(ev));
  const catalog = createCombatCatalog();
  const helpers = {
    combatPhysics: {
      createAttachment: (input) => ({ id: input.attachmentId, ...input }),
      cutAttachment: () => true,
      setAttachmentReel: () => true,
      getAttachmentTelemetry: () => null,
    },
  };
  const attachments = createAttachmentService({ state, catalog, helpers, bus });
  const kernel = { attachments, catalog: { attachments: catalog.attachments } };
  const system = Object.assign({}, tetherGameplay);
  system.init({
    state,
    bus,
    helpers,
    registry: { get: (n) => (n === 'actions' || n === 'combat' ? { kernel } : null) },
  });
  return { state, player, system, latched };
}

function step(h, mutate) {
  if (mutate) mutate(h.state);
  h.system.update(DT, h.state);
  h.state.tick += 1;
  h.state.simTime += DT;
}

test('intent model: flying fast past a close rock beats a far rock under an idling cursor, while dead-centre on the far rock flips cleanly to it', () => {
  const player = mkPlayer({ vel: { x: 120, z: 0 } });
  const nearRock = mkBody('near', 'asteroid', 75, 25);
  const farRock = mkBody('far', 'asteroid', 310, -25);

  // Cursor resting ahead in open space, slightly angled toward farRock (typical helm-assist flyby).
  const flyby = rankMasslineIntent(player, [nearRock, farRock], {
    maxRange: 390,
    aim: { active: true, point: { x: 180, z: -15 }, heading: { x: 1, z: 0 } },
    reachAllowanceOf: (e) => e.radius,
  });
  assert.equal(flyby[0].id, 'near', 'flying past a close rock with cursor idling ahead prefers the close rock');

  // Now deliberately place the cursor dead-centre on the far rock (within its radius).
  const aimed = rankMasslineIntent(player, [nearRock, farRock], {
    maxRange: 390,
    aim: { active: true, point: { x: 310, z: -25 }, heading: { x: 1, z: 0 } },
    reachAllowanceOf: (e) => e.radius,
  });
  assert.equal(aimed[0].id, 'far', 'putting the cursor dead-centre on the far rock flips decisively to it');
  assert.ok(aimed[0].reasons.deadCentre > 0.9,
    'dead-centre cursor hit on the far rock records strong dead-centre precision');
});

test('imminent flyby vs stationary aim: moving fast widens acceptance for a close pass on the aim side, while stationary aim keeps the strict cone', () => {
  // Close rock sits ~41 deg off-edge from the aim ray (just outside the stationary 38 deg cone,
  // still strictly on the aim side); far rock is off-ray enough that fast fly-by grabs the close pass.
  const passRock = mkBody('pass', 'asteroid', 70, 50);
  const farRock = mkBody('far', 'asteroid', 260, -70);
  const aim = { active: true, point: { x: 170, z: -20 }, heading: { x: 1, z: 0 } };

  const flying = rankMasslineIntent(mkPlayer({ vel: { x: 170, z: 0 } }), [passRock, farRock], {
    maxRange: 390, aim, reachAllowanceOf: (e) => e.radius,
  });
  assert.equal(flying[0].id, 'pass', 'fast flyby past a close rock on the aim side grabs the close pass');

  const stationary = rankMasslineIntent(mkPlayer({ vel: { x: 0, z: 0 } }), [passRock, farRock], {
    maxRange: 390, aim, reachAllowanceOf: (e) => e.radius,
  });
  assert.equal(stationary[0].id, 'far', 'stationary aim toward the far rock picks the far rock');
});

test('stations and giant asteroids remain cleanly paintable anywhere on their hull while a fast close pass beats a far station', () => {
  const player = mkPlayer({ vel: { x: 60, z: 0 } });
  const nearRock = mkBody('rock', 'asteroid', 70, 50);
  const station = mkBody('station', 'station', 260, -20, { radius: 130, mass: 80000 });

  // Cursor near the station's rim (still inside radius 130): must paint the station over the closer side rock.
  const rim = rankMasslineIntent(player, [nearRock, station], {
    maxRange: 390,
    aim: { active: true, point: { x: 170, z: -50 }, heading: { x: 1, z: 0 } },
    reachAllowanceOf: (e) => e.radius,
  });
  assert.equal(rim[0].id, 'station', 'clicking the rim of a giant station paints the station');
  assert.equal(rim[0].reasons.context.source, 'cursor-paint');

  // Flying fast past a close hostile ship with cursor idling ahead in empty space short of a far station:
  // the close ship wins (no accidental far-station hijack).
  const closeShip = mkBody('ship', 'ship', 75, 25, { radius: 12, mass: 300, team: 1 });
  const farStation = mkBody('farStn', 'station', 330, 0, { radius: 80, mass: 50000 });
  const shipFlyby = rankMasslineIntent(mkPlayer({ vel: { x: 150, z: 0 } }), [closeShip, farStation], {
    maxRange: 390,
    aim: { active: true, point: { x: 190, z: 0 }, heading: { x: 1, z: 0 } },
    isHostile: (e) => e.team === 1,
    reachAllowanceOf: (e) => e.radius,
  });
  assert.equal(shipFlyby[0].id, 'ship', 'a close ship you fly fast past beats a far station under an idling cursor');
});

test('collinear bodies and radial monotonicity: nearer wins along a shared ray unless cursor is dead-centre on the farther body', () => {
  const player = mkPlayer({ vel: { x: 40, z: 0 } });
  const near = mkBody('near', 'asteroid', 110, 0);
  const far = mkBody('far', 'asteroid', 280, 0);
  const pickAt = (x) => rankMasslineIntent(player, [near, far], {
    maxRange: 390,
    aim: { active: true, point: { x, z: 0 }, heading: { x: 1, z: 0 } },
    reachAllowanceOf: (e) => e.radius,
  })[0].id;

  assert.equal(pickAt(70), 'near', 'cursor short of both collinear bodies takes the nearer one');
  assert.equal(pickAt(160), 'near', 'cursor between them takes the nearer one');
  assert.equal(pickAt(240), 'near', 'cursor still in open space (outside far radius) keeps the nearer one');
  assert.equal(pickAt(280), 'far', 'cursor dead-centre on far (within its radius) takes the farther one');

  // Monotonic radial decay (no ray-undamping inversion as cursor moves outward past a rock).
  const single = mkBody('rock', 'asteroid', 150, 0, { radius: 14 });
  const misses = [0, 10, 29, 60, 120, 240];
  const aims = misses.map((m) => aimAffinity(
    createAimField(player, { active: true, point: { x: 150 + 14 + m, z: 0 } }),
    player,
    single,
  ).aim);
  for (let i = 1; i < aims.length; i++) {
    assert.ok(aims[i] < aims[i - 1],
      `aim affinity must decrease strictly with miss distance: ${aims.map((v) => v.toFixed(3)).join(' > ')}`);
  }
});

test('hemisphere hard gate and gamepad stick ray preference', () => {
  // Stationary player pointing straight at a far rock ahead: a closer rock behind their back is hard-gated out.
  const behind = mkBody('behind', 'asteroid', -90, 20);
  const ahead = mkBody('ahead', 'asteroid', 280, 0);
  const fwd = rankMasslineIntent(mkPlayer(), [behind, ahead], {
    maxRange: 390,
    aim: { active: true, point: { x: 140, z: 0 }, heading: { x: 1, z: 0 } },
    reachAllowanceOf: (e) => e.radius,
  });
  assert.equal(fwd[0].id, 'ahead', 'pointing straight at a solitary rock ahead beats a closer rock behind you');
  assert.equal(fwd.find((r) => r.id === 'behind').score, 0, 'the rock behind the ship is hard-gated to 0');

  // Gamepad stick defines an aim ray direction (not a world depth click): along the same ray the nearer body wins.
  const near = mkBody('near', 'asteroid', 110, 0);
  const far = mkBody('far', 'asteroid', 290, 0);
  const halfStick = rankMasslineIntent(mkPlayer({ vel: { x: 40, z: 0 } }), [near, far], {
    maxRange: 390,
    aim: { active: true, fromStick: true, point: { x: 130, z: 0 }, heading: { x: 1, z: 0 } },
    reachAllowanceOf: (e) => e.radius,
  });
  const fullStick = rankMasslineIntent(mkPlayer({ vel: { x: 40, z: 0 } }), [near, far], {
    maxRange: 390,
    aim: { active: true, fromStick: true, point: { x: 300, z: 0 }, heading: { x: 1, z: 0 } },
    reachAllowanceOf: (e) => e.radius,
  });
  assert.equal(halfStick[0].id, 'near');
  assert.equal(fullStick[0].id, 'near');
});

test('ally rescue: damped during vague flight, latchable when directly painted', () => {
  const ally = mkBody('ally', 'ship', 140, -40, { team: 0 });
  const foe = mkBody('foe', 'ship', 220, 90, { team: 1 });
  const painted = rankMasslineIntent(mkPlayer(), [ally, foe], {
    maxRange: 390,
    aim: { active: true, point: { x: 140, z: -40 } },
    isHostile: (e) => e.team === 1,
    ownershipOf: (e) => (e.id === 'ally' ? 'ally' : 'hostile'),
    reachAllowanceOf: (e) => e.radius,
  });
  assert.equal(painted[0].id, 'ally', 'pointing squarely at a friendly ship allows tow-rescue');
});

test('helm-assist regression: cursor-derived turnIntentFromAim never triggers a sideways massive-anchor hijack', () => {
  // Default helm-assist sets turnIntentFromAim=true while the nose slews toward the mouse.
  // A massive rock off to the right must NOT steal the latch from a close ship the player is passing.
  const closeShip = mkBody(10, 'ship', 95, -10, { radius: 12, mass: 300, team: 1, data: { ai: { huntPlayer: true } } });
  const sideAnchor = mkBody(11, 'asteroid', 165, 130, { radius: 34, mass: 6000 });
  const h = buildLiveHarness([closeShip, sideAnchor], {
    player: { vel: { x: 100, z: 0 } },
    aimWorld: { x: 160, z: 20 },       // cursor idling slightly right of nose in open space
    aimIntentActive: true,
    turnIntent: 0.9,                   // nose slewing right behind cursor
    turnIntentFromAim: true,
  });
  for (let i = 0; i < 6; i++) step(h);
  // Pointer-first F (994dcc8fb1, dce4030045): an active cursor in open space previews
  // no-target instead of intent-ranking; the missed-press catch (31219b4f33) is what
  // takes the nearest surface on the press. Either way the slew must never preview
  // the turn-side massive anchor.
  assert.notEqual(h.state.masslineAcquisition?.selected?.targetId, sideAnchor.id,
    'helm-assist cursor slew must not trigger a manual turn-side anchor hijack');

  // Contrast: genuine manual yaw (turnIntentFromAim=false, no cursor) STILL invokes the orbit anchor.
  const manual = buildLiveHarness([closeShip, sideAnchor], {
    player: { vel: { x: 100, z: 0 } },
    aimIntentActive: false,
    turnIntent: 0.9,
    turnIntentFromAim: false,
  });
  for (let i = 0; i < 6; i++) step(manual);
  assert.equal(manual.state.masslineAcquisition?.selected?.targetId, sideAnchor.id,
    'genuine manual keyboard turn still leans onto the turn-side massive anchor');
});

test('live responsiveness: moving the cursor onto a new body updates the preview on the very next tick without 200ms lag', () => {
  const rockA = mkBody(20, 'asteroid', 140, -70);
  const rockB = mkBody(21, 'asteroid', 140, 70);
  const h = buildLiveHarness([rockA, rockB], {
    aimWorld: { x: rockA.pos.x, z: rockA.pos.z },
    aimIntentActive: true,
  });
  step(h);
  assert.equal(h.state.masslineAcquisition?.selected?.targetId, rockA.id);

  // Immediately flick the cursor onto rockB on the very next frame (16 ms later, inside the 80 ms
  // idle throttle AND inside the old 200 ms Schmitt hold).
  step(h, (s) => { s.input.aimWorld = { x: rockB.pos.x, z: rockB.pos.z }; });
  assert.equal(h.state.masslineAcquisition?.selected?.targetId, rockB.id,
    'a decisive cursor flick must move the live bracket on frame 1 so F latches what the player sees');
});

test('margin-scaled stability: near-ties stay steady while clear leads shorten hold down to instant', () => {
  const first = [
    { id: 'a', score: 0.60, rating: 'good', reasons: {} },
    { id: 'b', score: 0.58, rating: 'good', reasons: {} },
  ];
  const init = stabilizeMasslineSelection(first, null, 1.0, {
    switchMargin: 0.06, holdS: 0.14, instantMargin: 0.16,
  });
  assert.equal(init.selected.id, 'a');

  // Tiny flip (+0.04 < switchMargin 0.06): stays locked on 'a' indefinitely (zero flicker).
  const noise = [
    { id: 'b', score: 0.62, rating: 'good', reasons: {} },
    { id: 'a', score: 0.58, rating: 'good', reasons: {} },
  ];
  const heldNoise = stabilizeMasslineSelection(noise, init.memory, 1.50, {
    switchMargin: 0.06, holdS: 0.14, instantMargin: 0.16,
  });
  assert.equal(heldNoise.selected.id, 'a');

  // Clear lead (+0.11, halfway between 0.06 and 0.16 -> scaled hold 0.07s): holds at 0.04s, switches at 0.08s.
  const clear = [
    { id: 'b', score: 0.71, rating: 'good', reasons: {} },
    { id: 'a', score: 0.60, rating: 'good', reasons: {} },
  ];
  const start = stabilizeMasslineSelection(clear, init.memory, 2.00, {
    switchMargin: 0.06, holdS: 0.14, instantMargin: 0.16,
  });
  assert.equal(start.selected.id, 'a');
  const mid = stabilizeMasslineSelection(clear, start.memory, 2.04, {
    switchMargin: 0.06, holdS: 0.14, instantMargin: 0.16,
  });
  assert.equal(mid.selected.id, 'a');
  const done = stabilizeMasslineSelection(clear, mid.memory, 2.08, {
    switchMargin: 0.06, holdS: 0.14, instantMargin: 0.16,
  });
  assert.equal(done.selected.id, 'b');

  // Landslide lead (+0.20 >= instantMargin 0.16): switches immediately at 0ms.
  const landslide = [
    { id: 'a', score: 0.80, rating: 'clean', reasons: {} },
    { id: 'b', score: 0.55, rating: 'good', reasons: {} },
  ];
  const instant = stabilizeMasslineSelection(landslide, done.memory, 2.09, {
    switchMargin: 0.06, holdS: 0.14, instantMargin: 0.16,
  });
  assert.equal(instant.selected.id, 'a');
});
