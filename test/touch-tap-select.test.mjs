import test from 'node:test';
import assert from 'node:assert/strict';
import { createTouch } from '../src/systems/touch.js';
import { input as inputDefinition } from '../src/systems/input.js';
import { tickSelection } from '../src/combat/targetSelect.js';

function harness() {
  const s = { mode: 'flight', tick: 1, simTime: 0, ui: { screenStack: [] }, player: { alive: true }, input: { aimWorld: { x: 0, z: 0 }, mouseNdc: { x: 0, y: 0 } }, settings: {}, world: {} };
  const player = { id: 1, type: 'ship', team: 0, alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 8, mass: 16, data: {} };
  const enemy = { id: 10, type: 'ship', team: 1, alive: true, pos: { x: 500, z: 100 }, vel: { x: 0, z: 0 }, radius: 8, mass: 20, data: { ai: { archetype: 'pirate' }, combat: {} } };
  const rock = { id: 20, type: 'asteroid', alive: true, pos: { x: 600, z: 100 }, vel: { x: 0, z: 0 }, radius: 8, mass: 12, data: {} };
  s.entities = new Map([player, enemy, rock].map(e => [e.id, e])); s.entityList = [player, enemy, rock]; s.playerId = 1;
  const listeners = new Map();
  const win = { innerWidth: 1000, innerHeight: 1000, addEventListener(type, fn) { listeners.set(type, fn); }, removeEventListener() {} };
  const doc = { documentElement: { dataset: {} }, querySelector() { return null; } };
  const input = Object.create(inputDefinition);
  Object.assign(input, { state: s, _keys: Object.create(null), _ndc: { x: 0, y: 0 }, _screen: { x: 0, y: 0, active: false }, _m0: false, _m1: false, helpers: {}, bus: { emit() {} } });
  const commands = [];
  const touch = createTouch({ state: s, mobileSeams: { win, doc, legacy: true }, helpers: { raycastToPlane: ndc => ({ x: (ndc.x + 1) * 500, z: (1 - ndc.y) * 500 }) }, sendTouchThrow: d => { commands.push(d); input.ingestLaneDomEvent(d); } });
  touch.active = true;
  const event = (type, x, y, time, target = { closest: () => null }) => listeners.get(type)({ type, pointerType: 'touch', pointerId: 1, clientX: x, clientY: y, timeStamp: time, target });
  function tap(x, y) { event('pointerdown', x, y, 100); event('pointerup', x, y, 200); input.update(1 / 60, s); tickSelection(s); }
  return { s, enemy, rock, tap, event, input, touch, commands, doc };
}

test('touch taps select hostile, object and clear on empty space', () => {
  const h = harness();
  h.tap(500, 100); assert.equal(h.s.player.targetId, 10); assert.equal(h.s.player.targetKind, 'hostile');
  h.tap(600, 100); assert.equal(h.s.player.targetId, 20); assert.equal(h.s.player.targetKind, 'object');
  h.tap(500, 500); assert.equal(h.s.player.targetId, null); assert.equal(h.s.input.targetAssistDisabled, true);
  h.touch.destroy();
});

test('touch picks hostile on ties deterministically; controls, drags and holds do not select', () => {
  const h = harness(); h.rock.pos.x = 500;
  h.tap(500, 100); h.tap(500, 100); assert.equal(h.s.player.targetId, 10);
  const control = { closest: () => ({}) };
  h.event('pointerdown', 500, 500, 100, control); h.event('pointerup', 500, 500, 200, control);
  h.event('pointerdown', 500, 500, 300); h.event('pointermove', 520, 500, 310); h.event('pointerup', 500, 500, 320);
  h.event('pointerdown', 500, 500, 400); h.event('pointerup', 500, 500, 621);
  h.input.update(1 / 60, h.s); tickSelection(h.s); assert.equal(h.s.player.targetId, 10);
  h.touch.destroy();
});


test('stick-zone taps preserve the lock in both layouts; open space still selects and clears', () => {
  for (const lefty of [false, true]) {
    const h = harness();
    h.doc.documentElement.dataset.sfMobileLefty = lefty ? '1' : '0';
    const targetX = lefty ? 100 : 500;
    h.enemy.pos.x = targetX;
    h.tap(targetX, 100);
    assert.equal(h.s.player.targetId, 10);
    assert.equal(h.commands.length, 1);
    h.tap(lefty ? 900 : 100, 100);
    assert.equal(h.s.player.targetId, 10);
    assert.equal(h.commands.length, 1);
    h.tap(lefty ? 200 : 700, 500);
    assert.equal(h.s.player.targetId, null);
    assert.equal(h.commands.length, 2);
    h.touch.destroy();
  }
});
