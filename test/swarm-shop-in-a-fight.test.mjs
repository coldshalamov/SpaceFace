import assert from 'node:assert/strict';
import test from 'node:test';
import { createFloatingText } from '../src/ui/floatingText.js';
import { createUiInput } from '../src/ui/input.js';
import { swarmRepairAmount } from '../src/systems/swarmSupply.js';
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
  function select() {
    const press = { key: 'e', code: 'KeyE', target: document.body, preventDefault() {}, stopPropagation() {} };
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
