// What a let-go says must match what it did. The Rope comes tight over a few steps after a catch ('capture') and F
// pays no launch there, so an F in those steps is an unhook, not a sling or a perfect release.
// Real keys, the real helm, Rapier and the real Rope, as in rope-catch-release.test.mjs, plus the release receipts.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { physics } from '../src/core/physics.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { actions } from '../src/systems/actions.js';
import { combat } from '../src/systems/combat.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { heroBeat } from '../src/systems/heroBeat.js';
import { input } from '../src/systems/input.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/ships.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';

const HULL = 'ship_kestrel';

async function flight(t, { mass = 35, away, rot = 0, vel = { x: 0, z: 0 }, loadVel = { x: 0, z: 0 } }) {
  const sim = createSimulation({ seed: 4,
    systems: [input, actions, flightV3, physics, combat, tetherGameplay, masslineThrow, heroBeat] });
  const { state, registry, bus } = sim;
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.bounds = null;
  const starter = NEW_GAME_STARTERS.find((s) => s.shipId === HULL);
  const ship = sim.spawn(makeShipEntitySpec(HULL, { isPlayer: true, team: 0, player: state.player,
    pos: { x: 0, z: 0 }, rot, fittings: fittingsFromDefaultModules(HULL, starter?.fittedModules ?? []) }));
  Object.assign(ship.vel, vel);
  state.playerId = ship.id;
  const load = sim.spawn({ type: 'payload', pos: { x: away, z: 0 }, radius: 7, mass, hull: 1e5, hullMax: 1e5,
    physicsBody: { schemaVersion: 1, mass, radius: 7, inertiaY: 24.5 * mass, material: 'payload', dynamic: true, ccd: true, revision: 0 },
    data: { payloadType: 'freight' } });
  Object.assign(load.vel, loadVel);
  const world = registry.get('physics');
  t.after(() => { world._disableSg02DynamicAuthority(); sim.dispose(); });
  assert.equal(await world.prepareBackend(state, { reset: true }), true);
  const send = (event) => registry.get('input').ingestLaneDomEvent(event);
  const press = (code, down) => send(down ? flightKeyDownDescriptor(state, { code }, () => null) : flightKeyUpDescriptor({ code }));
  const F = () => {
    const was = state.player.tether?.active === true, point = { x: load.pos.x, z: load.pos.z, active: true, screenX: 750, screenY: 320 };
    send({ type: 'cursorProjection', ...point, tetherPointer: point });
    send(flightKeyDownDescriptor(state, { code: 'KeyF' }, () => point));
    sim.step(SIM_DT);
    send(flightKeyUpDescriptor({ code: 'KeyF' }));
    assert.equal(state.player.tether?.active === true, !was, 'F works, on the first step');
  };
  const heard = { cut: null, phase: null, released: 0, rating: null, selfSling: 0, thrown: 0, heroBeat: 0, cues: [] };
  // The press can move the phase, so read it where the cut is told and the line is still mirrored.
  bus.on('tether:cut', (p) => { heard.cut = p; heard.phase = state.player.tether.phase; });
  bus.on('tether:released', () => { heard.released++; });
  bus.on('tether:releaseRated', (p) => { heard.rating = p; });
  bus.on('massline:selfSling', () => { heard.selfSling++; });
  bus.on('massline:throw', () => { heard.thrown++; });
  bus.on('hero:beat', () => { heard.heroBeat++; });
  bus.on('audio:cue', (p) => { heard.cues.push(p.id); });
  const gap = () => Math.hypot(load.pos.x - ship.pos.x, load.pos.z - ship.pos.z);
  return { sim, state, ship, load, press, F, gap, heard, step: (n) => { for (let i = 0; i < n; i++) sim.step(SIM_DT); } };
}

