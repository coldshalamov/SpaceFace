// What the pilot ropes in Swarm comes to one length he can swing. Real F, real keys, real Rapier.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { resolvePhysicsBodySpec } from '../src/core/physicsAuthority.js';
import { createRunState } from '../src/core/runState.js';
import { physics } from '../src/core/physics.js';
import { input } from '../src/systems/input.js';
import { actions } from '../src/systems/actions.js';
import { combat } from '../src/systems/combat.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { haul } from '../src/systems/haul.js';
import { stepFoundryLift } from '../src/systems/foundryGateCover.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { planFoundryHall } from '../src/data/foundryHall.js';
import { hazardTotemSpawnSpec } from '../src/systems/hazardTotems.js';
import { CRUCIBLE_RUPTURE } from '../src/data/redBarrel.js';
import { WEAPONS } from '../src/data/weapons.js';
import { weapons } from '../src/systems/weapons.js';
import { SWARM_RANK_SHOT_ID, SWARM_RANK_LONG_REEL_ID } from '../src/data/swarmRanks.js';
import { HAUL } from '../src/data/haul.js';
import { openingPilot } from './helpers/swarm-hand.mjs';

/** The Foundry, a ship nobody steers, and one body `away` from it that F has just put on the Rope. */
async function rope(t, away, { mass = 10, type = 'payload', dynamic = true, ruleset = 'swarm', flying = null, hull = 'ship_kestrel', record = null, armed = false } = {}) {
  const sim = createSimulation({ seed: 4, systems: [input, actions, physics, combat, tetherGameplay, haul, ...(armed ? [weapons] : [])] });
  const { state, registry, bus } = sim;
  const system = registry.get('physics');
  t.after(() => { system._disableSg02DynamicAuthority(); sim.dispose(); });
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  if (ruleset) {
    state.run = createRunState({ kind: 'survival', ruleset, seed: 4 });
    Object.assign(state.run, { arenaId: 'helios_core', wave: 1, phase: 'active' });
    if (record) state.run.pilot = record;
  }
  const { start } = planFoundryHall({ at: { x: 700, z: -650 } });
  const pilot = sim.spawn(makeShipEntitySpec(hull, { isPlayer: true, team: 0, pos: { ...start }, player: state.player }));
  state.playerId = pilot.id;
  if (flying) Object.assign(pilot.vel, flying);
  if (ruleset) ensureFoundryHall(state);
  const pos = { x: start.x + away, z: start.z };
  const load = sim.spawn(type === 'fire' ? hazardTotemSpawnSpec('fire', 'court', pos) : { type, pos, vel: { x: 0, z: 0 }, radius: 7, mass, hull: 200, hullMax: 200,
    physicsBody: { schemaVersion: 1, mass, radius: 7, inertiaY: 24.5 * mass, material: 'payload', dynamic, ccd: dynamic, revision: 0 },
    data: type === 'payload' ? { payloadType: 'freight' } : { typeId: 'ast_common_rock' } });
  assert.ok(await system.prepareBackend(state, { reset: true }));

  const send = event => registry.get('input').ingestLaneDomEvent(event);
  const line = state.player.tether;
  // The straight tow crosses the gatehouse. Physics has its moving steel,
  // so run the same door clock as survivalArena in this small simulation.
  const step = () => {
    sim.step(SIM_DT);
    stepFoundryLift(state, SIM_DT);
  };
  const run = (ticks, each = null) => { for (let i = 0; i < ticks; i++) { step(); each?.(i); } };
  const tap = (code, ticks = 1, point = null) => {
    send(flightKeyDownDescriptor(state, { code }, () => point));
    run(ticks);
    send(flightKeyUpDescriptor({ code }));
  };
  const refused = [], bumps = [];
  bus.on('physics:impact', p => { if ([p.aId, p.bId].includes(pilot.id) && [p.aId, p.bId].includes(load.id)) bumps.push(p.preSolveClosingSpeed); });
  for (const name of ['tether:lineControlDenied', 'toast']) bus.on(name, p => refused.push(p));
  const point = { ...load.pos, active: true, screenX: 750, screenY: 320 };
  step();
  send({ type: 'cursorProjection', ...point, tetherPointer: point });
  tap('KeyF', 1, point);
  assert.equal(state.player.tether.active && state.player.tether.targetId, load.id, 'F puts it on the Rope');
  /** How fast ship and load close on each other. */
  const closing = () => -((load.vel.x - pilot.vel.x) * (load.pos.x - pilot.pos.x) + (load.vel.z - pilot.vel.z) * (load.pos.z - pilot.pos.z)) / h.gap();
  const h = { state, pilot, load, registry, step, run, tap, refused, bumps, closing, rest: () => (state.player.tether || line).restLength,
    gap: () => Math.hypot(load.pos.x - pilot.pos.x, load.pos.z - pilot.pos.z) };
  return h;
}

