// The sling (src/core/flight/kick.js): Shift and F together at the end of a real swing. Real keys, helm, Rapier and Rope.
// What it has to be: a hill whose top is "together", a shove shared by weight, nothing without a swing, and an order
// given after F still wins.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { createCameraFramingState, noteBoostSurge, noteSlingSurge } from '../src/render/cameraFraming.js';
import { hullFeelOf } from '../src/data/hullFeel.js';
import { SHIP_BY_ID } from '../src/data/ships.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { actions } from '../src/systems/actions.js';
import { combat } from '../src/systems/combat.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { input } from '../src/systems/input.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/ships.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';

const CODE = { W: 'KeyW', A: 'KeyA', S: 'KeyS', D: 'KeyD', F: 'KeyF', SHIFT: 'ShiftLeft' };
const speedOf = (e) => Math.hypot(e.vel.x, e.vel.z), S = (seconds) => Math.round(seconds / SIM_DT);

/** On the Rope beside a load, crossing it at 195. */
async function rig(t, { hull = 'ship_kestrel', mass = 35, tow = false, flying = 0 } = {}) {
  const sim = createSimulation({ seed: 6, systems: [input, actions, flightV3, physics, combat, tetherGameplay] });
  const { state, registry, bus } = sim, hands = registry.get('input');
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.bounds = null;
  const kit = NEW_GAME_STARTERS.find((s) => s.shipId === hull)?.fittedModules ?? SHIP_BY_ID.get(hull).stockGuns;
  const ship = sim.spawn(makeShipEntitySpec(hull, { isPlayer: true, team: 0, player: state.player, pos: { x: 0, z: 0 },
    rot: tow ? Math.PI : Math.PI / 2, fittings: fittingsFromDefaultModules(hull, kit) }));
  if (!tow) ship.vel.z = 195;
  state.playerId = ship.id;
  const load = sim.spawn({ type: 'payload', pos: { x: tow ? 60 : 95, z: 0 }, vel: { x: 0, z: flying }, radius: 7, mass, hull: 1e5, hullMax: 1e5,
    physicsBody: { schemaVersion: 1, mass, radius: 7, inertiaY: 24.5 * mass, material: 'payload', dynamic: true, ccd: true, revision: 0 },
    data: { payloadType: 'freight' } });
  const world = registry.get('physics');
  t.after(() => { world._disableSg02DynamicAuthority(); sim.dispose(); });
  assert.equal(await world.prepareBackend(state, { reset: true }), true);
  const down = new Set(), slings = [], cuts = [], dashes = [];
  bus.on('massline:sling', (p) => slings.push(p));
  bus.on('tether:cut', (p) => cuts.push(p));
  bus.on('ship:dash', (p) => dashes.push(p));
  const f = { sim, state, ship, load, slings, cuts, dashes, peak: 0,
    keys(names = '') {
      const want = new Set(names.split('+').filter(Boolean)), at = { x: load.pos.x, z: load.pos.z, active: true, screenX: 750, screenY: 320 };
      if (want.has('F')) hands.ingestLaneDomEvent({ type: 'cursorProjection', ...at, tetherPointer: at });
      for (const name of new Set([...down, ...want])) {
        if (down.has(name) === want.has(name)) continue;
        if (want.has(name)) down.add(name); else down.delete(name);
        hands.ingestLaneDomEvent({ type: want.has(name) ? 'keydown' : 'keyup', code: CODE[name], pressed: want.has(name) });
      }
    },
    fly(names, seconds) {
      f.keys(names);
      for (let i = 0; i < S(seconds); i++) { sim.step(SIM_DT); f.peak = Math.max(f.peak, speedOf(ship)); }
      return f;
    } };
  f.fly('', SIM_DT).fly('F', SIM_DT);
  assert.equal(state.player.tether?.active, true, 'on the rope');
  return f;
}

/** Round the load for `swing` seconds, then F, with Shift `shift` seconds after it (before it when negative). */
async function letGo(t, { shift = null, swing = 1.6, after = 'W', hold = 'W+A', keep = 0, ...options } = {}) {
  const f = await rig(t, options), lead = shift < 0 ? -shift : 0;
  f.fly(hold, swing - lead);
  if (lead) f.fly(`${hold}+SHIFT`, lead);
  f.peak = 0;
  const share = shift === 0 ? '+SHIFT' : lead ? '+SHIFT' : '';
  if (shift > 0) f.fly(`${after}+F`, SIM_DT).fly(after, shift - SIM_DT).fly(`${after}+SHIFT`, SIM_DT);
  else f.fly(`${after}+F${share}`, SIM_DT);
  assert.equal(f.cuts.length, 1);
  f.fly(after, 0.6);
  f.out = speedOf(f.load);
  f.kept = speedOf(f.fly(after, keep).ship);
  return f;
}

