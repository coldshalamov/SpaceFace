// The faint dotted path of the throw in hand: where it goes, what it stops at and which ship lights up.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createBus } from '../src/core/eventBus.js';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { input } from '../src/systems/input.js';
import { actions } from '../src/systems/actions.js';
import { physics } from '../src/core/physics.js';
import { tumbleStates } from '../src/systems/tumbleStates.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { combat } from '../src/systems/combat.js';
import { aftermathWrecks } from '../src/systems/aftermathWrecks.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { masslineImpacts } from '../src/systems/masslineImpacts.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { masslineImpactDamage } from '../src/systems/masslineImpactDamage.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { mining } from '../src/systems/mining.js';
import { lineProgression } from '../src/systems/lineProgression.js';
import { haul } from '../src/systems/haul.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { applySwarmFeelSpec } from '../src/systems/waveMaterialization.js';
import { swarmFeel } from '../src/data/swarmFeelProfile.js';
import { HAUL, haulStrength } from '../src/data/haul.js';
import { FOUNDRY_FLOOR_LAW } from '../src/data/arenaFloorLaw.js';
import { queuePhysicsImpulse } from '../src/core/physicsAuthority.js';
import { lineLaunchDv } from '../src/combat/masslineReleaseGeometry.js';
import { applyDomainPathUpdate, createDomainDiffer } from '../src/sim/runtime/simReadModel.js';
import { planHeldThrow, readHeldThrow, throwInHand } from '../src/data/powerPreview.js';
import { createPowerPreview } from '../src/render/powerPreview.js';
import { beginWorldFrame, resetWorldFrame, worldNowFor } from '../src/render/worldFrame.js';
import { hullHitFlashBook } from '../src/render/hullHitFlash.js';
import { vfx } from '../src/render/vfx.js';

const STILL = { x: 0, z: 0 };
let nextId = 10;
const body = (type, x, z, more = {}) => ({ id: nextId++, type, team: 9, alive: true, collides: true, pos: { x, z },
  vel: { ...STILL }, rot: 0, radius: 8, mass: 20, hull: 40, data: {}, flags: {}, ...more });
const foe = (x, z, more = {}) => body('ship', x, z, { team: 1, radius: 6, mass: 16, data: { ai: { huntPlayer: true } }, ...more });
const wall = (x, z, halfWidth, halfDepth, rot = 0) => body('station', x, z, { radius: Math.hypot(halfWidth, halfDepth), rot,
  fixedBody: true, data: { roomOwner: 'survival-arena', roomKind: 'plate', roomDynamic: false, foundryPlate: { halfWidth, halfDepth, referenceRadius: 26, halfHeight: 4 } } });

/** What the page holds of a world: bodies with no physics body, and the pilot at the origin. */
function page(bodies, player = {}, hold = null) {
  const pilot = { ...body('ship', 0, 0), id: 1, team: 0, isPlayer: true };
  const entityList = [pilot, ...bodies];
  return { playerId: 1, mode: 'flight', tick: 60, simTime: 1, run: null, world: {}, input: { aimWorld: { ...STILL }, actions: {} },
    settings: { accessibility: {}, video: {} }, player, entityList, entities: new Map(entityList.map(e => [e.id, e])),
    ...(hold ? { lineProgression: { presentationHold: { targetId: null, attachmentId: 1, occupantGeneration: null, ...hold } } } : {}) };
}
const onRope = (ball, more = {}) => ({ tether: { active: true, phase: 'taut', targetId: ball.id, attachmentId: 1, ...more } });
const path = plan => plan.areas[0].points;
const end = plan => ({ x: path(plan).at(-2), z: path(plan).at(-1) });
const near = (a, b, slack, note) => assert.ok(Math.abs(a - b) <= slack, `${note}: ${a} against ${b}`);

