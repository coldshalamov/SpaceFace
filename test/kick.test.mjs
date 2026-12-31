// Shift's one press (src/core/flight/kick.js), flown through the real keys, helm and Rapier solve.
// Two ways it can go wrong: it stops being a slap in the direction the pilot chose, or a rhythm of keys turns it
// into speed for good. Both are checked on the four starting hulls.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createInputCommandHistory } from '../src/core/inputCommandSnapshot.js';
import { createCameraFramingState, noteBoostSurge } from '../src/render/cameraFraming.js';
import { physics } from '../src/core/physics.js';
import { queuePhysicsImpulse } from '../src/core/physicsAuthority.js';
import { hullFeelOf } from '../src/data/hullFeel.js';
import { serializeEntities } from '../src/save/sections/entities.js';
import { normalizePlayerEntitySave } from '../src/save/sanitize.js';
import { enhanceMobileTouch } from '../src/systems/mobile/bridge.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { SHIP_BY_ID } from '../src/data/ships.js';
import { actions } from '../src/systems/actions.js';
import { combat } from '../src/systems/combat.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { input } from '../src/systems/input.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/ships.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';

const DEG = 180 / Math.PI, S = (seconds) => Math.round(seconds / SIM_DT);
const HULLS = { Hitch: 'ship_kestrel', Shiv: 'ship_wasp', Mule: 'ship_mule', Hornet: 'ship_hornet' };
const CODE = { W: 'KeyW', A: 'KeyA', S: 'KeyS', D: 'KeyD', X: 'KeyX', SHIFT: 'ShiftLeft' };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const speedOf = (e) => Math.hypot(e.vel.x, e.vel.z);

/** A ship at cruise along +x with W down. */
async function rig(t, hull, { settle = 4, loadT = 0 } = {}) {
  const sim = createSimulation({ seed: 47, systems: [input, actions, flightV3, physics, combat, tetherGameplay] });
  const { state, registry, bus } = sim;
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  const kit = NEW_GAME_STARTERS.find((s) => s.shipId === hull)?.fittedModules ?? SHIP_BY_ID.get(hull).stockGuns ?? [];
  const ship = sim.spawn(makeShipEntitySpec(hull, { team: 0, isPlayer: true, player: state.player,
    pos: { x: 0, z: 0 }, rot: 0, fittings: fittingsFromDefaultModules(hull, kit) }));
  state.bounds = null;
  state.playerId = ship.id;
  const load = loadT ? sim.spawn({ type: 'payload', pos: { x: 900, z: 60 }, vel: { x: 0, z: 0 }, radius: 7, mass: loadT, hull: 1e5, hullMax: 1e5,
    physicsBody: { schemaVersion: 1, mass: loadT, radius: 7, inertiaY: 25 * loadT, material: 'payload', dynamic: true, ccd: true, revision: 0 }, data: { payloadType: 'freight' } }) : null;
  const solver = registry.get('physics');
  t.after(() => { solver._disableSg02DynamicAuthority(); sim.dispose(); });
  assert.equal(await solver.prepareBackend(state, {}), true);
  const down = new Set(), kicks = [], said = [];
  bus.on('ship:dash', (p) => kicks.push({ ...p, at: state.simTime }));
  bus.on('toast', (p) => said.push(p.text));
  const f = { sim, state, ship, load, kicks, said, top: 0,
    /** One press of the Rope key on the load. */
    rope() {
      const point = { x: load.pos.x, z: load.pos.z, active: true, screenX: 750, screenY: 320 }, hands = registry.get('input');
      hands.ingestLaneDomEvent({ type: 'cursorProjection', ...point, tetherPointer: point });
      hands.ingestLaneDomEvent({ type: 'keydown', code: 'KeyF', pressed: true });
      f.run(0.05);
      hands.ingestLaneDomEvent({ type: 'keyup', code: 'KeyF', pressed: false });
    },
    keys(names = '') {
      const want = new Set(names.split('+').filter(Boolean));
      for (const name of new Set([...down, ...want])) {
        if (down.has(name) === want.has(name)) continue;
        if (want.has(name)) down.add(name); else down.delete(name);
        registry.get('input').ingestLaneDomEvent({ type: want.has(name) ? 'keydown' : 'keyup', code: CODE[name], pressed: want.has(name) });
      }
    },
    run(seconds, each) {
      for (let i = 0; i < S(seconds); i++) { sim.step(SIM_DT); f.top = Math.max(f.top, speedOf(ship)); each?.(i); }
      return f;
    },
    fly(names, seconds, each) { f.keys(names); return f.run(seconds, each); },
    /** Degrees the path has come round to the right of +x. */
    course: () => Math.atan2(ship.vel.z, ship.vel.x) * DEG,
  };
  f.fly('W', settle);
  f.cruise = speedOf(ship);
  f.top = 0;
  return f;
}
const within = (got, low, high, what) => assert.ok(got >= low && got <= high, `${what}: ${got.toFixed(1)}, wanted ${low} to ${high}`);