test('a hot Crucible keeps the line the pilot chose on either side of its burn radius', async t => {
  for (const away of [160, 74]) {
    const h = await rope(t, away, { type: 'fire' });
    const caught = h.rest();
    h.run(150);
    t.diagnostic(JSON.stringify({ away, caught, length: h.rest(), distance: h.gap() }));
    assert.ok(h.state.player.tether.active);
    assert.equal(h.rest(), caught, 'the winch does not pull danger in or save a close catch');
    assert.equal(h.gap() >= CRUCIBLE_RUPTURE.safeTow, away >= CRUCIBLE_RUPTURE.safeTow);
    h.tap(away > CRUCIBLE_RUPTURE.safeTow ? 'BracketLeft' : 'BracketRight', 12);
    assert.ok(away > CRUCIBLE_RUPTURE.safeTow ? h.rest() < caught : h.rest() > caught);
  }
});

test('a crate roped far away winds in to swinging length and stays there', async t => {
  const h = await rope(t, 200);
  assert.ok(h.rest() > 180, `caught at ${h.rest()}`);
  const seen = [];
  let nearest = Infinity;
  h.run(120, () => seen.push({ rest: h.rest(), reeling: h.state.player.tether.reeling, strength: h.state.player.tether.reelStrength, rate: h.state.player.tether.lineLengthRate }));
  const done = seen.findIndex(row => Math.abs(row.rest - HAUL.swingLength) < 1e-3);
  assert.ok(done > 0, `at ${seen.at(-1).rest} after two seconds`);
  for (let i = 1; i < seen.length; i++) assert.ok(seen[i].rest <= seen[i - 1].rest + 1e-9, 'it never pays out');
  // The picture and the motor both read the line's own account of itself.
  const middle = seen[done >> 1];
  assert.ok(middle.reeling && middle.rate < 0 && middle.strength > 0.5, 'the winch is seen and heard working');
  assert.ok(!seen.at(-1).reeling && seen.at(-1).rate === 0 && seen.at(-1).strength === 0, 'and rests when it is in');
  const speed = Math.hypot(h.load.vel.x - h.pilot.vel.x, h.load.vel.z - h.pilot.vel.z);
  h.run(240, () => { nearest = Math.min(nearest, h.gap()); });
  t.diagnostic(`in after ${done + 1} ticks; two seconds in it moves at ${speed.toFixed(1)} WU/s to the ship and comes no nearer than ${nearest.toFixed(1)} WU`);
  assert.ok(Math.abs(h.rest() - HAUL.swingLength) < 1e-3, `still ${h.rest()} four seconds later`);
  assert.deepEqual(h.refused, [], 'nothing was asked for, so nothing is refused out loud');
});

