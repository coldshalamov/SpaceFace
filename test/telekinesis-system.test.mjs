// The telekinesis sim system: edges in (state.input.telekinesisEdges), slow-time requests and a
// throw out. Edges are fed directly, the way the input system writes them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createTimeEffects, readTimeEaseMs, readTimeEffectsRequests } from '../src/core/timeEffects.js';
import { hasStepSpatialQuery, syncStepSpatialQuery } from '../src/core/spatialQuery.js';
import { primeCoreRows } from './helpers/primeCoreRows.js';
import { openingPilot } from './helpers/swarm-hand.mjs';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { SWARM_RULESET } from '../src/data/swarmRuleset.js';
import { telekinesis } from '../src/systems/telekinesis.js';
import { readKickStamp, readPlayerAssistChain, readRecentImpulseProvenance } from '../src/combat/impulseKernel.js';
import {
  TELEKINESIS_SCALE, TELEKINESIS_EASE_IN_MS, TELEKINESIS_EASE_OUT_MS, TELEKINESIS_AIM_WINDOW_S,
  TELEKINESIS_BASE_BOXES, TELEKINESIS_TIME_SOURCE, telekinesisRechargeS,
} from '../src/data/telekinesis.js';

const DT = 1 / 60;
function ship(id, x, z, mass = 16, radius = 12) {
  return { id, occupantGeneration: id, type: 'ship', alive: true, collides: true, pos: { x, z }, vel: { x: 0, z: 0 },
    rot: 0, angVel: 0, radius, mass, hull: 100, team: 1, data: {},
    physicsBody: { schemaVersion: 1, dynamic: true, mass, radius, inertiaY: 40, shape: 'ball', useMeasuredSkin: false, material: 'ship', ccd: true } };
}
function boot(extra = []) {
  const state = createGameState(17);
  const player = ship(1, 0, 0, 100, 10); player.team = 0;
  const all = [player, ship(2, 100, 100), ship(3, 130, 100), ship(4, 600, 600), ...extra];
  state.playerId = 1; state.mode = 'flight'; state.tick = 1; state.simTime = 1;
  state.run = { ...(state.run || {}), ruleset: SWARM_RULESET };
  state.entities = new Map(all.map((e) => [e.id, e])); state.entityList = all;
  state.entityIndex = { shipLike: all, ships: all, projectiles: [], wrecks: [] };
  primeCoreRows(state);
  state.input = { telekinesisEdges: [] };
  const bus = createBus(); const events = [];
  for (const name of ['bulletTime:start', 'bulletTime:end', 'telekinesis:cast', 'telekinesis:end']) bus.on(name, (p) => events.push([name, p]));
  const effects = createTimeEffects(state);
  const system = Object.create(telekinesis);
  system.init({ state, bus, helpers: {}, registry: null, timeEffects: effects });
  const step = (...edges) => {
    state.input.telekinesisEdges = edges; state.tick++; state.simTime += DT;
    primeCoreRows(state); // new tick: publish the step grid before the telekinesis consumer runs
    system.update(DT, state);
  };
  const tk = () => state.player.telekinesis;
  return { state, system, effects, events, step, tk, ids: all };
}
const R = (pressed, x, z) => ({ kind: 'right', pressed, x, z });
const L = (pressed, x, z) => ({ kind: 'left', pressed, x, z });
const CANCEL = { kind: 'cancel', pressed: true, x: 0, z: 0 };

test('right press enters aim: slow time with its ease, bulletTime:start, charge untouched', () => {
  const h = boot();
  h.step(R(true, 0, 0));
  assert.equal(h.tk().phase, 'aim');
  assert.equal(h.state.timeScale, TELEKINESIS_SCALE);
  assert.equal(readTimeEaseMs(h.state), TELEKINESIS_EASE_IN_MS);
  assert.ok(readTimeEffectsRequests(h.state)[TELEKINESIS_TIME_SOURCE]);
  assert.ok(h.events.some(([n]) => n === 'bulletTime:start'));
  assert.equal(h.tk().aimUntil, h.state.simTime + TELEKINESIS_AIM_WINDOW_S);
});

test('a RIGHT tap with no box and no drag leaves aim at once at full speed', () => {
  const h = boot();
  h.step(R(true, 5, 5)); h.step(R(false, 5, 5));
  assert.equal(h.tk().phase, 'idle');
  assert.equal(h.state.timeScale, 1);
});