for (const [name, hull] of Object.entries(HULLS)) {
  test(`${name}: the keys choose where a kick goes, and it is a slap`, async (t) => {
    const got = {};
    for (const [keys, low, high] of [['W', -1, 1], ['W+D', 35, 50], ['D', 75, 95], ['A', -95, -75]]) {
      const f = await rig(t, hull);
      f.fly(`${keys}+SHIFT`, 0.1);
      got[keys] = [f.course(), speedOf(f.ship)];
      within(f.course(), low, high, `${keys}+Shift, path after a tenth of a second`);
      assert.ok(speedOf(f.ship) > f.cruise * 1.6, `${keys}: ${speedOf(f.ship)} from ${f.cruise}`);
      assert.equal(f.kicks.length, 1);
      within(f.kicks[0].angle * DEG, low, high, 'the receipt says which way');
      assert.equal(f.kicks[0].kind, 'free');
      f.fly('W+SHIFT', 0.5);
      f.fly('W', 4);
      assert.ok(Math.abs(speedOf(f.ship) - f.cruise) < f.cruise * 0.01, `it was a loan: ${speedOf(f.ship)}`);
    }
    // All of it inside the hull's few steps, the first the biggest.
    const f = await rig(t, hull), gains = [];
    let last = f.cruise;
    f.fly('W+SHIFT', 0.2, () => { gains.push(speedOf(f.ship) - last); last = speedOf(f.ship); });
    const { boostPushSteps: steps } = hullFeelOf(hull), whole = gains.reduce((a, b) => a + b, 0);
    assert.ok(gains.slice(0, steps).reduce((a, b) => a + b, 0) > 0.9 * whole, `spread out: ${gains}`);
    assert.ok(gains[0] === Math.max(...gains) && gains[0] > f.cruise * 0.25, `first step ${gains[0]}`);
    t.diagnostic(`${JSON.stringify(got, (_, v) => typeof v === 'number' ? Math.round(v) : v)}, first step ${gains[0].toFixed(0)}`);
  });

  test(`${name}: S and Shift throws it back the way it came, and that is an exit and not a way to fight`, async (t) => {
    const f = await rig(t, hull), full = f.ship.boost.energy;
    f.fly('S+SHIFT', 0.1);
    const back = -f.ship.vel.x, spent = full - f.ship.boost.energy;
    assert.ok(back > 0.8 * f.cruise, `going back at ${back} from ${f.cruise}`);
    assert.equal(f.kicks[0].kind, 'back');
    within(spent / (f.ship.boost.max / hullFeelOf(hull).kicks), 1.4, 1.6, 'price in ordinary kicks');
    f.fly('S', 0.9);
    const one = -f.ship.vel.x;
    f.run(2);
    const three = -f.ship.vel.x;
    t.diagnostic(`back at ${back.toFixed(0)}, a second later ${one.toFixed(0)}, then ${three.toFixed(0)}`);
    assert.ok(one < 130 && three > 0 && three < 85, `S held after it: ${one}, ${three}`);
  });

  test(`${name}: no mashing leaves speed behind, and no plain kick passes the boost ceiling`, async (t) => {
    const card = hullFeelOf(hull), got = [];
    // What the pilot does on each press, and the keys between presses.
    const habits = {
      'left and right': [(n) => (n % 2 ? 'W+A' : 'W+D'), () => 'W'],
      'the keys alone, no W': [(n) => (n % 2 ? 'A' : 'D'), () => ''],
      'tapping the brake after each': [() => 'W+D', (i) => (i === 0 ? 'X' : 'W')],
      'back and on': [(n) => (n % 2 ? 'W' : 'S'), () => 'W'],
    };
    for (const [habit, [press, rest]] of Object.entries(habits)) for (const rate of habit === 'left and right' ? [4, 6, 9] : [6]) {
      const f = await rig(t, hull), beat = 60 / rate;
      const ceiling = f.cruise * card.boostTop * (1 + (f.ship.boost.topSpeedPct || 0));
      let before = '', sum = 0;
      for (let i = 0; i < S(12); i++) {
        const n = Math.floor(i / beat), at = Math.floor(i - n * beat), held = Math.ceil(beat / 2);
        const keys = at < held ? `${press(n)}+SHIFT` : rest(at - held);
        if (keys !== before) f.keys(before = keys);
        f.run(SIM_DT);
        if (i >= S(5)) sum += speedOf(f.ship) / S(7);
      }
      if (habit === 'left and right') {
        got.push(`mean ${Math.round(sum)}`);
        assert.ok(sum < 1.35 * f.cruise, `an empty tank is not a second engine: ${sum} on ${f.cruise} at ${rate} a second`);
      }
      assert.ok(f.top <= ceiling * 1.02, `${habit}, ${rate} a second: reached ${f.top}, ceiling ${ceiling}`);
      f.fly('W', 4);
      got.push(Math.round(speedOf(f.ship)));
      assert.ok(Math.abs(speedOf(f.ship) - f.cruise) <= 0.02 * f.cruise, `${habit}, ${rate} a second: left with ${speedOf(f.ship)} on ${f.cruise}`);
    }
    t.diagnostic(`left with ${got.join(', ')}`);
  });
}