test('the top of the hill is Shift and F together, for the ship and for what it throws', async (t) => {
  const early = [], late = [];
  for (const apart of [0, 0.05, 0.1, 0.15, 0.3]) {
    early.push(await letGo(t, { shift: -apart || 0, keep: 1.4 }));
    late.push(await letGo(t, { shift: apart, keep: 1.4 }));
  }
  const plain = await letGo(t, { keep: 1.4 }), apart = await letGo(t, { shift: 0.35, keep: 1.4 });
  assert.equal(plain.slings.length, 0);
  const say = (f) => `${f.peak.toFixed(0)}, keeps ${f.kept.toFixed(0)}, load ${f.out.toFixed(0)}`;
  t.diagnostic(`F alone ${say(plain)}; Shift far too late ${say(apart)}`);
  for (const side of [early, late]) {
    t.diagnostic(side.map(say).join(' | '));
    for (let i = 1; i < side.length; i++) {
      assert.ok(side[i].slings[0].grade < side[i - 1].slings[0].grade, 'graded lower');
      assert.ok(side[i].peak < side[0].peak && side[i].kept < side[i - 1].kept, `ship ${say(side[i])} after ${say(side[i - 1])}`);
      if (side === late) assert.ok(side[i].peak > apart.peak - 5, `a near miss is no worse than an ordinary kick: ${side[i].peak} and ${apart.peak}`);
      assert.ok(side[i].out < side[i - 1].out, `load ${side[i].out} after ${side[i - 1].out}`);
    }
  }
  assert.ok(early[0].peak > plain.peak + 180 && early[0].out > plain.out + 130, 'and it is worth learning');
  assert.equal(apart.slings.length, 0, 'then they are two separate things');
});

test('ship and load share it by weight, and it lands at once', async (t) => {
  for (const mass of [10, 35, 150]) {
    const f = await rig(t, { mass });
    f.fly('W+A', 1.6);
    const load = speedOf(f.load), weight = f.ship.physicsBody.mass;
    f.fly('W+F+SHIFT', SIM_DT);
    f.fly('W', 2 * SIM_DT);
    const [{ grade, shipDv, loadDv }] = f.slings, share = hullFeelOf('ship_kestrel').sling * weight / (weight + mass);
    t.diagnostic(`${mass} t: ship ${shipDv.toFixed(0)}, load ${loadDv.toFixed(0)}, load at ${load.toFixed(0)} then ${speedOf(f.load).toFixed(0)}`);
    assert.equal(grade, 1);
    assert.ok(Math.abs(loadDv - share) < 0.02 * share, `${loadDv}, its share is ${share}`);
    assert.ok(speedOf(f.load) > load + 0.9 * loadDv, 'the load has all of it within three steps');
    assert.equal(f.cuts[0].loadDv, loadDv, 'and the throw is told');
  }
});

test('no swing, no sling: a straight tow and a touch give nothing', async (t) => {
  for (const mass of [10, 35, 150]) {
    const f = await rig(t, { mass, tow: true });
    f.fly('W', 3).fly('W+F+SHIFT', SIM_DT);
    assert.equal(f.slings.length, 0, `${mass} t in a straight line`);
  }
  assert.equal((await letGo(t, { shift: 0, swing: 0.2 })).slings.length, 0, 'the first moment of a swing');
});

test('a key pressed after F is an order and beats the sling; the turn he was still holding does not', async (t) => {
  for (const [after, what] of [['D', 'the other way'], ['S', 'back']]) {
    const f = await letGo(t, { shift: 0.1, after });
    assert.equal(f.slings.length, 0, what);
    assert.equal(f.dashes.at(-1).kind, after === 'S' ? 'back' : 'free');
  }
  assert.equal((await letGo(t, { shift: 0.1, after: 'W+A' })).slings.length, 1);
});

test('letting go and catching it again leaves nothing for the next Shift to sling', async (t) => {
  const f = await rig(t, { mass: 150 });
  f.fly('W+A', 1.6).fly('W+F', SIM_DT).fly('W', SIM_DT).fly('W+F', SIM_DT);
  assert.equal(f.state.player.tether.active, true);
  f.fly('W+SHIFT', 0.1);
  assert.equal(f.slings.length, 0);
});