test('a Telekinesis aim shows the heavier of two boxed rocks flying into the ship ahead, and the ship lights up', () => {
  const heavy = body('asteroid', 60, 0, { mass: 40 }), light = body('asteroid', 85, 0, { mass: 20 });
  const ship = foe(220, 0);
  const state = page([light, heavy, ship], { telekinesis: { phase: 'aim', level: 2, orbit: [], vectorFrom: { x: 70, z: 0 },
    boxes: [{ x0: 40, z0: -30, x1: 110, z1: 30 }] } });
  state.input.aimWorld = { x: 130, z: 0 };
  const plan = planHeldThrow(state);
  assert.equal(plan.dotted, true);
  assert.equal(plan.tint, 'white');
  assert.deepEqual(path(plan).slice(0, 2), [60, 0], 'from the heavier rock, straight past the other one');
  near(end(plan).x, ship.pos.x - ship.radius, 0.5, 'to the near side of the hull');
  near(end(plan).z, 0, 0.5, 'on its line');
  assert.equal(plan.lightId, ship.id);
  assert.deepEqual(plan.moves, []);
  // The live pointer turns it, not the slowed one the worker sees.
  state.render = { pointerWorld: { x: 70, z: 60, ok: true } };
  const seat = {};
  assert.equal(readHeldThrow(state, plan, seat), true);
  near(seat.cos, 0, 1e-9, 'a quarter turn'); near(seat.sin, 1, 1e-9, 'towards the pointer');
  assert.ok(end(planHeldThrow(state)).z > 60);
  // Before a drag there is still a throw: away from the ship.
  state.player.telekinesis.vectorFrom = null;
  state.render.pointerWorld = { x: 200, z: 0, ok: true };
  assert.equal(planHeldThrow(state).lightId, ship.id);
  state.player.telekinesis.phase = 'idle';
  assert.equal(planHeldThrow(state), null);
});

test('the dotted route predicts the faster Wide Mind launch of a drifting ship', () => {
  // From the same box and aim, more speed along X means less drift across Z.
  const ball = foe(160, 0, { vel: { x: 0, z: 40 } });
  const state = page([ball], { telekinesis: { phase: 'aim', level: 1, orbit: [], vectorFrom: { x: 160, z: 0 },
    boxes: [{ x0: 60, z0: -100, x1: 260, z1: 100 }] } });
  state.input.aimWorld = { x: 300, z: 0 };
  state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active', pilot: { nodes: [] } };
  const slope = () => {
    const plan = planHeldThrow(state);
    assert.equal(plan.targetId, ball.id);
    const points = path(plan);
    return (points[3] - points[1]) / (points[2] - points[0]);
  };
  near(slope(), 40 / 124.8, 0.001, 'ordinary catch');
  state.run.pilot.nodes.push('conjurer_wide_mind_rank');
  near(slope(), 40 / 156, 0.001, 'same exit as the live cast');
});

test('a rock on the Rope shows a path along its velocity, taut or slack; a slow one and an empty hand show nothing', () => {
  const rock = body('asteroid', 0, -90, { vel: { x: 100, z: 0 } });
  const state = page([rock], onRope(rock));
  const plan = planHeldThrow(state);
  assert.deepEqual(path(plan).slice(0, 2), [0, -90]);
  for (let i = 1; i < path(plan).length; i += 2) near(path(plan)[i], -90, 1e-6, 'straight on');
  assert.ok(end(plan).x > 200);
  assert.equal(plan.lightId, null);
  // It stops at the edge of the picture.
  rock.vel.x = 400;
  const { x, z } = end(planHeldThrow(state));
  near(Math.hypot(x / HAUL.burstSide, z / HAUL.burstAbove), 1, 1e-6, 'the edge of the glass');
  rock.vel.x = HAUL.breakSpeed - 1;
  assert.equal(planHeldThrow(state), null, 'too slow to break anything');
  rock.vel.x = 100;
  state.player.tether.phase = 'slack';
  assert.deepEqual(path(planHeldThrow(state)), path(plan), 'let go of on a slack Rope it flies just the same');
  assert.equal(throwInHand(state), true);
  state.player.tether.active = false;
  assert.equal(throwInHand(state), false);
  assert.equal(planHeldThrow(state), null);
  assert.equal(planHeldThrow(page([], {})), null);
});