test('first break on the same approach: Long Reel gathers sooner, Shot fires another bolt', async t => {
  async function catchAt(away, record) {
    const h = await rope(t, away, { record, armed: true });
    let wound = 0, arrived = 0, nearest = Infinity;
    h.run(180, i => {
      if (!wound && Math.abs(h.rest() - HAUL.swingLength) < 0.01) wound = i + 1;
      if (!arrived && h.gap() <= HAUL.swingLength + 3) arrived = i + 1;
      nearest = Math.min(nearest, h.gap());
    });
    assert.ok(wound && arrived && h.state.player.tether.active);
    assert.ok(Math.abs(h.rest() - HAUL.swingLength) < 0.01);
    assert.deepEqual(h.bumps, []);
    assert.deepEqual(h.refused, []);
    const gun = WEAPONS.find(w => w.id === 'wpn_pulse_laser_s');
    const mount = { ...gun, defId: gun.id };
    const count = h.state.entityIndex.projectiles.length;
    h.registry.get('weapons')._serviceProjectileWeapon(h.pilot, mount, gun, true, 100, SIM_DT, h.state, 0, null);
    return { wound, arrived, nearest, bolts: h.state.entityIndex.projectiles.length - count };
  }
  const pick = openingPilot(t, SWARM_RANK_LONG_REEL_ID);
  const base = await catchAt(200, null);
  const ranked = await catchAt(200, pick);
  const shot = await catchAt(200, openingPilot(t, SWARM_RANK_SHOT_ID));
  const report = JSON.stringify({ base, ranked, shot });
  assert.equal(base.bolts, 1, report);
  assert.equal(ranked.bolts, 1, report);
  assert.deepEqual(shot, { ...base, bolts: 2 }, report);
  t.diagnostic(report);
  assert.ok(ranked.wound <= base.wound * 0.85, report);
  assert.ok(ranked.arrived < base.arrived, report);
  assert.ok(ranked.nearest > HAUL.swingLength * 0.75, report);
  const capped = await catchAt(200, { ...pick, nodes: Array(3).fill(pick.nodes[0]), points: { rigger: 3 } });
  assert.ok(capped.wound < ranked.wound, JSON.stringify(capped));
  assert.ok(capped.nearest > HAUL.swingLength * 0.75, JSON.stringify(capped));
});

test('fly past a crate, rope it, and it comes round you fast on a short line', async t => {
  const h = await rope(t, 200, { flying: { x: 0, z: 100 } });
  h.run(120);
  const gaps = [];
  h.run(180, () => gaps.push(h.gap()));
  const round = Math.hypot(h.load.vel.x - h.pilot.vel.x, h.load.vel.z - h.pilot.vel.z);
  t.diagnostic(`it goes round at ${round.toFixed(1)} WU/s, ${Math.min(...gaps).toFixed(1)} to ${Math.max(...gaps).toFixed(1)} WU out`);
  assert.ok(Math.min(...gaps) > 85 && Math.max(...gaps) < 100, 'a steady circle');
  assert.ok(round > 1.5 * 100, 'well over the speed you passed it at');
});

test('sit still, or fly straight off, and it comes to hang at the end of the line instead of hitting you', async t => {
  for (const [name, away, options] of [
    ['a crate, from a ship at rest', 200, {}],
    ['a rock heavier than the ship, from close by', 120, { mass: 36 }],
    ['a rock, from the starter ship', 200, { hull: 'ship_hornet', mass: 18 }],
    ['a crate, flying straight off', 200, { flying: { x: -100, z: 0 } }],
    // This one comes in faster than the winch turns, and is there before the line is.
    ['a small thing from very far, flying straight off', 350, { mass: 4, flying: { x: -100, z: 0 } }],
    ['a heavy rock from close by, the starter ship flying straight off', 110, { hull: 'ship_hornet', mass: 36, flying: { x: -100, z: 0 } }],
  ]) {
    const h = await rope(t, away, options);
    const pilotMass = resolvePhysicsBodySpec(h.pilot).mass;
    let nearest = Infinity;
    h.run(420, () => { nearest = Math.min(nearest, h.gap()); });
    const drift = (pilotMass * h.pilot.vel.x + h.load.mass * h.load.vel.x) / (pilotMass + h.load.mass);
    t.diagnostic(`${name}: never nearer than ${nearest.toFixed(1)} WU, ${h.gap().toFixed(1)} out at the end, closing at ${h.closing().toFixed(1)}, both drifting at ${drift.toFixed(1)}`);
    assert.deepEqual(h.bumps, [], `${name}: it never touches the ship`);
    assert.ok(nearest > 80 && h.gap() < 95, `${name}: ${nearest} to ${h.gap()}`);
    assert.ok(Math.abs(h.closing()) < 3, `${name}: it hangs there (${h.closing()})`);
  }
});

