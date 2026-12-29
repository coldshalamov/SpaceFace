// Three hulls, three verbs, flown through the real keys, helm, Rope and Rapier solve. Each is raced
// against the Hitch (or against itself with the rule taken off) for a few seconds.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { actions } from '../src/systems/actions.js';
import { combat } from '../src/systems/combat.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { input } from '../src/systems/input.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { save } from '../src/save/saveSystem.js';
import { normalizePlayerEntitySave } from '../src/save/sanitize.js';
import { collectEntityVitals, entityVitalsOf } from '../src/runtime/laneSimulationService.js';
import { applyEntityVitals, applySpawnInfos, createReadModel } from '../src/sim/runtime/simReadModel.js';
import { vfx } from '../src/render/vfx.js';

const speedOf = (e) => Math.hypot(e.vel.x, e.vel.z);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

async function flight(t, hull, { heading = 0, vel = { x: 0, z: 0 }, pos = { x: 0, z: 0 }, body = null, rule = true } = {}) {
  const sim = createSimulation({ seed: 47, systems: [input, actions, flightV3, physics, combat, tetherGameplay] });
  const { state, registry } = sim;
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.settings.gameplay.controlScheme = 'helm-assist';
  const player = sim.spawn(makeShipEntitySpec(hull, { team: 0, isPlayer: true, player: state.player, pos, rot: heading }));
  if (!rule) player.data.derived = { ...player.data.derived, signature: null };
  const other = body && sim.spawn({
    type: 'payload', pos: body.pos, radius: 6, mass: body.mass, collides: true, data: {},
    physicsBody: { schemaVersion: 1, radius: 6, mass: body.mass, inertiaY: body.mass * 18,
      dynamic: body.dynamic !== false, ccd: false, material: 'payload', revision: 0 },
  });
  Object.assign(player.vel, vel);
  if (other && body.vel) Object.assign(other.vel, body.vel);
  state.playerId = player.id;
  const physicsSystem = registry.get('physics');
  t.after(() => { physicsSystem._disableSg02DynamicAuthority(); sim.dispose(); });
  assert.equal(await physicsSystem.prepareBackend(state, {}), true);
  const key = (code, pressed) => registry.get('input').ingestLaneDomEvent({ type: pressed ? 'keydown' : 'keyup', code, pressed });
  const run = (seconds, each) => { for (let i = 0; i < Math.round(seconds / SIM_DT); i++) { sim.step(SIM_DT); each?.(i); } };
  const pressF = () => { key('KeyF', true); sim.step(SIM_DT); key('KeyF', false); sim.step(SIM_DT); };
  return { sim, state, player, other, key, run, pressF };
}

const pathOf = (e) => Math.atan2(e.vel.z, e.vel.x);
const rangeOf = (f) => Math.hypot(f.player.pos.x - f.other.pos.x, f.player.pos.z - f.other.pos.z);

test('the Shiv locks its burn: the nose swings to face behind while the ship keeps its line, far past the boost cap', async (t) => {
  const flown = {};
  for (const hull of ['ship_kestrel', 'ship_wasp']) {
    const f = await flight(t, hull);
    f.key('KeyW', true); f.run(1.5);
    const cruise = speedOf(f.player);
    f.key('ShiftLeft', true); f.run(0.05); f.key('KeyD', true);
    let top = 0, bend = 0, turned = 0, last = f.player.rot;
    f.run(1.4, () => {
      top = Math.max(top, speedOf(f.player));
      bend = Math.max(bend, Math.abs(wrap(pathOf(f.player))));
      turned += wrap(f.player.rot - last); last = f.player.rot;
    });
    const cap = f.player.data.derived.maxSpeed ?? 0;
    flown[hull] = { cruise, top, bend: bend * 57.3, turned: Math.abs(turned) * 57.3, cap, boosting: f.player.flags.boosting };
    t.diagnostic(`${hull} ${JSON.stringify(flown[hull])}`);
  }
  const plain = await flight(t, 'ship_wasp');
  plain.player.boost.topSpeedPct = 0;
  plain.key('KeyW', true); plain.run(1.5); plain.key('ShiftLeft', true); plain.run(1.45);
  const shiv = flown.ship_wasp, hitch = flown.ship_kestrel;
  t.diagnostic(`the same burn without its raised cap: ${speedOf(plain.player).toFixed(0)}`);
  assert.ok(shiv.top > speedOf(plain.player) * 1.15, 'the raised cap reaches the drive');
  assert.ok(shiv.top > hitch.top * 1.6, 'nobody else gets this fast');
  assert.ok(shiv.turned > 150, 'the nose comes round to face behind inside one burn');
  assert.ok(shiv.bend < 6, 'the path does not bend with it');
  assert.ok(hitch.bend > 40, 'every other hull turns its path with its nose');
});

