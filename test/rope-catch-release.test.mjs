// What a catch and a let-go feel like: spread over a few steps, and the wreck is not slung back into the ship.
// Real keys, the real helm, Rapier and the real Rope, in the order the game runs them.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { createRunState } from '../src/core/runState.js';
import { physics } from '../src/core/physics.js';
import { queuePhysicsImpulse } from '../src/core/physicsAuthority.js';
import { launchShare, lineLaunchDv } from '../src/combat/masslineReleaseGeometry.js';
import { swingOf } from '../src/core/flight/swingCommand.js';
import { cloneSpringState } from '../src/core/physics/attachmentSprings.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { actions } from '../src/systems/actions.js';
import { combat } from '../src/systems/combat.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { input } from '../src/systems/input.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/ships.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { swarmDoorFittings } from '../src/ui/swarmDoorTraits.js';

const speedOf = (e) => Math.hypot(e.vel.x, e.vel.z);
const between = (value, low, high, what) => assert.ok(value >= low && value <= high, `${what}: ${value.toFixed(1)}, wanted ${low} to ${high}`);

async function flight(t, { hull = 'ship_kestrel', mode = 'adventure', mass = 35, away = 620, rot = 0, vel = { x: 0, z: 0 } } = {}) {
  const sim = createSimulation({ seed: 4, systems: [input, actions, flightV3, physics, combat, tetherGameplay] });
  const { state, registry, bus } = sim;
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.bounds = null;
  if (mode === 'swarm') {
    state.player.combatProfile = 'crucible';
    state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4 });
    Object.assign(state.run, { arenaId: 'helios_core', wave: 1, phase: 'active' });
  }
  const starter = NEW_GAME_STARTERS.find((s) => s.shipId === hull);
  const ship = sim.spawn(makeShipEntitySpec(hull, { isPlayer: true, team: 0, player: state.player, pos: { x: 0, z: 0 }, rot,
    fittings: mode === 'swarm' ? swarmDoorFittings(starter) : fittingsFromDefaultModules(hull, starter?.fittedModules ?? []) }));
  Object.assign(ship.vel, vel);
  state.playerId = ship.id;
  const load = sim.spawn({ type: 'payload', pos: { x: away, z: 0 }, radius: 7, mass, hull: 1e5, hullMax: 1e5,
    physicsBody: { schemaVersion: 1, mass, radius: 7, inertiaY: 24.5 * mass, material: 'payload', dynamic: true, ccd: true, revision: 0 },
    data: { payloadType: 'freight' } });
  const world = registry.get('physics');
  t.after(() => { world._disableSg02DynamicAuthority(); sim.dispose(); });
  assert.equal(await world.prepareBackend(state, { reset: true }), true);
  const send = (event) => registry.get('input').ingestLaneDomEvent(event);
  const CODES = { W: 'KeyW', A: 'KeyA', D: 'KeyD', X: 'KeyX', SHIFT: 'ShiftLeft' }, down = new Set();
  const keys = (...names) => {
    for (const code of [...down]) if (!names.some((n) => CODES[n] === code)) { send(flightKeyUpDescriptor({ code })); down.delete(code); }
    for (const n of names) if (!down.has(CODES[n])) { send(flightKeyDownDescriptor(state, { code: CODES[n] }, () => null)); down.add(CODES[n]); }
  };
  const gap = () => Math.hypot(load.pos.x - ship.pos.x, load.pos.z - ship.pos.z);
  /** Steps the game and returns the biggest change in the ship's velocity in one step. */
  const run = (steps, each = null) => {
    let worst = 0;
    for (let i = 0; i < steps; i++) {
      const { x, z } = ship.vel;
      sim.step(SIM_DT);
      worst = Math.max(worst, Math.hypot(ship.vel.x - x, ship.vel.z - z));
      if (each?.(i) === false) break;
    }
    return worst;
  };
  const F = () => {
    const was = state.player.tether?.active === true, point = { x: load.pos.x, z: load.pos.z, active: true, screenX: 750, screenY: 320 };
    send({ type: 'cursorProjection', ...point, tetherPointer: point });
    send(flightKeyDownDescriptor(state, { code: 'KeyF' }, () => point));
    let steps = 0;
    const worst = run(4, () => { steps++; return (state.player.tether?.active === true) === was; });
    send(flightKeyUpDescriptor({ code: 'KeyF' }));
    assert.equal(state.player.tether?.active === true, !was, 'F works');
    assert.equal(steps, 1, 'on the first step');
    return worst;
  };
  const cuts = [], catches = [];
  bus.on('tether:cut', (p) => cuts.push(p));
  bus.on('tether:latched', (p) => catches.push(p));
  return { sim, state, ship, load, keys, run, F, gap, cuts, catches };
}

/** W, Shift, past the load, and F at the closest point. */
async function flyby(t, options) {
  const f = await flight(t, { rot: Math.asin(80 / 620), ...options });
  f.keys('W'); f.run(72);
  f.keys('W', 'SHIFT'); f.run(36);
  f.keys('W');
  let best = Infinity;
  f.run(500, () => { const d = f.gap(); if (d > best) return false; best = d; });
  return f;
}