test('a ship lights up only when the throw breaks it, and nothing else ever does', () => {
  const rock = body('asteroid', 0, -90, { vel: { x: 100, z: 0 } });
  const ahead = (thing, strength = 20) => {
    const state = page([rock, thing], onRope(rock), { targetId: rock.id, strength, lumpRadius: 14 });
    const plan = planHeldThrow(state);
    return { plan, lit: plan.lightId === thing.id };
  };
  const { plan, lit } = ahead(foe(120, -90, { mass: 20 }));
  assert.equal(lit, true, 'as heavy as the haul is strong');
  assert.equal(plan.radius, 14, 'the whole lump flies');
  near(end(plan).x, 114, 0.5, 'to the hull');
  assert.equal(ahead(foe(120, -90, { mass: 21 })).lit, false, 'too heavy');
  near(end(ahead(foe(120, -90, { mass: 21 })).plan).x, 114, 0.5, 'though it stops there');
  assert.equal(ahead(foe(120, -90), null).lit, false, 'no haul');
  assert.equal(ahead(foe(120, -90, { data: { boss: {}, ai: { huntPlayer: true } } })).lit, false, 'a boss');
  assert.equal(ahead(foe(120, -90, { team: 0, data: {} })).lit, false, 'a friend');
  assert.equal(ahead(foe(120, -90, { vel: { x: 70, z: 0 } })).lit, false, 'one it only nudges');
  assert.equal(ahead(body('asteroid', 120, -90)).lit, false, 'a rock');
  near(end(ahead(body('asteroid', 120, -90)).plan).x, 112, 0.5, 'which ends the path');
  near(end(ahead(body('prop', 120, -90)).plan).x, 112, 0.5, 'and so does a crate on the floor');
  assert.ok(end(ahead(body('wreck', 120, -90)).plan).x > 200, 'a haul goes through scrap');
  assert.ok(end(ahead(body('wreck', 120, -90), null).plan).x < 120, 'anything else is stopped by it');
});

test('what would only hit you, and what you merely tow, is no throw and shows no line', () => {
  const load = body('payload', 200, 0, { radius: 7, vel: { x: -120, z: 0 } });
  const state = page([load], onRope(load)), pilot = state.entities.get(1), seat = {};
  const at = (x, z, vx, vz) => { Object.assign(load.pos, { x, z }); Object.assign(load.vel, { x: vx, z: vz }); return planHeldThrow(state); };
  assert.equal(at(200, 0, -120, 0), null, 'the winch brings it straight at you');
  assert.equal(at(200, 14, -120, 0), null, 'or into the edge of your hull');
  assert.ok(end(at(200, 16, -120, 0)).x < -80, 'and past you it is a throw');
  // Between plans the same two things put it out.
  const past = at(0, -90, 120, 0);
  assert.equal(readHeldThrow(state, past, seat), true);
  assert.equal(seat.level, 1);
  Object.assign(load.vel, { x: 0, z: 120 });
  assert.equal(readHeldThrow(state, past, seat), false, 'it has come round to you');
  // In tow both of you are fast, and it is not.
  Object.assign(load.vel, { x: 120, z: 0 });
  Object.assign(pilot.vel, { x: 120, z: 40 });
  assert.equal(planHeldThrow(state), null);
  assert.equal(readHeldThrow(state, past, seat), false);
  pilot.vel.z = HAUL.breakSpeed + 5;
  assert.equal(readHeldThrow(state, past, seat), true);
  near(seat.level, 1 / 3, 1e-9, 'it comes up with the speed you see it move at');
  // Flying off slowly from what comes up behind you: it takes longer to reach you than the path is long.
  Object.assign(pilot.vel, { x: -90, z: 0 });
  assert.equal(at(280, 0, -160, 0), null);
  // With a wall between it cannot reach you.
  Object.assign(pilot.vel, { x: 0, z: 0 });
  const behind = page([load, wall(90, 0, 12, 40)], onRope(load));
  at(200, 0, -120, 0);
  near(end(planHeldThrow(behind)).x, 102, 1.5, 'it ends at the wall');
  // The box is aimed at you on purpose, so its line shows where it ends: at your own hull.
  const boxed = page([load], { telekinesis: { phase: 'aim', level: 2, orbit: [], vectorFrom: { x: 200, z: 0 }, boxes: [{ x0: 180, z0: -20, x1: 220, z1: 20 }] } });
  Object.assign(load.vel, STILL);
  boxed.input.aimWorld = { x: 120, z: 0 };
  near(end(planHeldThrow(boxed)).x, pilot.radius + load.radius, 1, 'the middle of it as it touches you');
});