test('not owned in Adventure without the node: nothing happens', () => {
  const h = boot();
  h.state.run.ruleset = 'adventure';
  h.step(R(true, 0, 0));
  assert.equal(h.tk().phase, 'idle');
  assert.equal(h.state.timeScale, 1);
});

test('RIGHT-drag lays boxes (capped) and each release stays in aim; Backspace cancels', () => {
  const h = boot();
  h.step(R(true, 0, 0)); // the right press eases into the crawl
  assert.equal(h.tk().phase, 'aim');
  for (let i = 0; i < TELEKINESIS_BASE_BOXES + 2; i++) { h.step(R(true, 90, 90)); h.step(R(false, 150, 150)); }
  assert.equal(h.tk().boxes.length, TELEKINESIS_BASE_BOXES);
  assert.equal(h.tk().maxBoxes, TELEKINESIS_BASE_BOXES, 'the per-pilot limit is published on the cast record for the render');
  h.step(CANCEL);
  assert.equal(h.tk().boxes.length, 0); assert.equal(h.tk().phase, 'idle', 'cancel with boxes ends the cast, it does not sit in aim');
  assert.equal(h.state.timeScale, 1);
  assert.equal(readTimeEaseMs(h.state), TELEKINESIS_EASE_OUT_MS);
  assert.ok(h.events.some(([n]) => n === 'bulletTime:end'));
});

test('clicking a destination aims from the catch, even off the pilot’s axis', () => {
  const h = boot();
  h.step(R(true, 91, 91), R(false, 107, 109));
  h.step(L(true, 300, 100), L(false, 300, 100));
  assert.deepEqual(h.tk().lastCast.ids, [2]);
  assert.deepEqual(h.tk().lastCast.dir, { x: 1, z: 0 });
  const push = consumePhysicsCommand(h.ids[1]).impulses[0];
  assert.ok(push.x > 0);
  assert.equal(push.z, 0);
});

test('overlapping boxes count each hull once, and a deliberate drag still sets the vector', () => {
  for (const drag of [false, true]) {
    const h = boot();
    h.step(R(true, 91, 91), R(false, 107, 109));
    h.step(R(true, 85, 68), R(false, 165, 132));
    h.step(L(true, drag ? 15 : 116, 300), L(false, 115, 300));
    const cast = h.tk().lastCast;
    assert.deepEqual([...cast.ids].sort(), [2, 3]);
    assert.deepEqual(cast.dir, drag ? { x: 1, z: 0 } : { x: 0, z: 1 });
  }
});

test('Wide Mind carries a broad first box, without changing the edge, recharge or small-box ceiling', t => {
  function cast(record, width, single = false) {
    const center = single ? 600 : 100;
    const h = boot();
    Object.assign(h.state.run, { kind: 'survival', phase: 'active', pilot: record });
    h.step(R(true, 0, 0));
    h.step(R(true, center - width / 2, center - width / 2));
    h.step(R(false, center + width / 2, center + width / 2));
    h.step(L(true, 0, 0));
    h.step(L(false, 100, 0));
    const tk = h.tk();
    const ship = h.state.entities.get(single ? 4 : 2);
    const impulses = consumePhysicsCommand(ship)?.impulses;
    assert.equal(impulses?.length, 1);
    assert.equal(impulses[0].z, 0);
    return { dv: impulses[0].x / ship.mass, ids: tk.lastCast.ids, recharge: tk.readyAt - h.state.simTime, boxes: tk.maxBoxes };
  }
  const wide = openingPilot(t, 'conjurer_wide_mind_rank');
  const base = cast(null, 200);
  const ranked = cast(wide, 200);
  t.diagnostic(JSON.stringify({ base, ranked }));
  assert.deepEqual([...ranked.ids].sort(), [2, 3]);
  assert.deepEqual(ranked.ids, base.ids);
  assert.equal(ranked.recharge, base.recharge);
  assert.equal(ranked.boxes, 5);
  assert.ok(Math.abs(ranked.dv / base.dv - 1.25) < 1e-6, JSON.stringify({ base, ranked }));
  const single = cast(wide, 200, true);
  assert.deepEqual(single.ids, [4]);
  assert.equal(single.dv, ranked.dv);
  assert.equal(cast(wide, 24, true).dv, cast(null, 24, true).dv);
  const strong = cast(openingPilot(t, 'conjurer_strong_mind', 7), 200, true);
  assert.ok(strong.dv > ranked.dv && strong.recharge < ranked.recharge);
  assert.equal(strong.boxes, 4);
});