test('the burn ends clean: on release, on brake, on a wall and on death', async (t) => {
  const lit = async (options) => {
    const f = await flight(t, 'ship_wasp', { heading: 0, vel: { x: 120, z: 0 }, ...options });
    f.key('KeyW', true); f.key('ShiftLeft', true); f.run(0.2);
    assert.ok(Number.isFinite(f.player.boost._burnDir), 'lit');
    return f;
  };
  const released = await lit();
  released.key('ShiftLeft', false); released.run(0.05);
  assert.equal(Number.isFinite(released.player.boost._burnDir), false, 'letting go of boost ends the burn');
  assert.equal(released.player.boost._burnT, 0, 'for good: a second press cannot re-aim it');
  const wait = released.player.boost._burnCdT;
  assert.ok(wait > 0.4 && wait < 1.2, `a tap waits its own share, not the full six seconds: ${wait}`);

  const braked = await lit();
  braked.key('KeyX', true); braked.run(0.1);
  assert.equal(Number.isFinite(braked.player.boost._burnDir), false, 'so does the brake');

  const wall = await lit({ body: { pos: { x: 160, z: 0 }, mass: 9000, dynamic: false } });
  let hit = false;
  wall.sim.bus.on('physics:impact', () => { hit = true; });
  wall.run(1, () => {});
  assert.ok(hit);
  assert.equal(Number.isFinite(wall.player.boost._burnDir), false, 'a wall puts the burn out');
  assert.ok(wall.player.boost._burnCdT > 4, 'and it has to cool before it lights again');

  const dead = await lit();
  dead.sim.bus.emit('player:death', { entityId: dead.player.id });
  assert.equal(Number.isFinite(dead.player.boost._burnDir), false, 'death puts it out');
  assert.equal(dead.player.boost._burnT, 0);
});

test('the burn stops where the pilot stops it: hands off sheds the speed in half a second, a held throttle keeps it', async (t) => {
  const after = async (hold) => {
    const f = await flight(t, 'ship_wasp');
    f.key('KeyW', true); f.run(1.5);
    const cruise = speedOf(f.player);
    f.key('ShiftLeft', true); f.run(1.2);
    const top = speedOf(f.player);
    f.key('ShiftLeft', false); if (!hold) f.key('KeyW', false);
    const from = f.player.pos.x;
    f.run(0.6);
    return { cruise, top, left: speedOf(f.player), slid: f.player.pos.x - from, debt: f.player.boost._burnBleed };
  };
  const off = await after(false), held = await after(true);
  t.diagnostic(JSON.stringify({ off, held }));
  assert.ok(off.top > off.cruise * 2.5, 'the burn was a real one');
  assert.ok(off.left < off.cruise * 1.1, `back to its own top speed: ${off.left.toFixed(0)}`);
  assert.ok(off.slid < 500, 'inside a quarter of the Foundry hall');
  assert.equal(off.debt, undefined, 'and the account is settled');
  assert.ok(held.left > held.top * 0.8, 'throttle along the burn keeps the speed');

  const roped = await flight(t, 'ship_wasp', { body: { pos: { x: 1250, z: 60 }, mass: 9000, dynamic: false } });
  roped.key('KeyW', true); roped.key('ShiftLeft', true); roped.run(1.2);
  roped.state.player.tether = { active: true, targetId: roped.other.id };
  roped.key('ShiftLeft', false); roped.key('KeyW', false); roped.run(0.03);
  assert.equal(roped.player.boost._burnBleed, undefined, 'a Rope takes the speed into the swing');
});