test('only what the winch gave is held back: fly at it and your own speed is yours, touch the reel and so is the line', async t => {
  const at = await rope(t, 200, { flying: { x: 100, z: 0 } });
  at.run(150);
  assert.ok(Math.abs(at.bumps[0] - 100) < 5, `flown into at ${at.bumps[0]}`);

  const h = await rope(t, 200);
  // Before the winch has eased it to a stop at the end.
  while (h.rest() > HAUL.swingLength + 25) h.step();
  h.tap('BracketRight');
  const fast = h.closing();
  assert.ok(fast > 50, `it is still coming in at ${fast}`);
  h.run(20);
  assert.ok(h.closing() > 0.95 * fast, `and nothing holds it (${h.closing()})`);
});

test('one caught closer than that pays itself out to the same length, and swings there', async t => {
  const h = await rope(t, 40, { flying: { x: 0, z: 60 } });
  assert.ok(h.rest() < 45, `caught at ${h.rest()}`);
  const seen = [];
  h.run(90, () => seen.push({ rest: h.rest(), rate: h.state.player.tether.lineLength }));
  for (let i = 1; i < seen.length; i++) assert.ok(seen[i].rest >= seen[i - 1].rest - 1e-9, 'it only pays out');
  assert.ok(Math.abs(h.rest() - HAUL.swingLength) < 1e-3, `at ${h.rest()} after a second and a half`);
  assert.equal(h.state.player.tether.reeling, false, 'and rests there');
  let far = 0;
  h.run(240, () => { far = Math.max(far, h.gap()); });
  t.diagnostic(`out in ${seen.findIndex(row => Math.abs(row.rest - HAUL.swingLength) < 1e-3) + 1} ticks; swings as far as ${far.toFixed(1)} WU`);
  assert.ok(far > 80 && far < 100, `${far}`);
  assert.deepEqual(h.refused, []);

  // One touch of the reel and it is the pilot's: he can still hold a thing close on purpose.
  const mine = await rope(t, 40);
  mine.tap('BracketLeft');
  const held = mine.rest();
  mine.run(120);
  assert.equal(mine.rest(), held, 'the winch leaves it where he put it');

  // The winch did nothing here, so what the pilot's own flying jerks loose comes at him as it always did.
  const own = await rope(t, 60, { flying: { x: -100, z: 0 } });
  for (let i = 0; i < 240 && (own.closing() <= 0 || own.gap() > own.rest() + 2); i++) own.step();
  const fast = own.closing();
  own.run(10);
  t.diagnostic(`jerked loose at ${fast.toFixed(1)} WU/s, ${own.closing().toFixed(1)} ten ticks later`);
  assert.ok(fast > 10 && own.closing() > 0.95 * fast, `${fast} to ${own.closing()}`);
});

test('one touch of the reel and the line is the pilot\'s for the rest of the catch', async t => {
  const h = await rope(t, 200);
  while (h.rest() > 150) h.step();
  const before = h.rest();
  h.tap('BracketRight');
  assert.ok(h.rest() > before, 'that tick pays out and does not wind');
  const left = h.rest();
  h.run(180);
  assert.equal(h.rest(), left, 'and the winch does not start again');
  // Let go and catch it again: a new catch winds in.
  h.tap('KeyF');
  assert.equal(h.state.player.tether.active, false);
  h.run(30);
  const point = { ...h.load.pos, active: true, screenX: 750, screenY: 320 };
  h.tap('KeyF', 1, point);
  assert.equal(h.state.player.tether.active, true, 'caught again');
  h.run(120);
  assert.ok(h.rest() <= HAUL.swingLength + 1e-3, `${h.rest()}`);
});

test('two ships\' weight winds in; anything heavier, a fixed rock and Adventure do not', async t => {
  for (const [name, options, winds] of [
    ['36', { mass: 36 }, true],
    ['37', { mass: 37 }, false],
    ['a fixed rock', { mass: 30, type: 'asteroid', dynamic: false }, false],
    ['Adventure', { ruleset: null }, false],
  ]) {
    const h = await rope(t, 200, options);
    assert.equal(resolvePhysicsBodySpec(h.pilot).mass, 18);
    const caught = h.rest();
    h.run(150);
    if (winds) assert.ok(Math.abs(h.rest() - HAUL.swingLength) < 1e-3, `${name}: ${h.rest()}`);
    else assert.equal(h.rest(), caught, name);
  }
});