test('fire throws caught bodies along the arrow with player provenance, spends the charge, deduplicates', () => {
  const h = boot();
  h.step(R(true, 0, 0));
  h.step(R(true, 80, 80)); h.step(R(false, 150, 150));   // catches 2 and 3? (100,100) yes, (130,100) yes
  h.step(R(true, 90, 90)); h.step(R(false, 140, 140));   // overlapping box: no double throw
  h.step(L(true, 0, 0)); h.step(L(false, 100, 0));
  assert.equal(h.tk().phase, 'idle');
  assert.equal(h.state.timeScale, 1);
  const cast = h.tk().lastCast;
  assert.deepEqual(cast.dir, { x: 1, z: 0 });
  assert.deepEqual([...cast.ids].sort(), [2, 3]);
  const commands = h.ids.map((e) => [e.id, consumePhysicsCommand(e)]);
  const hit = new Map(commands.filter(([, c]) => c?.impulses?.length).map(([id, c]) => [id, c]));
  assert.deepEqual([...hit.keys()].sort(), [2, 3]);
  for (const [, c] of hit) assert.equal(c.impulses.length, 1, 'one impulse per body');
  for (const e of h.ids.filter((row) => hit.has(row.id))) {
    assert.equal(readRecentImpulseProvenance(e, h.state.tick)?.actorId, h.state.playerId, 'a TK throw credits the hull to the pilot, as the rope does');
  }
  assert.equal(h.tk().readyAt, h.state.simTime + telekinesisRechargeS(1));
  assert.ok(h.events.some(([n, p]) => n === 'telekinesis:cast' && p.thrown === 2));
  // recharging: a new press is refused
  h.step(R(true, 0, 0));
  assert.equal(h.tk().phase, 'idle');
  h.state.simTime = h.tk().readyAt;
  h.step(R(true, 0, 0));
  assert.equal(h.tk().phase, 'aim');
});