test('a throw goes over what lies low on the hall floor, and into what stands as high as it flies', () => {
  const rock = body('payload', 0, -90, { radius: 7, vel: { x: 100, z: 0 } }), ship = foe(140, -90);
  // Heights as the physics leaves them: a box on the deck, its middle 0.8 of its radius up.
  const lying = (type, radius, more = {}) => body(type, 70, -90, { radius, pos: { x: 70, y: FOUNDRY_FLOOR_LAW.floorTopY + 0.8 * radius, z: -90 }, ...more });
  const over = (thing, arenaId = 'helios_core') => {
    const state = page([rock, thing, ship], onRope(rock), { targetId: rock.id, strength: 24, lumpRadius: 7, aboard: 0 });
    state.run = { arenaId };
    return planHeldThrow(state).lightId === ship.id;
  };
  assert.equal(over(lying('payload', 3, { data: { payloadType: 'charge_cell' } })), true, 'a charge cell');
  assert.equal(over(lying('asteroid', 10)), true, 'a small rock');
  assert.equal(over(lying('asteroid', 12)), false, 'a big one');
  assert.equal(over(lying('payload', 12)), false, 'a billet');
  assert.equal(over(body('payload', 70, -90, { radius: 3 })), false, 'a cell still at your height');
  assert.equal(over(lying('payload', 3), 'cryo'), false, 'nothing lies on a floor where there is none');
});

test('nothing aboard, the path ends at the edge of the picture you see; a haul bursts at the edge that flies with you', () => {
  const crate = body('payload', 0, -90, { radius: 7, vel: { x: 150, z: 0 } });
  const state = page([crate], onRope(crate), { targetId: crate.id, strength: 24, lumpRadius: 7, aboard: 0 }), pilot = state.entities.get(1);
  const edge = ({ x, z }, ship) => Math.hypot((x - ship.x) / HAUL.burstSide, (z - ship.z) / HAUL.burstAbove);
  Object.assign(pilot.vel, { x: -150, z: 0 });
  near(edge(end(planHeldThrow(state)), pilot.pos), 1, 1e-6, 'where it is now, however fast you fly');
  const hold = state.lineProgression.presentationHold;
  hold.aboard = 3;
  const flown = ({ x }) => x / 150;
  const slack = flown(end(planHeldThrow(state)));
  near(edge(end(planHeldThrow(state)), { x: -150 * slack, z: 0 }), 1, 1e-6, 'the edge as it will be');
  // A loaded Rope throws you on your way as you let go, and the edge with you: by what the swing has earned so
  // far, which only the worker counts.
  state.player.tether.phase = 'loaded';
  const full = lineLaunchDv(0, 90, -150, 0, 150, 0);
  assert.ok(full > 40);
  let last = slack;
  for (const [told, share] of [[null, 0.25], [0.6, 0.6], [1, 1]]) {
    hold.launchShare = told;
    const thrown = flown(end(planHeldThrow(state)));
    near(edge(end(planHeldThrow(state)), { x: -(150 + full * share) * thrown, z: 0 }), 1, 1e-6, 'sooner');
    assert.ok(thrown < last);
    last = thrown;
  }
});