test('fly past a 35 t wreck, catch it, swing it and let go: no step is a jolt', async (t) => {
  const f = await flyby(t);
  let worst = f.F();
  worst = Math.max(worst, f.run(6));
  f.keys('W', 'A');
  worst = Math.max(worst, f.run(30));
  between(worst, 4, 15, 'the hardest step of the catch');
  f.run(120);
  const wreck = speedOf(f.load);
  f.F();
  const ship = speedOf(f.ship), [cut] = f.cuts;
  f.keys(); // so all he gains is the launch
  const [first, rest] = [f.run(1), f.run(11)];
  const gain = speedOf(f.ship) - ship;
  t.diagnostic(`catch ${worst.toFixed(1)}; wreck leaves at ${wreck.toFixed(0)}; launch ${cut.launchDv.toFixed(0)}, ship ${ship.toFixed(0)} and ${gain.toFixed(0)} more, steps ${first.toFixed(1)}, ${rest.toFixed(1)}`);
  between(wreck, 235, 265, 'the wreck leaves');
  between(cut.launchDv, 15, 45, 'the launch');
  between(Math.max(first, rest), 6, 20, 'the hardest step of the launch');
  assert.ok(first > 0.2 * cut.launchDv, `it answers on the very next step (${first})`);
  assert.ok(Math.abs(gain - cut.launchDv) < 12, `and the ship gets what the cut said (${gain} of ${cut.launchDv})`);
});

test('in Swarm the ship has its Adventure weight, so a 150 t wreck still leaves fast enough to break things', async (t) => {
  const f = await flyby(t, { mode: 'swarm', mass: 150 });
  assert.equal(f.ship.physicsBody.mass, 35);
  f.F();
  f.keys('W', 'A');
  f.run(100); // the catch
  let last = 0; // it speeds up and slows down as it goes round, so he picks the moment
  f.run(300, () => { const v = speedOf(f.load); if (v > 60 && v < last) return false; last = v; });
  const wreck = speedOf(f.load);
  f.F();
  t.diagnostic(`it leaves at ${wreck.toFixed(0)}`);
  between(wreck, 80, 105, 'the wreck leaves');
});

test('a wreck you fly away from does not come back like a ball', async (t) => {
  for (const mode of ['adventure', 'swarm']) {
    const f = await flight(t, { mode, away: 90, rot: Math.PI, vel: { x: -100, z: 0 } });
    f.run(1);
    f.F();
    let back = 0, gap = f.gap();
    f.run(120, () => { back = Math.max(back, (gap - f.gap()) / SIM_DT); gap = f.gap(); });
    t.diagnostic(`${mode}: back at ${back.toFixed(0)}`);
    between(back, 20, 35, `${mode}: a 35 t wreck caught at 100 comes back at`);
  }
});

test('a caught wreck is towed off smoothly: engine and rope do not tug against each other', async (t) => {
  for (const [mass, speed] of [[35, 100], [35, 195], [150, 195]]) {
    const f = await flight(t, { mass, away: 90, rot: Math.PI, vel: { x: -speed, z: 0 } });
    f.run(1);
    f.F();
    f.keys('W');
    f.run(14); // the snatch itself
    let tugs = 0, last = null;
    f.run(60, () => {
      const pull = f.ship.vel.x;
      if (last && Math.abs((pull - last.pull) - last.change) > 2) tugs++;
      last = { pull, change: last ? pull - last.pull : 0 };
    });
    assert.ok(tugs <= 1, `${mass} t at ${speed}: ${tugs} tugs in the second after the catch`);
  }
});

test('a catch he braked out of before the rope came tight kicks for the speed he has left', async (t) => {
  const f = await flight(t, { mass: 150, away: 120, rot: 0.9, vel: { x: 120, z: 150 } });
  f.run(1);
  f.F();
  assert.ok(Math.abs(f.catches[0].catchDv) > 25, `${f.catches[0].catchDv}`);
  f.keys('X');
  f.run(120);
  assert.ok(speedOf(f.ship) < 1 && f.state.player.tether.phase === 'slack', 'stopped on a slack rope');
  // A shove straight away from the load, so nothing takes him round it.
  const x = f.ship.pos.x - f.load.pos.x, z = f.ship.pos.z - f.load.pos.z, j = 60 * f.ship.physicsBody.mass / Math.hypot(x, z);
  queuePhysicsImpulse(f.ship, { x: x * j, y: 0, z: z * j });
  f.keys();
  f.run(200, () => f.state.player.tether.phase === 'slack');
  assert.notEqual(f.state.player.tether.phase, 'slack', 'the rope came tight');
  let across = 0;
  f.run(12, () => { across = Math.max(across, Math.abs(x * f.ship.vel.z - z * f.ship.vel.x) / Math.hypot(x, z)); });
  assert.ok(across < 2, `sent ${across} sideways`);
});