test('a key a finger-width late still counts, a wrong one is corrected, and letting go redirects nothing', async (t) => {
  /** Shift at once; `then` is [seconds, keys] rows after it. Where the path points at `end`. */
  const at = async (first, then, end = 0.24) => {
    const f = await rig(t, 'ship_kestrel');
    f.keys(first);
    let clock = 0, course = 0;
    for (const [when, keys] of [then, [end, null]]) {
      if (when > clock) f.run(when - clock);
      clock = when;
      course = f.course();
      if (keys !== null) f.keys(keys);
    }
    return course;
  };
  for (const late of [0.05, 0.12]) {
    within(await at('W+SHIFT', [late, 'W+D+SHIFT']), 35, 50, `D ${late} s after Shift`);
  }
  within(await at('W+SHIFT', [0.2, 'W+D+SHIFT'], 0.3), 0, 25, 'D .2 s after Shift is a turn, not a kick');
  within(await at('W+A+SHIFT', [0.06, 'W+D+SHIFT']), 25, 50, 'A by mistake, then D');
  for (const tap of [0.034, 0.1, 0.15]) {
    within(await at('W+D+SHIFT', [tap, 'W']), 35, 50, `a ${tap} s tap`);
  }
});

test('a second press too soon waits, then goes the way it was pressed', async (t) => {
  const f = await rig(t, 'ship_kestrel');
  f.fly('W+D+SHIFT', 0.06);
  f.fly('W', 0.06);
  f.fly('W+A+SHIFT', 0.05);
  f.fly('W', 0.2);
  assert.equal(f.kicks.length, 2);
  within(f.kicks[1].at - f.kicks[0].at, 0.19, 0.23, 'seconds between them');
  within(f.kicks[1].angle * DEG, -46, -35, 'and it goes left');
});

test('a pilot who has already turned onto a gap is thrown down the gap', async (t) => {
  for (const hull of ['ship_kestrel', 'ship_wasp']) {
    const f = await rig(t, hull);
    f.keys('W+D');
    for (let i = 0; i < 90 && f.ship.rot * DEG < 45; i++) f.run(SIM_DT);
    const gap = f.ship.rot * DEG;
    f.fly('W+D+SHIFT', 0.15);
    within(f.course() - gap, -12, 25, `${hull}: degrees past the gap with D still down`);
  }
});