test('a wall is the slab you see: the path runs along it and ends at its face', () => {
  // The disc round this wall reaches far past the rock, which hangs 20 WU off its face.
  const rock = body('asteroid', 0, -90, { vel: { x: 100, z: 0 } });
  const along = wall(0, -122, 160, 12);
  const state = page([rock, along], onRope(rock), { targetId: rock.id, strength: 20, lumpRadius: 14 });
  assert.ok(end(planHeldThrow(state)).x > 200, 'past the wall beside it');
  // A lump whose outermost ship rests on the wall still flies along it.
  state.lineProgression.presentationHold.lumpRadius = 24;
  assert.ok(end(planHeldThrow(state)).x > 200);
  const across = wall(150, -90, 160, 12, Math.PI / 2), ship = foe(190, -90);
  const blocked = planHeldThrow(page([rock, across, ship], onRope(rock), { targetId: rock.id, strength: 20, lumpRadius: 14 }));
  near(end(blocked).x, 138, 1.5, 'at the face');
  assert.equal(blocked.lightId, null, 'the ship behind it is safe');
});

test('a fresh cell among the seats leaves the throw path visible, a cell up ahead can block it', () => {
  const crate = body('payload', 0, -90, { radius: 7, vel: { x: 110, z: 0 } });
  const cell = body('payload', 18, -90, { radius: 3, data: { payloadType: 'charge_cell' } });
  const next = foe(145, -90, { mass: 20 });
  const preview = () => planHeldThrow(page([crate, cell, next], onRope(crate),
    { targetId: crate.id, strength: 50, lumpRadius: 32, aboard: 3 }));
  assert.equal(preview().lightId, next.id);
  cell.pos.x = 80;
  assert.equal(preview().lightId, null);
  assert.ok(end(preview()).x < 85);
});