test('docking in the middle of a launch leaves none of it for the undock', async (t) => {
  const f = await flight(t, { mass: 150, away: 100, rot: Math.PI / 2, vel: { x: 0, z: 195 } });
  f.run(1);
  f.F();
  f.keys('W', 'A');
  f.run(120);
  f.F();
  f.keys();
  f.run(1);
  const berthed = speedOf(f.ship);
  f.state.mode = 'docked';
  f.sim.bus.emit('dock:docked', {});
  f.run(5);
  f.state.mode = 'flight';
  f.sim.bus.emit('dock:undocked', {});
  f.run(10);
  t.diagnostic(`launch ${f.cuts[0].launchDv.toFixed(0)}: ${berthed.toFixed(0)}, then ${speedOf(f.ship).toFixed(0)}`);
  assert.ok(f.cuts[0].launchDv > 100);
  assert.ok(speedOf(f.ship) < berthed + 30, `no more than the step already on its way: ${berthed} to ${speedOf(f.ship)}`);
});

test('boost, F, F: with no swing the borrowed speed still goes back', async (t) => {
  const f = await flight(t, { rot: Math.asin(80 / 620) });
  f.keys('W'); f.run(60);
  f.keys('W', 'SHIFT');
  let best = Infinity;
  f.run(400, () => { const d = f.gap(); if (d > best) return false; best = d; });
  f.F();
  f.keys('W'); f.run(6);
  f.F();
  f.run(190);
  between(speedOf(f.ship), 195, 260, 'three seconds later');
});

test('a straight tow let go flies on at the speed it always had', async (t) => {
  for (const [mass, was] of [[10, 195], [35, 194.65], [150, 110.01]]) { // measured before the catch and launch were spread
    const f = await flight(t, { mass, away: 60, rot: Math.PI });
    f.run(1);
    f.F();
    f.keys('W');
    f.run(180);
    f.F();
    f.run(12);
    assert.ok(Math.abs(speedOf(f.load) - was) < 0.02 * was, `${mass} t: ${speedOf(f.load).toFixed(1)} against ${was}`);
  }
});

test('the launch grows with how far you swung, from a quarter to all of it at half a lap', async (t) => {
  assert.deepEqual([0, Math.PI / 2, Math.PI, 20, NaN].map(launchShare), [0.25, 0.625, 1, 1, 0.25]);
  const shares = [];
  for (const steps of [10, 40, 120]) {
    const f = await flight(t, { mass: 5000, away: 100, rot: Math.PI / 2, vel: { x: 0, z: 150 } });
    f.run(1);
    f.F();
    f.keys('W', 'A');
    f.run(steps);
    const { swept } = swingOf(f.ship);
    f.F();
    const { x, z } = f.ship.pos, { vel } = f.ship;
    const full = lineLaunchDv(x - f.load.pos.x, z - f.load.pos.z, vel.x, vel.z, f.load.vel.x, f.load.vel.z);
    shares.push(f.cuts[0].launchDv / full);
    assert.ok(Math.abs(shares.at(-1) - launchShare(swept)) < 0.06, `${shares.at(-1)} after ${swept} rad`);
  }
  assert.ok(shares[0] < shares[1] && shares[1] < shares[2], `${shares}`);
});

test('a catch only kicks as hard as the load is heavy, with no step at the ship\'s own weight', async (t) => {
  const told = [];
  for (const mass of [10, 17, 30, 35, 40, 70, 200]) {
    const f = await flight(t, { mass, away: 90, rot: Math.PI / 2, vel: { x: 0, z: 150 } });
    f.run(1);
    f.F();
    told.push(Math.abs(f.catches[0].catchDv));
  }
  t.diagnostic(told.map((v) => v.toFixed(1)).join(' '));
  assert.deepEqual(told.slice(0, 2), [0, 0], 'under half his weight the load swings and he tows');
  for (let i = 1; i < told.length; i++) assert.ok(told[i] >= told[i - 1]);
  assert.ok(told[4] - told[2] < 12, 'a little heavier is a little more');
  assert.ok(Math.abs(told[5] - told[6]) < 0.5, 'and from twice his weight it is all there');
});

test('the saucer, whose field sets its speed every step, neither gains nor loses by letting go', async (t) => {
  const f = await flight(t, { hull: 'ship_saucer', mass: 5000, away: 100, rot: Math.PI / 2, vel: { x: 0, z: 150 } });
  f.run(1);
  f.F();
  f.keys('W', 'A');
  f.run(60);
  const before = speedOf(f.ship);
  f.F();
  let top = 0, least = Infinity;
  f.run(12, () => { top = Math.max(top, speedOf(f.ship)); least = Math.min(least, speedOf(f.ship)); });
  t.diagnostic(`${before.toFixed(1)}, then ${least.toFixed(1)} to ${top.toFixed(1)}`);
  between(before, 335, 345, 'its cruise');
  assert.ok(top - before < 2 && before - least < 2, `${before}, then ${least} to ${top}`);
});

test('what is left of the catch\'s give travels with a save, and an older save has none', () => {
  assert.equal(cloneSpringState({ wasTaut: true, catchS: 0.4 }).catchS, 0.4);
  assert.equal(cloneSpringState({ wasTaut: true }).catchS, 0);
});
