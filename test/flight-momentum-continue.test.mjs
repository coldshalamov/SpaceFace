import test from 'node:test';
import assert from 'node:assert/strict';
import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { createBus } from '../src/core/eventBus.js';
import { defaultPlayer } from '../src/core/gameState.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { save } from '../src/save/saveSystem.js';
import { straightOn } from '../src/core/flight/kick.js';
import { flightV3, MASSLINE_FLIGHT_TUNING } from '../src/systems/flightV3.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';

const windowS = MASSLINE_FLIGHT_TUNING.MASSLINE_SLING_TAG_S;
function rig() {
  const ship = {
    ...makeShipEntitySpec(NEW_GAME.shipId, { team: 0, isPlayer: true, fittings: NEW_GAME.fittedModules }),
    id: 1, occupantGeneration: 8, alive: true, pos: { x: 0, z: 0 }, vel: { x: -5, z: -7 }, rot: 0, angVel: 0, flags: {},
  };
  const state = {
    mode: 'flight', player: defaultPlayer(), playerId: 1, entities: new Map([[1, ship]]), entityList: [ship],
    simTime: 7, tick: 420, settings: { controls: { flightMode: 'assisted' }, gameplay: {} },
    input: {}, nav: {}, ui: { screenStack: [] }, world: {},
  };
  const bus = createBus(), flight = Object.create(flightV3), saver = Object.create(save);
  flight.init({ state, bus }); saver.state = state;
  return {
    state, bus, flight, ship,
    capture() { return JSON.parse(JSON.stringify(saver._serializePlayer())); },
    restore(record) { saver._restorePlayer(record); bus.emit('save:loaded', {}); },
    force() {
      flight._stepCraft(ship, { turnIntent: 1 }, 1 / 60, state, true);
      const command = consumePhysicsCommand(ship);
      assert.equal(command.impulses?.length || 0, 0, 'Continue cannot replay the launch impulse');
      return { x: command.control.force.x, z: command.control.force.z };
    },
  };
}

test('Continue preserves the same counter-thrust only until the original launch deadline', () => {
  const ordinary = rig().force();
  assert.ok(Math.hypot(ordinary.x, ordinary.z) > 0);
  for (const [event, payload] of [
    ['massline:selfSling', {}], ['well:fling', { targetId: 1 }],
    ['charge:detonated', { ownerId: 1, hits: [1] }],
    ['physics:impact', { playerInvolved: true, aId: 2, bId: 1, preSolveClosingSpeed: 1000 }],
  ]) {
    const straight = rig(), loaded = rig();
    straight.bus.emit(event, payload);
    straight.state.simTime += windowS / 2;
    loaded.state.simTime = straight.state.simTime;
    loaded.restore(straight.capture());
    const expected = straight.force();
    assert.ok(Math.hypot(expected.x, expected.z) < Math.hypot(ordinary.x, ordinary.z), event);
    assert.deepEqual(loaded.force(), expected, event);
    const late = rig(); late.state.simTime += windowS; late.restore(loaded.capture());
    assert.deepEqual(late.force(), ordinary, event);
  }
});

test('a restored hull with the same id never re-arms a previous concussion', () => {
  const f = rig(), loaded = rig();
  recordImpulseProvenance(f.ship, { tag: 'concussion_slug', appliedTick: f.state.tick - 1, magnitude: 15 });
  f.flight._notePlayerLaunchProvenance(f.ship, f.state);
  f.state.simTime += windowS / 2; f.state.tick += 30;
  f.flight._notePlayerLaunchProvenance(f.ship, f.state);
  loaded.state.simTime = f.state.simTime; loaded.state.tick = f.state.tick;
  loaded.restore(f.capture());
  loaded.flight._notePlayerLaunchProvenance(loaded.ship, loaded.state);
  const deadline = 7 + windowS;
  assert.equal(loaded.capture().earnedMomentumUntil, deadline);
  loaded.state.simTime = deadline;
  assert.deepEqual(loaded.force(), rig().force());
});

test('a dash is not repeated by a load, and its speed is lent, not earned', () => {
  const f = rig();
  Object.assign(f.ship.boost, { dashImpulse: 12, energy: 80 });
  assert.ok(f.flight._kick(f.ship, f.ship.boost, f.state, straightOn(f.state.simTime)));
  const left = f.ship.boost.energy;
  assert.ok(left < 80, 'it was paid for');
  const saved = f.capture(); f.restore(saved);
  assert.equal(f.ship.boost.energy, left, 'and not twice');
  assert.equal(saved.earnedMomentumUntil, undefined);
  assert.deepEqual(f.force(), rig().force());
});

test('old saves, invalid deadlines, other ships and a new pilot have ordinary assist', () => {
  const ordinary = rig().force();
  for (const until of [undefined, 0, 7, 7 + windowS + .1, '7.5', NaN, Infinity]) {
    const f = rig();
    f.bus.emit('massline:selfSling', {});
    f.restore(until === undefined ? {} : { earnedMomentumUntil: until });
    assert.deepEqual(f.force(), ordinary);
  }
  for (const event of ['game:started', 'player:death', 'player:respawn', 'ship:controlChanging']) {
    const f = rig();
    f.bus.emit('massline:selfSling', {}); f.bus.emit(event, {});
    f.bus.emit('well:fling', { targetId: 2 });
    f.bus.emit('charge:detonated', { ownerId: 2, hits: [1] });
    f.bus.emit('physics:impact', { playerInvolved: true, aId: 2, bId: 3, preSolveClosingSpeed: 1000 });
    f.bus.emit('physics:impact', { playerInvolved: true, aId: 2, bId: 1, bGeneration: 7, preSolveClosingSpeed: 1000 });
    assert.deepEqual(f.force(), ordinary, event);
  }
});

test('a lost ship takes its autopilot course with it', () => {
  const { state, bus } = rig();
  state.nav.autopilot = { active: true, target: { x: 900, z: 0 }, arrivalRadius: 36, label: 'Far rock', status: 'acquiring' };
  bus.emit('player:death', { recoverable: true });
  bus.emit('player:respawn', {});
  assert.equal(state.nav.autopilot.active, false, 'the recovered ship waits for its pilot');
});