test('the page is told what the haul on the Rope would break and how wide it is, in Swarm and Adventure', async t => {
  const boot = async ruleset => {
    const sim = createSimulation({ seed: 4, systems: [input, actions, tumbleStates, collisionConsequences, physics, combat,
      aftermathWrecks, tetherGameplay, masslineImpacts, masslineThrow, masslineImpactDamage, survivalRewards, mining,
      lineProgression, haul] });
    const { state, registry } = sim, system = registry.get('physics');
    t.after(() => { system._disableSg02DynamicAuthority(); sim.dispose(); });
    state.mode = 'flight';
    state.settings.gameplay.physicsBackend = 'rapier-dynamic';
    if (ruleset) {
      state.run = createRunState({ kind: 'survival', ruleset, seed: 4 });
      Object.assign(state.run, { arenaId: 'helios_core', wave: 1, phase: 'active' });
    }
    const pilot = sim.spawn(makeShipEntitySpec('ship_kestrel', { isPlayer: true, team: 0, pos: { x: 0, z: 0 }, player: state.player }));
    state.playerId = pilot.id;
    const crate = sim.spawn({ type: 'payload', pos: { x: 170, z: -110 }, vel: { x: 0, z: 120 }, radius: 7, mass: 10, hull: 200, hullMax: 200,
      physicsBody: { schemaVersion: 1, mass: 10, radius: 7, inertiaY: 245, material: 'payload', dynamic: true, ccd: true, revision: 0 },
      data: { payloadType: 'freight' } });
    const wasps = [[157, -60], [183, -60], [170, -34]].map(([x, z]) => {
      const spec = makeEnemySpawnSpec('wasp_swarmer', 1, { x, z });
      Object.assign(spec, { vel: { x: 0, z: 0 }, type: 'ship' });
      Object.assign(spec.data, { runCohort: 'survival', runWave: 1 });
      Object.assign(spec.data.ai, { spawnContext: 'encounter', forcePlayerTarget: true, huntPlayer: true });
      const feel = swarmFeel(state);
      return sim.spawn(feel ? applySwarmFeelSpec(spec, 'wasp_swarmer', feel) : spec);
    });
    assert.ok(await system.prepareBackend(state, { reset: true }));
    const send = event => registry.get('input').ingestLaneDomEvent(event);
    const differ = createDomainDiffer(), domains = new Map();
    const step = () => {
      sim.step(SIM_DT);
      for (const update of differ.diff(state, state.tick).updates) applyDomainPathUpdate(domains, structuredClone(update), new Set());
    };
    step();
    const point = { ...crate.pos, active: true, screenX: 750, screenY: 320 };
    send({ type: 'cursorProjection', ...point, tetherPointer: point });
    send(flightKeyDownDescriptor(state, { code: 'KeyF' }, () => point));
    step();
    send(flightKeyUpDescriptor({ code: 'KeyF' }));
    // One touch of the reel: this catch stays at the length it was caught at.
    send(flightKeyDownDescriptor(state, { code: 'BracketRight' }, () => null));
    step();
    send(flightKeyUpDescriptor({ code: 'BracketRight' }));
    step();
    assert.equal(state.player.tether.targetId, crate.id, 'the crate is on the Rope');
    // The page's own planner on the live world, told of the haul as the page is told.
    const seen = Object.create(state, { lineProgression: { get: () => domains.get('lineProgression') } });
    const letGo = () => {
      const from = { ...crate.pos, active: true, screenX: 750, screenY: 320 };
      send(flightKeyDownDescriptor(state, { code: 'KeyF' }, () => from));
      step();
      send(flightKeyUpDescriptor({ code: 'KeyF' }));
    };
    return { state, bus: sim.bus, pilot, crate, wasps, step, seen, letGo, hold: () => domains.get('lineProgression').presentationHold };
  };

  const h = await boot('swarm');
  assert.equal(h.hold().targetId, h.crate.id);
  assert.equal(h.hold().lumpRadius, h.crate.radius);
  assert.equal(h.hold().aboard, 0, 'nothing aboard yet');
  assert.equal(h.hold().strength, haulStrength({ coreMass: 10, livingMass: 0, released: true }));
  for (let i = 0; i < 150 && h.state.haul.ships.length < 3; i++) h.step();
  assert.equal(h.state.haul.ships.length, 3, 'three real Wasps stuck on');
  h.step();
  const { strength, lumpRadius } = h.hold();
  assert.equal(strength, haulStrength({ coreMass: 10, livingMass: h.wasps.reduce((sum, w) => sum + w.mass, 0), released: true }));
  assert.equal(h.hold().aboard, 3);
  assert.equal(lumpRadius, h.state.haul.shape.reach);
  assert.ok(lumpRadius > h.crate.radius + 6, `as wide as its furthest ship (${lumpRadius})`);

  // The page's own planner on the page's own copy.
  const ball = { ...body('payload', 0, -90, { vel: { x: 100, z: 0 } }), id: h.crate.id, radius: 7, mass: 10 };
  const lit = mass => {
    const ship = foe(150, -90, { mass });
    const state = page([ball, ship], onRope(ball), { ...h.hold(), occupantGeneration: null });
    return planHeldThrow(state).lightId === ship.id;
  };
  assert.equal(lit(strength), true);
  assert.equal(lit(strength + 1), false);

  // Let go, it bursts where the line ended, with the ship flying off the other way.
  const send = (body, x, z) => queuePhysicsImpulse(body, { x: (x - body.vel.x) * body.physicsBody.mass, y: 0, z: (z - body.vel.z) * body.physicsBody.mass });
  const bursts = [];
  h.bus.on('haul:burst', p => bursts.push(p));
  send(h.crate, 120, 160);
  send(h.pilot, -100, 80);
  for (let i = 0; i < 3; i++) h.step();
  const shown = end(planHeldThrow(h.seen));
  h.letGo();
  for (let i = 0; i < HAUL.flightTicks && !bursts.length; i++) h.step();
  assert.equal(bursts[0]?.reason, 'glass');
  t.diagnostic(`it burst ${Math.hypot(bursts[0].x - shown.x, bursts[0].z - shown.z).toFixed(1)} from the end of the line`);
  assert.ok(Math.hypot(bursts[0].x - shown.x, bursts[0].z - shown.z) < 10);

  const out = await boot(null);
  assert.equal(out.hold().targetId, out.crate.id);
  // Haul now works outside Swarm too (1058a44d07 SIM-HAUL-ADVENTURE).
  assert.equal(out.hold().strength, haulStrength({ coreMass: 10, livingMass: 0, released: true }));
  assert.equal(out.hold().lumpRadius, out.crate.radius);
  assert.equal(out.hold().aboard, 0);
});