test('X never kicks, and a kick cut short by X or Escape leaves nothing behind', async (t) => {
  const f = await rig(t, 'ship_kestrel');
  f.fly('X', 0.1);
  let last = speedOf(f.ship);
  f.fly('X+SHIFT', 0.3, () => { assert.ok(speedOf(f.ship) <= last + 1e-6); last = speedOf(f.ship); });
  f.fly('SHIFT', 0.2);
  assert.equal(f.kicks.length, 0);

  // Shift for one step, then the brake for one step, over and over: what had landed is still a loan.
  for (const brake of ['X', 'S']) {
    const h = await rig(t, 'ship_kestrel');
    for (let i = 0; i < 20; i++) { h.fly('W+SHIFT', SIM_DT); h.fly(brake, SIM_DT); h.fly('W', 0.2); }
    h.run(4);
    assert.ok(Math.abs(speedOf(h.ship) - h.cruise) < 2, `${speedOf(h.ship)} after cutting kicks with ${brake}, cruise ${h.cruise}`);
  }

  // One step of the shove has landed when the helm goes to a menu.
  const g = await rig(t, 'ship_kestrel');
  g.keys('W+SHIFT');
  g.run(SIM_DT);
  g.state.ui.screenStack.push('probe');
  g.run(0.2);
  g.state.ui.screenStack.pop();
  g.keys('W');
  g.run(4);
  assert.ok(Math.abs(speedOf(g.ship) - g.cruise) < 2, `${speedOf(g.ship)} after a menu cut a kick, cruise ${g.cruise}`);
});

test('a blast that lands with the kick is his to keep, and a wall that takes and gives back is not', async (t) => {
  const got = {};
  for (const [what, blows] of Object.entries({ 'one step in': [[0, 200]], 'two steps in': [[1, 200]], 'as it ends': [[2, 200]], wall: [[0, -300], [1, 250]] })) {
    const f = await rig(t, HULLS.Hitch), m = f.ship.physicsBody?.mass || f.ship.mass;
    f.keys('W+SHIFT');
    f.run(0.1, (i) => { for (const [at, dv] of blows) if (i === at) queuePhysicsImpulse(f.ship, { x: dv * m, y: 0, z: 0 }); });
    got[what] = Math.round(speedOf(f.fly('W', 5).ship) - f.cruise);
  }
  t.diagnostic(JSON.stringify(got));
  for (const what of ['one step in', 'two steps in', 'as it ends']) within(got[what], 190, 205, what);
  within(got.wall, -2, 2, 'bounced off a wall on the kick');
});

test('an empty tank still bends the path a little and adds no speed', async (t) => {
  const f = await rig(t, 'ship_kestrel');
  f.ship.boost.energy = 0;
  f.ship.boost.regenRate = 0;
  f.top = 0;
  f.fly('W+D+SHIFT', 0.05);
  within(f.course(), 10, 25, 'degrees');
  assert.ok(f.top <= f.cruise + 1, `${f.top} on ${f.cruise}`);
  assert.equal(f.kicks.length, 1, 'it never refuses');
  assert.ok(f.kicks[0].power < 0.01, 'and everything that shows it knows it is weak');
  assert.deepEqual(f.said, []);
});

test('thirteen presses are thirteen kicks, on a full tank or a dry one, and nothing is ever said', async (t) => {
  for (const [name, hull] of Object.entries(HULLS)) {
    const f = await rig(t, hull), { kicks } = hullFeelOf(hull);
    for (let i = 0; i < 13; i++) { f.fly(`${i % 2 ? 'W+A' : 'W+D'}+SHIFT`, 0.1); f.fly('W', 0.15); }
    assert.equal(f.kicks.length, 13, name);
    assert.deepEqual(f.said, [], name);
    const power = f.kicks.map((kick) => kick.power);
    for (let i = 0; i < kicks - 1; i++) assert.equal(power[i], 1, `${name}: kick ${i + 1} is a whole one`);
    assert.ok(power.at(-1) > 0 && power.at(-1) < 0.35, `${name}: the last is weak, ${power.at(-1)}`);
    t.diagnostic(`${name}: ${power.map((p) => p.toFixed(2)).join(' ')}`);
  }
});

test('Shift held on past a burner gives back what the burner lent and stays an ordinary boost', async (t) => {
  const f = await rig(t, 'ship_kestrel'), ordinary = f.cruise * (hullFeelOf('ship_kestrel').boostTop + 0.02);
  Object.assign(f.ship.boost, { topSpeedPct: 0.4, burnDurS: 4, burnCdS: 12, drainRate: 5 });
  f.fly('W+SHIFT', 3.5);
  assert.ok(speedOf(f.ship) > ordinary * 1.2, `lit: ${speedOf(f.ship)}`);
  f.run(3);
  assert.equal(f.ship.flags.boosting, true);
  within(speedOf(f.ship), ordinary * 0.95, ordinary, 'the hull\'s own boost');
});

