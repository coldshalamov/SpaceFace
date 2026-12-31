import assert from 'node:assert/strict';
import test from 'node:test';
import { createFloatingText } from '../src/ui/floatingText.js';
import { createUiInput } from '../src/ui/input.js';
import { swarmRepairAmount } from '../src/systems/swarmSupply.js';
import { runLifetime } from '../src/systems/runSession.js';
import { nearestSwarmFloorPad } from '../src/data/swarmFloor.js';
import { floorRoom } from './helpers/swarm-floor.mjs';
import { installDom } from './helpers/mini-dom.mjs';

function rackFight(t, credits) {
  const room = floorRoom(t);
  const { state, bus, pilot, pad, fund, step } = room;
  const rack = pad('foundry-repair-rack');
  pilot.hull = 100;
  Object.assign(pilot.pos, rack.pos);
  pilot.pos.x -= 60;
  const hostile = room.spawn({ type: 'ship', team: 2,
    pos: { x: pilot.pos.x + 90, z: pilot.pos.z }, data: { hostile: true } });
  fund(credits);

  const dom = installDom();
  const previousWindow = globalThis.window;
  globalThis.window = new EventTarget();
  const keyboard = [];
  // The router notes who owns a key in the capture phase and answers it in the bubble phase.
  document.addEventListener = (type, fn) => { if (type === 'keydown') keyboard.push(fn); };
  document.removeEventListener = () => {};
  document.activeElement = document.body;
  const helpers = { worldToScreen: pos => ({
    x: 640 + pos.x - pilot.pos.x, y: 360 + pos.z - pilot.pos.z, onScreen: true,
  }) };
  const labels = createFloatingText({ state, bus, helpers });
  const input = createUiInput({ state, bus, helpers }, { isOpen: () => false, top: () => null });
  t.after(() => {
    input.dispose();
    labels.destroy();
    globalThis.window = previousWindow;
    dom.restore();
  });
  bus.emit('combat:damage', { targetId: pilot.id, attackerId: hostile.id, applied: 1 });
  step(1);
  function card() {
    labels.update(1 / 60);
    return document.getElementById('sf-floorpads').querySelector('[data-floor-quote]');
  }
  function select(repeat = false) {
    const press = { key: 'e', code: 'KeyE', repeat, target: document.body, preventDefault() {}, stopPropagation() {} };
    for (const listener of keyboard) listener(press);
  }
  function cross() {
    Object.assign(pilot.pos, rack.pos);
    room.contact(rack);
  }
  return { ...room, rack, card, select, cross };
}

test('a hit one second ago and a hostile at 90 do not close the repair rack', t => {
  const { state, pilot, rack, card, select, cross } = rackFight(t, 200);
  const label = card();
  assert.equal(label.getAttribute('data-floor-quote'), String(rack.id));
  assert.match(label.textContent, /^REPAIR RACK · 200\n.+ — ready it$/);
  label.style.opacity = '0';
  select();
  assert.equal(rack.data.swarmFloorPad.armedUntil, state.simTime + 4);
  assert.equal(state.run.credits, 200);
  assert.equal(card().textContent, 'REPAIR RACK · 200\nFly over it.');
  cross();
  assert.equal(state.run.credits, 0);
  assert.equal(pilot.hull, 100 + swarmRepairAmount(200));
});

test('the same crossing with too little Scrap refuses without healing', t => {
  const { state, pilot, select, cross, refused } = rackFight(t, 199);
  select();
  cross();
  assert.equal(refused.at(-1).reason, 'insufficient_funds');
  assert.equal(state.run.credits, 199);
  assert.equal(pilot.hull, 100);
});

test('E survives a threat change and a kill during the approach, and buys only once while held', t => {
  const { state, bus, pilot, spawn, rack, card, select, cross, step, sales } = rackFight(t, 600);
  const approach = state.run;
  const debits = [];
  bus.on('run:spent', debit => debits.push(debit.credits));
  select();
  const until = rack.data.swarmFloorPad.armedUntil;
  bus.emit('run:threatRequested', { spawnedThreat: 2 });
  assert.equal(state.run.spawnedThreat, 2);
  assert.ok(state.run !== approach && runLifetime(state.run) === runLifetime(approach));
  step(1.25);
  const enemy = spawn({ type: 'ship', team: 2, pos: { x: pilot.pos.x + 100, z: pilot.pos.z },
    data: { runCohort: 'survival', runWave: approach.wave, threatClass: 'fodder',
      lootTableId: 'wasp_swarmer', ai: { forcePlayerTarget: true } } });
  enemy.alive = false;
  bus.emit('entity:killed', { id: enemy.id, killerId: pilot.id, cause: 'gunfire' });
  const earned = state.run.credits;
  assert.ok(earned > 600);
  step(2);
  select(true);
  assert.equal(rack.data.swarmFloorPad.armedUntil, until, 'holding E cannot extend the window');
  assert.match(card().textContent, /Fly over it/);
  cross();
  select(true);
  cross();
  assert.deepEqual(debits, [200]);
  assert.equal(sales.length, 1);
  assert.equal(state.run.credits, earned - 200);
  assert.equal(pilot.hull, 100 + swarmRepairAmount(200));
  assert.equal(rack.data.swarmFloorPad.armedUntil, undefined);
});