test('the Shiv burns the way the stick points, not only the way the nose points', async (t) => {
  const f = await flight(t, 'ship_wasp', { vel: { x: 0, z: 0 } });
  f.key('Period', true); f.key('ShiftLeft', true); f.run(0.6);
  assert.ok(f.player.vel.z > 400 && Math.abs(f.player.vel.x) < 20, 'it goes sideways, the way the stick asked');
  assert.ok(Math.abs(wrap(f.player.rot)) < 0.1, 'and the nose stays put');
});

test('the Hitch reels half again faster and is thrown twice as hard into the swing', async (t) => {
  const read = async (rule) => {
    const haul = await flight(t, 'ship_kestrel', { rule, body: { pos: { x: 170, z: 0 }, mass: 4 } });
    haul.pressF(); haul.run(0.3);
    const from = rangeOf(haul);
    haul.key('BracketLeft', true);
    haul.run(0.9);
    const reeled = from - rangeOf(haul);
    const kick = await flight(t, 'ship_kestrel', { rule, pos: { x: 120, z: 0 }, heading: Math.PI / 2, vel: { x: 0, z: 110 },
      body: { pos: { x: 0, z: 0 }, mass: 5000 } });
    const before = speedOf(kick.player);
    kick.pressF(); kick.run(0.05);
    return { reeled, kick: speedOf(kick.player) - before, on: kick.state.player.tether?.active };
  };
  const stock = await read(false), hitch = await read(true);
  t.diagnostic(JSON.stringify({ stock, hitch }));
  assert.ok(hitch.reeled > stock.reeled * 1.35, 'reel');
  assert.ok(hitch.kick > stock.kick * 1.8, 'kick');
});

test('the Hornet is thrown by its own let-go, is paid boost for it, and never speeds the haul', async (t) => {
  const swing = async (rule, speed) => {
    const f = await flight(t, 'ship_hornet', { rule, pos: { x: 120, z: 0 }, heading: Math.PI / 2, vel: { x: 0, z: speed },
      body: { pos: { x: 0, z: 0 }, mass: 5000 } });
    f.pressF();
    if (speed) { f.key('KeyW', true); f.run(1.2); f.key('KeyW', false); }
    f.player.boost.energy = 60;
    const before = speedOf(f.player), haulBefore = speedOf(f.other);
    let cut = null;
    f.sim.bus.on('tether:cut', (p) => { cut = { ...p }; });
    f.key('KeyF', true); f.sim.step(SIM_DT); f.key('KeyF', false);
    const paid = f.player.boost.energy - 60;
    f.sim.step(SIM_DT);
    return { before, gained: speedOf(f.player) - before, paid, launchDv: cut?.launchDv, haul: speedOf(f.other) - haulBefore };
  };
  const stock = await swing(false, 130), hornet = await swing(true, 130), slack = await swing(true, 0);
  t.diagnostic(JSON.stringify({ stock, hornet, slack }));
  assert.ok(hornet.gained > stock.gained * 1.6, 'launch');
  assert.ok(hornet.paid > 30 && stock.paid < 3, 'refund');
  assert.ok(!(slack.launchDv > 0) && slack.paid < 3, 'a slack release gives nothing');
  assert.ok(Math.abs(hornet.haul) < 3, 'the haul keeps its own speed');
});

