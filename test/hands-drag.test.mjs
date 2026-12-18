import assert from 'node:assert/strict';
import test from 'node:test';
import { handsFlight } from './helpers/handsFlight.mjs';

import { createTouch } from '../src/systems/touch.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { primeCoreRows } from './helpers/primeCoreRows.js';
import { telekinesis } from '../src/systems/telekinesis.js';

test('steer, box, lift steering, then cancel or release the casting finger off screen', (t) => {
  const { state, host, bus, line, step } = handsFlight(t);
  line.active = false;
  const deck = createTouch({ state, bus, helpers: {}, mobileSeams: {
    doc: { body: {} }, win: { innerWidth: 960, innerHeight: 480 },
    mountView: () => ({ root: {}, render() {}, destroy() {} }),
  } });
  deck.setEnabled(true);
  t.after(() => deck.destroy());
  const model = deck.mobile.model;
  const cargo = state.entities.get(2);
  Object.assign(cargo, { type: 'ship', team: 1, occupantGeneration: 2, collides: true, hull: 100,
    physicsBody: { schemaVersion: 1, dynamic: true, mass: 12, radius: 8, inertiaY: 40,
      shape: 'ball', useMeasuredSkin: false, material: 'ship', ccd: true } });
  state.entityIndex = { shipLike: state.entityList, ships: state.entityList, projectiles: [], wrecks: [] };
  const tk = Object.create(telekinesis);
  tk.init({ state, bus, helpers: {}, registry: null, timeEffects: createTimeEffects(state) });
  t.after(() => tk.destroy());
  const casts = [];
  bus.on('telekinesis:cast', event => casts.push(event));
  function sample() {
    deck.tick(1 / 60, state, null);
    const { actions, cancelledRoles, fireReleased } = deck.mobile.frame;
    host.ingestLaneDomEvent({ type: 'touchFrame', frame: {
      active: true, axes: { ...deck.axes }, actions, cancelledRoles: [...cancelledRoles], fireReleased,
    } });
  }
  function tick() {
    sample(); step();
    primeCoreRows(state); // new tick (cargo was re-posed before it): publish the step grid before the telekinesis consumer runs
    assert.ok(!state.input.fire, 'an arrow drag does not fire guns');
    tk.update(1 / 60, state);
  }
  for (const cancel of [true, false]) {
    model.begin(1, 'stick', 100, 300, 0);
    model.move(1, 156, 300, 60);
    sample(); step();
    Object.assign(cargo.pos, state.input.aimWorld); // re-posed before the next tick: tick() rebuilds the step grid for it
    deck.mobile.activate({ id: 'telekinesis' });
    tick();
    assert.equal(state.player.telekinesis.boxes.length, 1);
    model.begin(2, 'fire', 720, 300, 120);
    model.move(2, 800, 300, 150);
    tick();
    model.end(1, 156, 300, 400);
    tick();
    assert.equal(state.player.telekinesis.phase, 'aim');
    assert.equal(casts.length, 0);
    model.end(2, 720, -40, 480, cancel);
    sample(); // a second complete snapshot reaches the worker before its slow tick
    tick();
    assert.equal(state.player.telekinesis.phase, 'idle');
    assert.equal(state.timeScale, 1);
    assert.equal(casts.length, cancel ? 0 : 1);
  }
  assert.equal(casts[0].thrown, 1);
  assert.ok(casts[0].dir.z > 0.99, 'the final pointerup set the launch direction');
});