test('the same seed, round, pilot and fixture cannot carry a ready purchase into a new run', t => {
  const { state, bus, pilot, rack, select, cross, step, sales, fund } = rackFight(t, 600);
  select();
  const previous = state.run;
  // Change only the session. Keep even the old physical fixture to challenge the identity check.
  bus.emit('save:restoring', {});
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: previous.seed, arenaId: previous.arenaId });
  assert.equal(state.run.phase, 'loadout');
  Object.assign(state.run, { wave: previous.wave, phase: previous.phase });
  fund(600);
  assert.ok(runLifetime(state.run) && runLifetime(state.run) !== runLifetime(previous));
  assert.equal(state.run.seed, previous.seed);
  assert.ok(nearestSwarmFloorPad(state) === rack);
  cross();
  step(2);
  assert.equal(rack.data.swarmFloorPad.armedUntil, undefined);
  assert.equal(state.run.credits, 600);
  assert.equal(sales.length, 0);
  assert.equal(pilot.hull, 100);
  select();
  cross();
  assert.equal(state.run.credits, 400);
});

test('earning more Scrap cannot extend a quote or authorize a different price', t => {
  const { state, bus, select, cross, step, sales, fund } = rackFight(t, 600);
  select();
  step(4.9);
  fund(10);
  select(true);
  step(5);
  cross();
  assert.equal(sales.length, 0, 'the original four seconds have elapsed');
  select();
  fund(10);
  bus.emit('swarm:floorSaleRequested', { factor: 0.5 });
  cross();
  assert.equal(state.run.credits, 620);
  select();
  cross();
  assert.equal(state.run.credits, 520);
});

test('a heal to capacity or a freed socket on the way in still needs fresh intent', t => {
  const { state, pilot, refused, sales, select, cross, arm, contact, pad, fund, owned } = rackFight(t, 600);
  select();
  fund(10);
  pilot.hull = pilot.hullMax;
  cross();
  assert.equal(refused.at(-1)?.reason, 'hull_full');
  pilot.hull -= 50;
  cross();
  assert.equal(sales.length, 0);
  const gun = pad('foundry-gun-ne');
  arm(gun);
  assert.match(gun.data.swarmFloorPad.fitPreview, /Replaces/);
  owned.fittings[0] = null;
  delete owned.fittedInstances[0];
  fund(10);
  contact(gun);
  assert.equal(state.run.credits, 620);
  assert.equal(sales.length, 0);
  assert.equal(owned.fittings[0], null);
});

test('a gun purchase still checks the available cargo space at contact', t => {
  const { state, refused, sales, arm, contact, pad, fund, owned } = floorRoom(t);
  const gun = pad('foundry-gun-ne');
  fund(600);
  arm(gun);
  assert.match(gun.data.swarmFloorPad.fitPreview, /Replaces/);
  state.player.cargo.slots = [{ commodityId: 'cmdty_silicate', qty: 480 }];
  fund(10);
  contact(gun);
  assert.equal(refused.at(-1)?.reason, 'cannot_mount');
  assert.equal(owned.fittings[0], 'wpn_pulse_laser_s');
  state.player.cargo.slots = [];
  contact(gun);
  assert.equal(state.run.credits, 610);
  assert.equal(sales.length, 0, 'freeing up space does not retry a refused sale');
});

test('the same rack sells after the hand, once per crossing', t => {
  const { state, bus, pilot, rack, select, cross } = rackFight(t, 200);
  bus.emit('run:awardRequested', { xp: 500, reason: 'kill' });
  bus.emit('run:waveCleared', { wave: state.run.wave });
  bus.emit('run:transitionRequested', { expectedPhase: 'active', nextPhase: 'cleanup' });
  bus.emit('run:transitionRequested', { expectedPhase: 'cleanup', nextPhase: 'draft' });
  assert.ok(state.run.pilot.offer);
  assert.equal(nearestSwarmFloorPad(state), null);
  for (let i = 0; i < 2 && state.run.pilot.offer; i++) bus.emit('run:pilotCardRequested', { index: 0 });
  assert.ok(nearestSwarmFloorPad(state) === rack);
  const before = state.run.credits;
  select();
  cross();
  cross();
  assert.equal(state.run.credits, before - 200);
  assert.equal(pilot.hull, 100 + swarmRepairAmount(200));
});