test('the Ironback\'s second hit goes where the keys point when Shift comes up, whichever finger is first', async (t) => {
  const go = async (...steps) => {
    const f = await rig(t, 'ship_ironback');
    f.fly('W+SHIFT', 0.5);
    const from = speedOf(f.ship);
    for (const [names, seconds] of steps) f.fly(names, seconds);
    f.run(0.25);
    t.diagnostic(`${steps.map(([names]) => names || '-').join(' ')}: ${from.toFixed(0)} to ${speedOf(f.ship).toFixed(0)} at ${f.course().toFixed(0)} deg`);
    return { f, from, pulse: f.kicks.filter((k) => k.kind === 'pulse') };
  };
  const right = await go(['D', 0.1]);
  assert.equal(right.pulse.length, 1);
  assert.ok(right.f.course() > 25, `thrown right: ${right.f.course()}`);
  const tank = right.f.ship.boost;
  assert.ok(tank.energy > 0 && tank.energy <= tank.max);
  // Shift up first, S first, and both at once.
  for (const steps of [[['', 0.05], ['S', 0.1]], [['W+S+SHIFT', 0.05], ['S', 0.1]], [['S', 0.1]]]) {
    const { f, from, pulse } = await go(...steps);
    assert.equal(pulse.length, 1);
    assert.ok(f.ship.vel.x < from * 0.1, `stopped or thrown back: ${from} to ${f.ship.vel.x}`);
  }
  const cut = await go(['X', 0.1]);
  assert.equal(cut.pulse.length, 0, 'X still refuses it');
});

test('with hold-to-toggle on, every press kicks, and every other one also ends the run', async (t) => {
  const f = await rig(t, 'ship_kestrel');
  f.state.settings.accessibility ||= {};
  f.state.settings.accessibility.holdToToggle = { boost: true };
  const running = [];
  for (const down of [0.1, SIM_DT, 0.1, SIM_DT]) {
    f.ship.boost.energy = f.ship.boost.max;
    f.fly('W+SHIFT', down);
    f.fly('W', 0.4);
    running.push(f.ship.flags.boosting === true);
  }
  assert.equal(f.kicks.length, 4);
  assert.deepEqual(running, [true, false, true, false]);
});

test('a stick that points where to fly sends the kick exactly there', async (t) => {
  // Pointing 20 degrees off the nose is not a D key. The keys the pad would press say 45.
  const f = await rig(t, 'ship_kestrel');
  const update = input.update;
  for (const want of [20, -70, 160]) {
    const a = want / DEG, source = f.sim.registry.get('input');
    source.update = function (dt, state) {
      update.call(this, dt, state);
      Object.assign(state.input, { moveX: Math.sin(a), moveZ: Math.max(0, Math.cos(a)), backing: Math.max(0, -Math.cos(a)),
        turnIntent: Math.sign(a), brake: Math.cos(a) < 0, boost: true, flyHeading: f.ship.rot + a });
    };
    f.kicks.length = 0;
    f.run(SIM_DT);
    source.update = update;
    f.run(3);
    within(f.kicks[0].angle * DEG, want - 1, want + 1, 'degrees off the nose');
  }
});

test('the recorded command carries S held through the brake, so a replay kicks back too', () => {
  const history = createInputCommandHistory({ capacity: 4 });
  history.record(1, { moveZ: 0, brake: true, backing: 1, boost: true, actions: {} });
  history.record(2, { moveZ: 1, boost: false, flyHeading: 2, actions: {} });
  assert.equal(history.read(1).data.axes.backing, 1);
  const [first, second] = history.toFrames();
  assert.equal(first.input.backing, 1);
  assert.equal('backing' in second.input, false);
  assert.equal('flyHeading' in first.input, false);
  assert.equal(second.input.flyHeading, 2);
});

