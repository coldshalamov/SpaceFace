import { primeCoreRows } from './helpers/primeCoreRows.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { onboarding } from '../src/systems/onboarding.js';
import { telekinesis } from '../src/systems/telekinesis.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { tickSelection } from '../src/combat/targetSelect.js';
import { mountSwarmTeaching, resetSwarmTeachingSession } from '../src/ui/swarmTeaching.js';
import { setPromptDevice } from '../src/ui/bindings.js';
import { installDom } from './helpers/swarmTeachingDom.mjs';

// A synchronous bus with the same on/emit contract the real one has.
function createBus() {
  const handlers = new Map();
  return {
    on(name, fn) {
      if (!handlers.has(name)) handlers.set(name, []);
      handlers.get(name).push(fn);
      return () => {
        const list = handlers.get(name);
        const at = list.indexOf(fn);
        if (at >= 0) list.splice(at, 1);
      };
    },
    emit(name, payload) { for (const fn of handlers.get(name) || []) fn(payload); },
  };
}

function setup(device = 'kbm') {
  resetSwarmTeachingSession(); setPromptDevice(device);
  const env = installDom(); const bus = createBus();
  const player = { id: 1, type: 'ship', team: 1, alive: true, pos: { x: 0, z: 0 }, data: {} };
  const enemy = { id: 9, type: 'ship', team: 3, alive: true, pos: { x: 120, z: 0 }, data: { ai: { huntPlayer: true } } };
  const state = { mode: 'flight', run: { kind: 'adventure' }, playerId: 1, tick: 0, simTime: 0,
    player: { targetId: null, targetKind: null, hints: {} }, entities: new Map([[1, player], [9, enemy]]),
    input: { selectEdges: [], aimWorld: { x: 120, z: 0 } }, settings: { controls: { bindings: null }, gameplay: {} }, ui: { screenStack: [] } };
  const lane = mountSwarmTeaching({ bus, state, ttlMs: 60000 });
  const teacher = Object.create(onboarding); teacher.bus = bus; teacher.state = state;
  return { env, bus, state, lane, teacher, close() { lane.destroy(); resetSwarmTeachingSession(); setPromptDevice('kbm'); env.restore(); } };
}

test('Adventure proximity and a player lock teach once, then the hold retires on the first real throw', () => {
  const h = setup();
  try {
    h.teacher.update(0.2, h.state);
    assert.equal(h.lane.visibleId(), 'firstuse:firstHostileLock');
    h.teacher.update(0.2, h.state);
    assert.deepEqual(h.lane.liveIds(), ['firstuse:firstHostileLock']);
    h.state.input.selectEdges = [{ kind: 'tab', x: 120, z: 0 }]; tickSelection(h.state);
    h.teacher.update(0.2, h.state);
    assert.deepEqual(h.lane.liveIds(), [], 'an unavailable power is not taught');
    h.state.player.pilot = { nodes: ['conjurer_telekinesis'] };
    h.teacher.update(0.2, h.state);
    assert.equal(h.lane.visibleId(), 'firstuse:firstHostileBox');
    const system = Object.create(telekinesis);
    system.init({ state: h.state, bus: h.bus, helpers: {}, registry: null, timeEffects: createTimeEffects(h.state) });
    const all = [...h.state.entities.values()];
    h.state.entityList = all;
    h.state.entityIndex = { shipLike: all, ships: all, projectiles: [], wrecks: [] };
    for (const e of all) Object.assign(e, {
      occupantGeneration: e.id, collides: true, mass: 16, hull: 100, radius: 12, vel: { x: 0, z: 0 },
      physicsBody: { schemaVersion: 1, dynamic: true, mass: 16, radius: 12, inertiaY: 40, shape: 'ball', material: 'ship' },
    });
    const edge = (kind, pressed, x, z) => {
      h.state.tick++;
      h.state.simTime += 1 / 60;
      h.state.input.telekinesisEdges = [{ kind, pressed, x, z }];
      primeCoreRows(h.state);
      system.update(1 / 60, h.state);
    };
    edge('right', true, 80, -40);
    assert.equal(h.lane.visibleId(), 'firstuse:firstHostileBox', 'opening aim still needs throw guidance');
    edge('right', false, 160, 40);
    edge('left', true, 0, 0);
    edge('left', false, 100, 0);
    assert.deepEqual(h.state.player.telekinesis.lastCast.ids, [9]);
    assert.deepEqual(h.lane.liveIds(), []);
    resetSwarmTeachingSession(); h.teacher.update(0.2, h.state);
    assert.deepEqual(h.lane.liveIds(), [], 'saved hint flags prevent another offer');
  } finally { h.close(); }
});

test('pad lock lesson names the right-stick flick', () => {
  const h = setup('gamepad');
  try {
    h.teacher.update(0.2, h.state);
    const card = h.env.doc.getElementById('sf-teach-lane').children[0];
    assert.match(card.children.map((child) => child.textContent).join(' '), /LB.*flick.*right stick/i);
  } finally { h.close(); }
});