test('the path is drawn as quiet four-unit dashes that start clear of the ball and turn with it', () => {
  const rock = body('asteroid', 0, -90, { vel: { x: 240, z: 0 } });
  const plan = planHeldThrow(page([rock], onRope(rock)));
  const scene = new THREE.Scene(), preview = createPowerPreview({ THREE, scene });
  const drawn = seat => {
    assert.equal(preview.update(plan, null, null, seat), true);
    const { geometry } = preview.group.children[0];
    const quads = geometry.drawRange.count / 6, at = geometry.attributes.position.array, color = geometry.attributes.color.array;
    const mid = q => ({ x0: (at[q * 12] + at[q * 12 + 9]) / 2, z0: (at[q * 12 + 2] + at[q * 12 + 11]) / 2,
      x1: (at[q * 12 + 3] + at[q * 12 + 6]) / 2, z1: (at[q * 12 + 5] + at[q * 12 + 8]) / 2 });
    return { quads, dashes: Array.from({ length: quads }, (_, q) => mid(q)), alpha: color[3] };
  };
  const { quads, dashes, alpha } = drawn(null);
  assert.ok(quads > 20 && quads < 96, `${quads} within one outline's budget`);
  near(alpha, 0.35, 1e-6, 'quiet');
  near(dashes[0].x0, rock.radius, 1e-3, 'from the edge of the ball');
  near(dashes[0].x1 - dashes[0].x0, 4, 1e-3, 'a dash');
  near(dashes[1].x0 - dashes[0].x1, 4, 1e-3, 'a gap');
  // Between plans it sits on the ball as drawn and has turned as far as the swing has.
  const seated = drawn({ x: 30, z: -80, cos: 0, sin: 1, level: 1, fade: 0.5, reach: plan.length });
  near(seated.alpha, 0.175, 1e-6, 'half faded');
  near(seated.dashes[0].x0, 30, 1e-3, 'moved');
  near(seated.dashes[0].z0, -80 + rock.radius, 1e-3, 'and turned');
  // It can be drawn shorter or longer than it is, and never shorter than two dashes.
  const upTo = reach => drawn({ x: 0, z: -90, cos: 1, sin: 0, level: 1, fade: 1, reach }).dashes;
  near(upTo(50).at(-1).x1, 50, 4.01, 'drawn in');
  near(upTo(plan.length + 60).at(-1).x1, plan.length + 60, 4.01, 'or straight on past its end');
  assert.deepEqual(upTo(0).map(dash => [dash.x0, dash.x1].map(Math.round)), [[8, 12], [16, 20]], 'a stub');
  assert.equal(preview.group.children.length, 1, 'no ring and no words: the one set of ribbons');
  preview.dispose();
});