test('the flame comes from the side opposite the kick, and the view goes with it', async (t) => {
  const jets = async (keys) => {
    const f = await rig(t, 'ship_kestrel');
    f.fly(`${keys}+SHIFT`, SIM_DT);
    const { rot, _nozzleControl: n } = f.ship;
    return { ...n, rot, f };
  };
  const right = await jets('D'), left = await jets('A'), back = await jets('S'), on = await jets('W');
  assert.ok(right.lateral > 400 && left.lateral < -400, `side jets ${right.lateral} and ${left.lateral}`);
  assert.ok(back.reverse > 400 && back.main === 0, `bow jets ${back.reverse}, main ${back.main}`);
  assert.ok(on.main > 400 && on.reverse === 0, `main engine ${on.main}`);
  const { f } = right;
  f.fly('W', 1);
  assert.deepEqual([f.ship._flightFrame.kickX, f.ship._flightFrame.kickZ], [0, 0], 'and they go out');

  const framing = createCameraFramingState();
  noteBoostSurge(framing, f.state, { shipId: f.ship.id, heading: f.ship.rot + Math.PI / 2 });
  noteBoostSurge(framing, f.state, { shipId: f.ship.id, burnDir: null, heading: f.ship.rot + Math.PI / 2 });
  const { peakX, peakZ } = framing.surge;
  assert.ok(Math.abs(wrap(Math.atan2(peakZ, peakX) - f.ship.rot - Math.PI / 2)) < 0.01, 'the picture surges the way the ship went');
});

test('wiggling a crate on the rope and pressing Shift is no engine: a kick round it adds its shove and no more', async (t) => {
  const f = await rig(t, 'ship_kestrel', { settle: 3, loadT: 10 });
  while (f.load.pos.x - f.ship.pos.x > 95) f.run(SIM_DT);
  f.rope();
  assert.equal(f.state.player.tether?.active, true, 'on the rope');
  f.fly('W', 1.5);
  const push = f.ship.boost.dashImpulse;
  let swung = 0;
  for (let n = 0; n < 8; n++) {
    const turn = n % 2 ? 'W+D' : 'W+A';
    f.fly(turn, 0.3);
    const before = speedOf(f.ship);
    f.fly(`${turn}+SHIFT`, 0.05);
    if (f.kicks.at(-1).swung) {
      swung++;
      assert.ok(speedOf(f.ship) < before + push + 20, `kick ${n}: ${before} to ${speedOf(f.ship)}, a shove of ${push}`);
    }
    f.run(0.07);
    f.fly('W', 0.4);
  }
  assert.ok(swung >= 3, `${swung} of them went round it`);
  f.rope();
  f.fly('W', 4);
  t.diagnostic(`left with ${speedOf(f.ship).toFixed(0)} on ${f.cruise.toFixed(0)}`);
  assert.ok(speedOf(f.ship) < 2.6 * f.cruise, `left with ${speedOf(f.ship)}`);
});

test('a save made while the kick fades still owes it after the load', async (t) => {
  const f = await rig(t, 'ship_kestrel');
  f.fly('W+D+SHIFT', 0.1);
  f.fly('W', 0.05);
  assert.ok(speedOf(f.ship) > 1.8 * f.cruise);
  const { player } = JSON.parse(JSON.stringify(serializeEntities({ state: f.state })));
  assert.ok(player.boost._lent > 150, `owes ${player.boost._lent}`);
  const back = normalizePlayerEntitySave(player, f.state.player, { items: {} }, f.state);
  assert.deepEqual([back.vel.x, back.vel.z], [f.ship.vel.x, f.ship.vel.z]);
  f.ship.boost = back.boost;
  f.sim.bus.emit('save:loaded', {});
  f.run(4);
  assert.ok(Math.abs(speedOf(f.ship) - f.cruise) < 2, `${speedOf(f.ship)} on ${f.cruise}`);
  const { player: rested } = serializeEntities({ state: f.state });
  assert.equal('_lent' in rested.boost, false, 'and a ship that owes nothing says nothing');
});