/** W, Shift, past the wreck at about 220, F at the closest point, and F again `wait` steps later. */
async function quickCut(t, wait) {
  const f = await flight(t, { away: 620, rot: Math.asin(80 / 620) });
  f.press('KeyW', true); f.step(72);
  f.press('ShiftLeft', true); f.step(36);
  f.press('ShiftLeft', false);
  for (let i = 0, best = Infinity; i < 500 && f.gap() <= best; i++) { best = f.gap(); f.step(1); }
  f.F();
  f.step(wait);
  f.F();
  return f.heard;
}

test('F before the line has come tight unhooks without claiming a sling or a perfect release', async (t) => {
  for (const wait of [1, 2]) {
    const heard = await quickCut(t, wait);
    assert.equal(heard.phase, 'capture', `${wait} steps after the catch`);
    assert.ok(heard.cut.speed > 150, `fast enough to fool a speed check (${heard.cut.speed})`);
    assert.equal(heard.cut.launchDv, 0, 'nothing was paid');
    assert.equal(heard.released, 1, 'the line lets go all the same');
    assert.equal(heard.rating.deliberate, true, 'and it is still his own release');
    assert.equal(heard.cut.slackDrop, true);
    assert.ok(!heard.cut.razor);
    assert.equal(heard.rating.classification, 'messy');
    assert.equal(heard.selfSling, 0);
    assert.equal(heard.heroBeat, 0);
    assert.ok(!heard.cues.includes('massline.sling'));
  }
});

test('the first step the line pulls, the same F is a sling and says so', async (t) => {
  const heard = await quickCut(t, 3);
  assert.equal(heard.phase, 'loaded');
  assert.ok(heard.cut.launchDv > 15, `it pays (${heard.cut.launchDv})`);
  assert.equal(heard.cut.razor, true);
  assert.ok(!heard.cut.slackDrop);
  assert.equal(heard.rating.classification, 'razor');
  assert.equal(heard.selfSling, 1);
  assert.equal(heard.heroBeat, 1);
  assert.ok(heard.cues.includes('massline.sling'));
});

test('a load that flies on by itself is a throw even when the line never pulled', async (t) => {
  const f = await flight(t, { away: 120, loadVel: { x: 20, z: 110 } });
  f.step(1);
  f.F();
  for (let i = 0; i < 60 && f.state.player.tether.phase === 'slack'; i++) f.step(1);
  assert.equal(f.state.player.tether.phase, 'capture');
  f.F();
  const { heard } = f;
  assert.equal(heard.phase, 'capture');
  assert.equal(heard.cut.launchDv, 0);
  assert.ok(!heard.cut.slackDrop);
  assert.notEqual(heard.rating.classification, 'messy', 'the throw keeps its grade');
  assert.equal(heard.thrown, 1);
  assert.equal(heard.selfSling, 0, 'the ship itself was not slung');
});

test('leaving a pulling line at speed is a self-sling with or without a launch; any other line is not', () => {
  for (const [phase, wanted] of [['loaded', 1], ['overload', 1], ['capture', 0], ['slack', 0]]) {
    const handlers = new Map(), told = [];
    const bus = { on(name, fn) { handlers.set(name, fn); return () => handlers.delete(name); }, emit(name) { told.push(name); } };
    const ship = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 90 } };
    const rock = { id: 2, type: 'asteroid', alive: true, mass: 5000, pos: { x: 80, z: 0 }, vel: { x: 0, z: 0 } };
    const state = { mode: 'flight', tick: 10, simTime: 1, playerId: 1, entities: new Map([[1, ship], [2, rock]]),
      player: { tether: { active: true, targetId: 2, phase, load: 0.5, strain: 0.5 } } };
    const system = Object.create(masslineThrow);
    system.init({ state, bus });
    handlers.get('tether:cut')({ targetId: 2, launchDv: 0 });
    assert.equal(told.filter((name) => name === 'massline:selfSling').length, wanted, phase);
    assert.deepEqual(ship.vel, { x: 0, z: 90 }, 'and he keeps the speed he had');
    system.destroy();
  }
});