test('a burn saved mid-flight keeps its clock and its line, and flies on when that save is loaded', async (t) => {
  const f = await flight(t, 'ship_wasp', { heading: 0.6, vel: { x: 120, z: 80 } });
  f.key('KeyW', true); f.key('ShiftLeft', true); f.run(0.3);
  save.state = f.state;
  save.registry = { get: () => null };
  const saved = save.serializeData().entities.player;
  assert.equal(saved.boost._burnDir, f.player.boost._burnDir);
  assert.equal(saved.boost._burnT, f.player.boost._burnT);
  f.key('ShiftLeft', false); f.key('KeyW', false); f.run(0.05);
  assert.ok(save.serializeData().entities.player.boost._burnBleed > 0, 'a save while it bleeds still stops the ship');

  const owner = { ownedShips: [{ defId: 'ship_wasp', fittings: [] }], activeShipIndex: 0 };
  const back = await flight(t, 'ship_wasp');
  const loaded = normalizePlayerEntitySave(structuredClone(saved), owner);
  Object.assign(back.player, { vel: loaded.vel, rot: loaded.rot, boost: loaded.boost, flags: loaded.flags });
  back.player.data.derived = loaded.data.derived;
  back.sim.bus.emit('save:loaded', {});
  back.key('ShiftLeft', true); back.key('KeyD', true); back.run(0.5);
  assert.equal(back.player.boost._burnDir, saved.boost._burnDir, 'the loaded burn stays on its line');
  assert.ok(Math.abs(wrap(back.player.rot - saved.rot)) > 0.5, 'while the nose turns');
  back.key('ShiftLeft', false); back.run(0.05);
  assert.equal(Number.isFinite(back.player.boost._burnDir), false, 'and letting go still ends it');

  // A pilot who saved in this hull before it had a burner gets one on Continue.
  const old = structuredClone(saved);
  Object.assign(old.boost, { burnDurS: 0, burnCdS: 0, topSpeedPct: 0, _burnT: 0 });
  delete old.boost._burnDir; delete old.data.derived.signature;
  const now = normalizePlayerEntitySave(old, owner);
  assert.equal(now.boost.burnDurS, 1.5);
  assert.equal(now.boost.topSpeedPct, 0.4);
  assert.equal(now.data.derived.signature.lockThrust, true);
});

test('the drawn ship gets the burn from the sim worker, and its flame leaves along the locked line', () => {
  const ship = { id: 1, alive: true, type: 'ship', pos: { x: 40, z: 0 }, rot: 2.5, vel: { x: 300, z: 0 }, data: {}, occupantGeneration: 1,
    boost: { energy: 90, max: 220, burnDurS: 1.5, burnCdS: 6, _burnT: 0, _burnCdT: 0 } };
  const sim = { entityList: [ship], entities: new Map([[1, ship]]), playerId: 1, simTime: 10 };
  const model = createReadModel(), shadow = new Map();
  applySpawnInfos(model, [{ entityId: 1, type: 'ship', ...ship.pos, rot: ship.rot, radius: 6, occupantGeneration: 1, vitals: entityVitalsOf(ship) }]);
  const row = model.entities.get(1);
  const send = (burn) => { Object.assign(ship.boost, burn); applyEntityVitals(model, collectEntityVitals(sim, shadow)); };
  send({ _burnT: 1.1, _burnDir: 0 });
  assert.equal(row.boost._burnT, 1.1);
  const stage = { state: { entities: model.entities, playerId: 1 }, _renderInterpolationAlpha: () => 1, _presentedAnchorXZScratch: () => ({}) };
  // The nozzle sits on the swung stern, blowing out of it: hull nose at 2.5 rad, stern at 2.5 + PI.
  const stern = () => ({ x: 40 - Math.cos(2.5) * 8, z: -Math.sin(2.5) * 8, forwardX: -Math.cos(2.5), forwardZ: -Math.sin(2.5) });
  const lit = vfx._swingToBurn.call(stage, row, stern());
  assert.ok(Math.abs(lit.x - 32) < 1e-6 && Math.abs(lit.z) < 1e-6, 'the flame sits behind the thrust');
  assert.ok(lit.forwardX < -0.999, 'and blows straight back along it');
  send({ _burnT: 0, _burnCdT: 6, _burnDir: null });
  assert.equal(row.boost._burnCdT, 6);
  assert.deepEqual(vfx._swingToBurn.call(stage, row, stern()), stern(), 'out: the flame goes back to the stern');
});