test('a tap that is over before the next step still kicks, and W pressed in the same chord counts', async (t) => {
  const f = await rig(t, 'ship_kestrel');
  f.keys('W+SHIFT');
  f.keys('W');
  f.run(0.1);
  assert.equal(f.kicks.length, 1);
  assert.equal(f.ship.flags.boosting, false, 'and nothing is left held');

  const at = async (first, then, after) => {
    const g = await rig(t, 'ship_kestrel'), full = g.ship.boost.energy;
    g.fly(first, after);
    g.fly(then, 0.15);
    return { course: g.course(), spent: (full - g.ship.boost.energy) / (g.ship.boost.max / hullFeelOf('ship_kestrel').kicks) };
  };
  within((await at('D+SHIFT', 'W+D+SHIFT', 0.034)).course, 35, 50, 'D, Shift, W all together');
  within((await at('D+SHIFT', 'W+D+SHIFT', 0.1)).course, 75, 95, 'D and Shift, then W to fly on');
  // Holding Shift on costs a little too, the same for both.
  const first = await at('S+SHIFT', 'S+SHIFT', 0.05), late = await at('W+SHIFT', 'S+SHIFT', 0.05);
  assert.ok(Math.abs(late.course) > 175, `S a moment late still goes back: ${late.course}`);
  within(late.spent - first.spent, -0.02, 0.1, 'and costs what a kick back costs');
});

test('on the phone the kick goes where the thumb points, and the Boost key kicks on every tap', async (t) => {
  const f = await rig(t, 'ship_kestrel'), deck = { active: false, axes: {}, actions: {}, isConnected() { return this.active; } };
  // The page's own deck, sending each frame to the reducer the simulation reads, as the worker lane does.
  const page = { tick: 1, mode: 'flight', playerId: 1, player: { alive: true }, settings: { controls: { touch: {} } }, input: {},
    ui: { screenStack: [] }, entities: new Map([[1, f.ship]]) };
  const held = () => false, host = { _held: held, _heldExcept: held, _holdToggleLatches: {} };
  enhanceMobileTouch(deck, { state: page, bus: { emit() {}, on: () => () => {} } }, {
    win: { innerWidth: 390, innerHeight: 844, navigator: { maxTouchPoints: 5 }, matchMedia: () => ({ matches: true }) },
    doc: { body: { classList: { contains: () => false } }, documentElement: { dataset: {} } },
    mountView: () => ({ root: {}, render() {}, applyConfig() {}, cancelAll() {}, destroy() {} }) });
  deck.autoDetect();
  const { model } = deck.mobile, hands = f.sim.registry.get('input');
  const run = (seconds) => f.run(seconds, () => {
    deck.tick(SIM_DT, page, host);
    hands.ingestLaneDomEvent({ type: 'touchFrame', frame: JSON.parse(JSON.stringify(deck.mobile.frame, (_, v) => (v instanceof Set ? [...v] : v))) });
  });
  f.keys('');
  run(0.1);
  // `off` degrees round from the nose. Without a camera the deck reads the thumb as x and minus z.
  const thumb = (id, off) => {
    const a = f.ship.rot + off / DEG;
    model.begin(id, 'stick', 100, 200, 0, 70);
    model.move(id, 100 + 60 * Math.cos(a), 200 - 60 * Math.sin(a), 40);
  };
  let id = 0;
  for (const off of [20, 135, 178]) {
    thumb(++id, off);
    run(SIM_DT * 2);
    const n = f.kicks.length, nose = f.ship.rot;
    assert.equal(model.toggleBoost(), true);
    run(0.1);
    assert.equal(f.kicks.length, n + 1);
    within(wrap(f.kicks[n].heading - nose) * DEG, off - 12, off + 12, `thumb ${off} degrees off the nose`);
    assert.equal(model.toggleBoost(), false);
    run(0.3);
    assert.equal(f.kicks.length, n + 2, 'the tap that puts the boost out kicks too');
    assert.equal(f.ship.flags.boosting, false, 'and it is out');
    model.end(id, 100, 200, 400, true);
    run(2);
  }
});

test('Shift under a boosting autopilot takes the helm back and kicks', async (t) => {
  const f = await rig(t, 'ship_kestrel');
  f.keys('');
  f.state.nav.autopilot = { active: true, target: { x: f.ship.pos.x + 9000, z: 0 } };
  f.run(1);
  assert.equal(f.ship.flags.boosting, true, 'it was boosting for him');
  assert.equal(f.kicks.length, 0);
  f.fly('D+SHIFT', 0.1);
  assert.equal(f.state.nav.autopilot.active, false);
  assert.equal(f.kicks.length, 1);
  assert.ok(f.course() > 45, `thrown right: ${f.course()}`);
});