test('on a taut rope with a load, S and the key against the swing still throw the ship where they point', async (t) => {
  for (const [names, kind] of [['W+D+SHIFT', 'free'], ['S+SHIFT', 'back']]) {
    const f = await rig(t, { mass: 150 });
    f.fly('W+A', 1.2);
    f.fly(names, 0.1);
    assert.equal(f.dashes.at(-1).kind, kind);
    f.fly(`${names.replace('+SHIFT', '')}+F`, SIM_DT);
    assert.equal(f.slings.length, 0, `${names} is no part of a let-go`);
  }
});

test('what stays is never past 2.5 times cruise (3 for the Hornet), and it costs one kick', async (t) => {
  for (const [hull, keep] of [['ship_kestrel', 2.5], ['ship_wasp', 2.5], ['ship_mule', 2.5], ['ship_hornet', 3]]) {
    const f = await rig(t, { hull, mass: 150 });
    f.fly('W+A', 2.4);
    const tank = f.ship.boost.energy;
    f.fly('W+F+SHIFT', SIM_DT).fly('W', SIM_DT);
    const spent = (tank - f.ship.boost.energy) / f.ship.boost.max;
    f.fly('W', 4);
    const cruise = { ship_kestrel: 195, ship_wasp: 224, ship_mule: 169, ship_hornet: 168 }[hull];
    t.diagnostic(`${hull}: peak ${f.peak.toFixed(0)}, keeps ${speedOf(f.ship).toFixed(0)}, ${(spent * hullFeelOf(hull).kicks).toFixed(2)} kicks`);
    assert.equal(f.slings.length, 1);
    assert.ok(speedOf(f.ship) <= keep * cruise + 3, `${hull} keeps ${speedOf(f.ship)}`);
    if (hull !== 'ship_hornet') assert.ok(Math.abs(spent * hullFeelOf(hull).kicks - 1) < 0.05, `${hull} paid ${spent}`); // hers comes back at a good let-go
  }
});

test('slinging off the same load over and over does not pile up speed for good', async (t) => {
  // The load is flying too by then, and round it a swing goes past the cap with nobody lending him anything.
  const left = [];
  for (const mass of [35, 150]) for (const hold of ['W+A', 'W+A+SHIFT']) for (const shift of ['', '+SHIFT']) {
    const f = await rig(t, { mass });
    for (let i = 0; i < 10 && f.state.player.tether?.active; i++) {
      f.fly(hold, 1.6).fly(`W+F${shift}`, 0.05).fly(`W${shift}`, 0.1).fly('W+F', 0.05).fly('W', SIM_DT);
    }
    if (f.state.player.tether?.active) f.fly('W+F', 0.05);
    f.fly('W', 8);
    left.push(`${mass} t, ${hold}, F${shift}: top ${f.peak.toFixed(0)}, keeps ${speedOf(f.ship).toFixed(0)}`);
    assert.ok(speedOf(f.ship) <= 1.1 * 2.5 * 195, left.at(-1)); // a tug as the line comes tight is his, and is small
  }
  t.diagnostic(left.join('. '));
});

test('a tug from a crate that is flying away gives no more for good than a swing does', async (t) => {
  const f = await rig(t, { mass: 35, flying: 3000 });
  f.fly('W', 0.12);
  const dragged = f.peak;
  f.fly('W+F', 0.05).fly('W', 8);
  t.diagnostic(`dragged to ${dragged.toFixed(0)}, keeps ${speedOf(f.ship).toFixed(0)}, ${f.cuts.length} let go`);
  assert.ok(f.cuts.length > 0 && f.peak > 2.7 * 195, `dragged to ${f.peak}`);
  assert.ok(speedOf(f.ship) <= 2.5 * 195 + 3, `keeps ${speedOf(f.ship)}`);
});

test('the view surges further for a good sling than for any boost', () => {
  const state = { playerId: 1, entities: new Map([[1, { rot: 0, vel: { x: 0, z: 0 } }]]), player: {} };
  const reach = (note, payload) => { const c = createCameraFramingState(); note(c, state, { shipId: 1, heading: 0, ...payload }); return c.surge.peakX; };
  const boost = reach(noteBoostSurge, {});
  assert.ok(reach(noteSlingSurge, { grade: 1 }) > 1.4 * boost && reach(noteSlingSurge, { grade: 0.3 }) < boost);
});