test('the effects owner wakes for a Rope alone, draws the path, keeps the ship lit and clears it on release', () => {
  resetWorldFrame();
  hullHitFlashBook.clear();
  const tex = () => new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const rock = body('asteroid', 0, -90, { vel: { x: 100, z: 0 } }), ship = foe(120, -90);
  const state = page([rock, ship], onRope(rock), { targetId: rock.id, strength: 20, lumpRadius: 14 });
  const scene = new THREE.Scene();
  state.render = { scene, sectorPalette: { dust: 0x8a7a66, windDir: 0.3, windSpeed: 4 } };
  state.combat = { statusNextPendingSeq: 0 };
  state.npcJobs = { revision: 0, byId: {} };
  state.world = { currentSectorId: 'sx', activeSector: { hazards: [] } };
  const system = Object.create(vfx);
  system.init({ state, bus: createBus(), helpers: { player: () => state.entities.get(1) },
    vfxTextures: { flipbookTextures: { fire: tex(), smoke: tex(), ring: tex(), spark: tex(), rupture: tex(), motion: tex() }, owns: () => true } });
  const { group } = system._powerPreview;
  const alpha = () => (group.visible && group.children[0].geometry.drawRange.count ? group.children[0].geometry.attributes.color.array[3] : 0);
  let wall = 1000;
  const frame = dt => { beginWorldFrame({ wallNowMs: wall += dt * 1000, wallDt: dt }); system._wakeRegistry.run(system, 0); };
  try {
    state.player.tether.active = false;
    for (let i = 0; i < 5; i++) frame(1 / 60);
    assert.equal(system._wakeRegistry.isAwake('powerPreview'), false, 'asleep with nothing in hand');
    state.player.tether.active = true;
    for (let i = 0; i < 30; i++) frame(1 / 60);
    near(alpha(), 0.35, 1e-3, 'faded in on wall time, with the world held');
    // The pilot's own heading used to be a second dashed line, out of his nose, and the two were taken for one.
    state.player.masslineTelemetry = { arcPreview: { exitAngle: Math.PI / 2, exitSpeed: 60, peakSpeed: 110, timeToWhip: 0, viable: true } };
    for (let i = 0; i < 20; i++) { beginWorldFrame({ wallNowMs: wall += 1000 / 60, wallDt: 1 / 60 }); system._wakeRegistry.run(system, 1 / 60); }
    const ahead = [];
    scene.traverseVisible(({ geometry, isMesh }) => {
      const at = isMesh && geometry.attributes.position, count = Math.min(geometry?.drawRange.count ?? 0, geometry?.index?.count ?? 0);
      for (let i = 0; i < count; i++) {
        const v = geometry.index.getX(i);
        if (Math.abs(at.getX(v)) < 4 && at.getZ(v) > 20 && at.getZ(v) < 110) { ahead.push(at.getZ(v)); break; }
      }
    });
    assert.deepEqual(ahead, [], 'nothing is drawn ahead of the pilot: the throw line is the only one');
    const now = worldNowFor(state);
    assert.ok(hullHitFlashBook.level(ship.id, now, false, null) > 0.29, 'the ship it breaks is lit');
    hullHitFlashBook.noteHit(ship.id, now, 1, null);
    frame(1 / 60);
    assert.equal(hullHitFlashBook.level(ship.id, now, false, null), 1, 'a real hit is not dimmed');
    state.player.tether.phase = 'slack';
    for (let i = 0; i < 12; i++) frame(1 / 60);
    near(alpha(), 0.35, 1e-3, 'a Rope gone slack does not blink it out');
    // Something flies in between: the path draws in to it instead of jumping, and out again.
    const reach = () => { const { array } = group.children[0].geometry.attributes.position, q = group.children[0].geometry.drawRange.count / 6 - 1; return (array[q * 12 + 3] + array[q * 12 + 6]) / 2; };
    const far = reach(), drone = foe(40, -90);
    state.entityList.push(drone); state.entities.set(drone.id, drone);
    let was = far, jump = 0;
    for (let i = 0; i < 30; i++) { frame(1 / 60); jump = Math.max(jump, was - reach()); was = reach(); }
    assert.ok(far > 90 && was < 50, `from ${far} in to ${was}`);
    assert.ok(jump > 0 && jump < 25, `${jump} at most in one frame`);
    // A glancing blow. The two discs overlap on both sides of closest
    // approach, but the departing drone is no longer the next contact.
    Object.assign(drone.pos, { x: 2, z: -73 });
    for (let i = 0; i < 30; i++) frame(1 / 60);
    const stub = reach();
    near(stub, 14 + 12, 0.05, 'the visible stub at the edge of the load');
    drone.pos.x = -2;
    for (let i = 0; i < 8 && system._powerPreviewPlan.length < 90; i++) frame(1 / 60);
    assert.equal(system._powerPreviewPlan.lightId, ship.id);
    assert.ok(reach() > stub + 4, 'already extending on the first clear plan');
    state.player.tether.active = false;
    for (let i = 0; i < 12; i++) frame(1 / 60);
    assert.equal(group.visible, false);
    assert.equal(system._powerPreviewPlan, null);
  } finally {
    system.destroy?.();
    hullHitFlashBook.clear();
    resetWorldFrame();
  }
});