test('a cast grabs a plain bullet view (no physics body) alongside the ships in its box', () => {
  // The lightweight gun view: projectile type, bullet data, mass, but never a
  // physicsBody or transform row. TK must still see and throw the same object.
  const bullet = { id: 9, occupantGeneration: 9, type: 'projectile', alive: true, collides: true,
    pos: { x: 110, z: 100 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, radius: 2, mass: 0.1,
    hull: 1, hullMax: 1, team: 1, data: { kind: 'bullet', ownerId: 2, damage: 5 } };
  const h = boot([bullet]);
  h.step(R(true, 0, 0));
  h.step(R(true, 80, 80)); h.step(R(false, 150, 150));
  h.step(L(true, 0, 0)); h.step(L(false, 100, 0));
  assert.equal(h.tk().phase, 'idle');
  assert.ok(h.tk().lastCast.ids.includes(9), 'the bullet was caught and thrown with the ships: ' + h.tk().lastCast.ids);
  const cmd = consumePhysicsCommand(bullet);
  assert.ok(cmd?.impulses?.length === 1 && cmd.impulses[0].x > 0, 'the bullet view received the throw impulse');
});

test('Wrecking Ball only arms a deliberate throw, never stopping a fast ship or easing it away', () => {
  const h = boot();
  h.state.run.pilot = { nodes: ['conjurer_cold_grip', 'evolution_wrecking_ball'] };
  const body = h.ids[1];
  body.vel.x = -100;
  h.step(R(true, 79, 75));
  h.step(R(false, 152, 136));
  const stopped = consumePhysicsCommand(body);
  assert.ok(stopped.impulses[0].x > 140, 'even a strong braking impulse just catches');
  assert.equal(readKickStamp(body, h.state), null);
  const root = () => readPlayerAssistChain(body, h.state, { observeOnly: true });
  assert.notEqual(root()?.rootVerb, 'power_field', 'the hold alone does not earn a power throw');
  h.step(CANCEL);
  assert.notEqual(root()?.rootVerb, 'power_field');
  body.vel.x = 0;
  h.step(R(true, -550, -500));
  h.step(R(false, 490, 480));
  h.step(L(true, 0, 0));
  h.step(L(false, 250, 0));
  const push = consumePhysicsCommand(body).impulses[0].x;
  assert.ok(push > 0 && push / body.mass < 25, 'a broad, gentle cast');
  assert.equal(readKickStamp(body, h.state), null);
  assert.equal(readRecentImpulseProvenance(body, h.state.tick).tag, 'telekinesis');
  assert.deepEqual([root().rootVerb, root().rootActorId, root().startedTick, root().hops],
    ['power_field', h.state.playerId, h.state.tick, 0]);
});

test('a cast that catches nothing ends aim and spends no charge', () => {
  const h = boot();
  h.step(R(true, 0, 0));
  h.step(R(true, 300, 300)); h.step(R(false, 360, 360));
  h.step(L(true, 0, 0)); h.step(L(false, 0, 100));
  assert.equal(h.tk().phase, 'idle');
  assert.equal(h.tk().readyAt, 0);
  assert.deepEqual(h.tk().lastCast.ids, []);
});

test('the aim window expiry cancels with no charge spent', () => {
  const h = boot();
  h.step(R(true, 0, 0));
  for (let i = 0; i < Math.ceil(TELEKINESIS_AIM_WINDOW_S / DT) + 2; i++) h.step();
  assert.equal(h.tk().phase, 'idle');
  assert.equal(h.tk().readyAt, 0);
  assert.equal(h.state.timeScale, 1);
});

test('leaving flight or dying drops aim and the slow-time request at once', () => {
  for (const event of ['mode:changed', 'dock:docked', 'player:death', 'save:restoring']) {
    const h = boot();
    h.step(R(true, 0, 0));
    assert.equal(h.state.timeScale, TELEKINESIS_SCALE);
    h.system.bus.emit(event, { mode: 'menu' });
    assert.equal(h.tk().phase, 'idle', event);
    assert.equal(h.state.timeScale, 1, event);
  }
});

test('the telekinesis record stays small enough to ship every pass', () => {
  const h = boot();
  h.step();
  assert.ok(JSON.stringify(h.tk()).length < 1024);
  h.tk().lastCast = { tick: 1, boxes: Array(4).fill({ x0: 1.123456, z0: 2.123456, x1: 3.123456, z1: 4.123456 }), dir: { x: 0.123456789, z: 0.987654321 }, ids: Array.from({ length: 32 }, (_, i) => 100000 + i) };
  assert.ok(JSON.stringify(h.tk()).length < 1024);
});

// Every way out of aim ends in phase idle with the clock back at full speed and the ease-out asked
// for: the owner's worst bug class is a near-freeze that does not end (issue 1355).
test('every exit from aim ends idle at timeScale 1 with the ease-out, none leaves a stuck freeze', () => {
  const exits = {
    'cancel with no boxes': (h) => h.step(CANCEL),
    'cancel with boxes': (h) => { h.step(R(true, 90, 90)); h.step(R(false, 150, 150)); h.step(CANCEL); },
    'cancel in the middle of a drag (button still down)': (h) => { h.step(R(true, 90, 90)); h.step(CANCEL); },
    'cancel in the middle of a direction drag': (h) => { h.step(L(true, 5, 5)); h.step(CANCEL); },
    'tap with nothing lit': (h) => { h.step(R(true, 5, 5)); h.step(R(false, 5, 5)); },
    'fire': (h) => { h.step(R(true, 90, 90)); h.step(R(false, 150, 150)); h.step(L(true, 0, 0)); h.step(L(false, 50, 0)); },
    'fire with nothing caught': (h) => { h.step(L(true, 0, 0)); h.step(L(false, 50, 0)); },
    'aim window runs out': (h) => { for (let i = 0; i < Math.ceil(TELEKINESIS_AIM_WINDOW_S / DT) + 2; i++) h.step(); },
    'a screen opens (pause, map, blur)': (h) => { h.state.ui.screenStack = [{ id: 'pause' }]; h.step(); },
    'docking': (h) => { h.state.ui.docked = true; h.step(); },
    'death': (h) => { h.state.entities.get(1).alive = false; h.step(); },
    'scene change': (h) => { h.state.mode = 'menu'; h.step(); },
    'scene change event': (h) => h.system.bus.emit('mode:changed', { mode: 'menu' }),
    'save restore': (h) => h.system.bus.emit('save:restoring', {}),
  };
  for (const [name, exit] of Object.entries(exits)) {
    const h = boot();
    h.state.ui = h.state.ui || {};
    h.step(R(true, 0, 0));
    assert.equal(h.tk().phase, 'aim', name + ': entered aim');
    assert.equal(h.state.timeScale, TELEKINESIS_SCALE, name + ': slowed');
    exit(h);
    assert.equal(h.tk().phase, 'idle', name + ': phase');
    assert.equal(h.state.timeScale, 1, name + ': time is back at full speed');
    assert.equal(readTimeEaseMs(h.state), TELEKINESIS_EASE_OUT_MS, name + ': ramps out over the ease-out');
    assert.equal(h.tk().boxes.length, 0, name + ': no boxes left');
  }
});

test('the sim publishes one unsaved lead: target id plus the offset from the target to where a round meets it', async () => {
  const { resolveAimPoint, publishAimLead } = await import('../src/combat/aimPoint.js');
  const h = boot();
  h.state.entities.get(2).vel = { x: 40, z: 0 };
  h.state.player.targetId = 2; h.state.player.targetKind = 'hostile';
  publishAimLead(h.state); // the selection owner (autoTargetAssist) calls this each tick
  const lead = h.state.player.aimLead;
  assert.ok(lead, 'the lead record exists after one tick');
  const aim = resolveAimPoint(h.state);
  const body = h.state.entities.get(2);
  assert.equal(lead.valid, aim.lead);
  assert.equal(lead.targetId, 2);
  assert.ok(Math.abs(lead.dx - (aim.x - body.pos.x)) < 1e-9 && Math.abs(lead.dz - (aim.z - body.pos.z)) < 1e-9,
    'the offset is the guns\' own lead');
  assert.ok(JSON.stringify(lead).length < 200, 'a tiny record');
  h.state.player.targetId = null;
  publishAimLead(h.state);
  assert.deepEqual([h.state.player.aimLead.valid, h.state.player.aimLead.targetId], [false, null], 'no lock, no lead');
});

// The pilot nodes change the cast itself: Strong Mind throws harder, Wide Mind lays more boxes.
function castImpulse(nodes) {
  const h = boot();
  h.state.run.pilot = { nodes, points: {}, level: 5 };
  h.step(R(true, 0, 0));
  h.step(R(true, 80, 80)); h.step(R(false, 150, 150));
  h.step(L(true, 0, 0)); h.step(L(false, 100, 0));
  const c = consumePhysicsCommand(h.ids.find((e) => e.id === 2));
  return { h, x: c?.impulses?.[0]?.x ?? 0 };
}

test('Strong Mind: the same cast throws the same body harder', () => {
  const base = castImpulse([]);
  const strong = castImpulse(['conjurer_strong_mind']);
  assert.ok(base.x > 0 && strong.x > base.x, 'level 2 impulse ' + strong.x + ' beats level 1 ' + base.x);
  assert.ok(strong.h.tk().lastCast, 'it cast');
});

test('Wide Mind: two more boxes in one cast', () => {
  const lay = (nodes) => {
    const h = boot();
    h.state.run.pilot = { nodes, points: {}, level: 5 };
    h.step(R(true, 0, 0));
    for (let i = 0; i < 6; i++) { h.step(R(true, 90, 90)); h.step(R(false, 150, 150)); } // 12 ticks, inside the aim window
    return h.tk();
  };
  assert.equal(lay([]).boxes.length, TELEKINESIS_BASE_BOXES);
  assert.equal(lay(['conjurer_wide_mind']).boxes.length, TELEKINESIS_BASE_BOXES + 2);
  assert.equal(lay(['conjurer_wide_mind']).maxBoxes, TELEKINESIS_BASE_BOXES + 2, 'the render limit follows');
});

test('Cold Grip: a freshly boxed body is stopped dead and loses control, ready for the throw; without the node nothing holds', async () => {
  const { createCombatKernel } = await import('../src/combat/kernel.js');
  const run = (nodes) => {
    const h = boot();
    h.state.run.pilot = { nodes, points: {}, level: 5 };
    const kernel = createCombatKernel({ state: h.state, bus: h.system.bus, helpers: {} });
    const scheduled = [];
    const real = kernel.statuses.schedule.bind(kernel.statuses);
    kernel.statuses.schedule = (victim, rt, spec, ctx) => { scheduled.push([victim.id, spec.id, spec.durationTicks]); return real(victim, rt, spec, ctx); };
    h.system.registry = { get: (id) => (id === 'combat' ? { kernel } : null) };
    const body = h.ids.find((e) => e.id === 2); body.vel = { x: 30, z: 0 };
    h.step(R(true, 0, 0));
    h.step(R(true, 80, 80)); h.step(R(false, 150, 150));
    const status = scheduled.find(([id]) => id === 2);
    const cmd = consumePhysicsCommand(body);
    return { status, impulse: cmd?.impulses?.[0] };
  };
  const plain = run([]);
  assert.ok(!plain.status && !plain.impulse, 'no node, no hold');
  const cold = run(['conjurer_cold_grip']);
  assert.deepEqual(cold.status.slice(0, 2), [2, 'status_tumbling'], 'the boxed body lost control (the two-second tail is tested below)');
  assert.ok(cold.impulse && cold.impulse.x < 0 && Math.abs(cold.impulse.z) < 1e-6, 'a counter-impulse cancels its drift');
});

test('Cold Grip carries a live throw through the catch and cancel without snapping the hull upright', async () => {
  const { createCombatKernel } = await import('../src/combat/kernel.js');
  const { tumbleStates } = await import('../src/systems/tumbleStates.js');
  const h = boot();
  const { state, system, ids } = h;
  state.run.pilot = { nodes: ['conjurer_cold_grip'], points: {}, level: 5 };
  const kernel = createCombatKernel({ state, bus: system.bus, helpers: {} });
  system.registry = { get: id => id === 'combat' ? { kernel } : null };
  const tumble = Object.create(tumbleStates);
  tumble.init({ state, bus: system.bus, helpers: {}, registry: system.registry });
  const tick = (...edges) => { h.step(...edges); kernel.prePhysics(DT); tumble.update(DT, state); };
  system.bus.emit('massline:throw', { payloadId: 2, payloadSpeed: 170, exitAngle: 0, tick: state.tick });
  for (let i = 0; i < 18; i++) tick();
  const victim = ids[1];
  assert.ok(Math.abs(victim.pitch) > 0.1);
  tick(R(true, 0, 0));
  tick(R(true, 80, 80));
  for (const edge of [R(false, 150, 150), CANCEL]) {
    const before = victim.pitch;
    tick(edge);
    const change = Math.abs(victim.pitch - before);
    assert.ok(change > 0 && change < 0.2, 'rotation continues through ' + edge.kind);
  }
  assert.equal(h.tk().phase, 'idle');
  assert.ok(!h.tk().coldHeld);
});

test('Cold Grip: the hold outlasts the next tick, lasts while boxed, and ends about two seconds after the throw', async () => {
  const { createCombatKernel } = await import('../src/combat/kernel.js');
  const { tumbleStates } = await import('../src/systems/tumbleStates.js');
  const h = boot();
  h.state.run.pilot = { nodes: ['conjurer_cold_grip'], points: {}, level: 5 };
  const kernel = createCombatKernel({ state: h.state, bus: h.system.bus, helpers: {} });
  h.system.registry = { get: (id) => (id === 'combat' ? { kernel } : null) };
  const tumble = Object.create(tumbleStates);
  tumble.init({ state: h.state, bus: h.system.bus, helpers: {}, registry: h.system.registry });
  const held = () => !!h.state.combat?.entities?.['2']?.statuses?.status_tumbling;
  const tick = (...edges) => { h.step(...edges); kernel.prePhysics(DT); tumble.update(DT, h.state); };
  tick(R(true, 0, 0));
  tick(R(true, 80, 80)); tick(R(false, 150, 150));
  for (let i = 0; i < 8; i++) tick();
  assert.equal(h.tk().phase, 'aim', 'still aiming');
  assert.ok(held(), 'boxed: still held several ticks after the box closed');
  tick(L(true, 0, 0)); tick(L(false, 100, 0));
  assert.equal(h.tk().phase, 'idle', 'the throw ended the cast');
  for (let i = 0; i < 100; i++) tick();
  assert.ok(held(), 'a second after the throw it is still out of control');
  for (let i = 0; i < 40; i++) tick();
  assert.ok(!held(), 'about two seconds after the throw the hold is over');
});

test('Cold Grip: the held bodies survive a save and reload while boxed, and the throw still gives them the two-second tail', async () => {
  const { createCombatKernel } = await import('../src/combat/kernel.js');
  const { tumbleStates } = await import('../src/systems/tumbleStates.js');
  const h = boot();
  h.state.run.pilot = { nodes: ['conjurer_cold_grip'], points: {}, level: 5 };
  const kernel = createCombatKernel({ state: h.state, bus: h.system.bus, helpers: {} });
  const registry = { get: (id) => (id === 'combat' ? { kernel } : null) };
  h.system.registry = registry;
  const tumble = Object.create(tumbleStates);
  tumble.init({ state: h.state, bus: h.system.bus, helpers: {}, registry });
  const held = () => !!h.state.combat?.entities?.['2']?.statuses?.status_tumbling;
  let sys = h.system;
  const tick = (...edges) => { h.state.input.telekinesisEdges = edges; h.state.tick++; h.state.simTime += DT; primeCoreRows(h.state); sys.update(DT, h.state); kernel.prePhysics(DT); tumble.update(DT, h.state); };
  tick(R(true, 0, 0)); tick(R(true, 80, 80)); tick(R(false, 150, 150));
  tick();
  assert.ok(held() && h.tk().coldHeld.includes(2), 'boxed bodies are listed on the cast record');
  // the reload: the cast record goes through JSON and a brand new system takes over
  h.state.player.telekinesis = JSON.parse(JSON.stringify(h.tk()));
  sys = Object.create(telekinesis);
  sys.init({ state: h.state, bus: h.system.bus, helpers: {}, registry, timeEffects: h.effects });
  assert.deepEqual(h.tk().coldHeld.slice().sort(), [2, 3], 'the held ids came through the reload');
  tick(L(true, 0, 0)); tick(L(false, 100, 0));
  assert.equal(h.tk().phase, 'idle');
  assert.equal(h.tk().coldHeld, undefined, 'released and cleared');
  for (let i = 0; i < 100; i++) tick();
  assert.ok(held(), 'a second after the throw it is still held');
  for (let i = 0; i < 40; i++) tick();
  assert.ok(!held(), 'two seconds after the throw it is released, not left at the long boxed budget');
});

test('a reseat right-press that lands after the cast ended in the same step does not reopen aim or slow time', () => {
  const h = boot();
  h.step(R(true, 0, 0)); h.step(L(true, 0, 0));
  // Throw (left release) then the buffered reseat edge, as the sim reads them in one step.
  h.step(L(false, 50, 50), { ...R(true, 0, 0), reseat: true });
  assert.equal(h.tk().phase, 'idle', 'the stale reseat did not open aim again');
  assert.equal(h.state.timeScale, 1, 'slow time did not come back');
});

test('a reseat right-press during an open aim still moves the drag corner of the box', () => {
  const h = boot();
  h.step(R(true, 0, 0));
  h.step({ ...R(true, 90, 90), reseat: true });
  h.step(R(false, 140, 140));
  assert.equal(h.tk().boxes.length, 1);
  const b = h.tk().boxes[0];
  assert.deepEqual(b, { x0: 90, z0: 90, x1: 140, z1: 140 }, 'the box starts at the reseated corner');
});

test('grip identity: first and last gripped bodies survive a real move in the box', () => {
  const h = boot();
  const cast = () => {
    h.step(R(true, 0, 0));
    h.step(R(true, 80, 80)); h.step(R(false, 150, 150));
    h.step(L(true, 0, 0)); h.step(L(false, 100, 0));
    return [...h.tk().lastCast.ids];
  };
  const before = cast();
  assert.deepEqual([...before].sort(), [2, 3], 'the first cast grips ships 2 and 3');
  h.state.simTime = h.tk().readyAt;
  h.step(R(true, 0, 0));
  h.step(R(true, 80, 80)); h.step(R(false, 150, 150));
  const moved = h.state.entities.get(2);
  moved.pos.x += 5; moved.pos.z += 5;
  syncStepSpatialQuery(h.state, DT); // same published step: refit the moved row before the throw steps
  assert.equal(hasStepSpatialQuery(h.state), true, 'the grid stays published for the moved body in this step');
  h.step(L(true, 0, 0)); h.step(L(false, 100, 0));
  const after = [...h.tk().lastCast.ids];
  assert.equal(after[0], before[0], 'first gripped identity is unchanged after the move');
  assert.equal(after.at(-1), before.at(-1), 'last gripped identity is unchanged after the move');
  assert.deepEqual([...after].sort(), [2, 3], 'the moved cast still grips exactly ships 2 and 3');
  for (const id of [2, 3]) {
    const cmd = consumePhysicsCommand(h.state.entities.get(id));
    assert.ok(cmd?.impulses?.length >= 1, `ship ${id} still received a throw impulse after the move`);
  }
});
