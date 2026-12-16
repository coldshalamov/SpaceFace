import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createSimulation } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { input, applyFlightKeyEvent } from '../src/systems/input.js';
import { fields } from '../src/systems/fields.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import { PowerFx } from '../src/render/vfx/kit/powerFx.js';
import { vfx } from '../src/render/vfx.js';

test('Shove input reaches the visible rock via the accepted field pass and bridge', t => {
  const sim = createSimulation({ seed: 5172026, bus: createBus(), systems: [input, fields] });
  const { state } = sim;
  state.mode = 'flight';
  state.settings.gameplay.powerFire = 'press';
  state.settings.gameplay.controlScheme = 'pilot';
  const player = sim.spawn({ ...makeShipEntitySpec('ship_kestrel', { pos: { x: 0, z: 0 }, rot: 0 }), isPlayer: true });
  state.playerId = player.id;
  state.world = { ...state.world, currentSectorId: 'sector_a' };
  const rock = sim.spawn({ type: 'asteroid', pos: { x: 55, z: 0 }, vel: { x: 0, z: 0 },
    radius: 8, rot: 0, physicsBody: { dynamic: true, mass: 50 }, data: {} });
  const bus = createBus(), fx = new PowerFx(new THREE.Scene(), {
    toLocal(x, z, out) { out.x = x; out.z = z; return out; },
  });
  t.after(() => { bus.clear(); fx.dispose(); });
  Object.assign(Object.create(vfx), { bus, state, _powerFx: fx, _subs: [] })._subscribe();
  let hits = 0;
  for (const name of ['fields:deployed', 'fields:contacts']) sim.bus.on(name, p => {
    const receipt = projectBridgeEvent(name, p);
    assert.equal(receipt.dropped, false);
    const before = fx.sparks.emitted;
    bus.emit(name, receipt.flat);
    if (name === 'fields:contacts') {
      const hit = p.contacts.find(h => h.targetId === rock.id);
      assert.ok(hit.dx > 0 && hit.dz === 0);
      assert.equal(fx.sparks.emitted - before, 2);
      assert.ok(fx.sparks.attrs[1].getX(before) > 0);
      hits++;
    }
  });
  applyFlightKeyEvent(sim.registry.get('input'), { code: 'Digit2', pressed: true });
  for (let i = 0; i < 8; i++) sim.step();
  assert.ok(hits >= 2, 'first contact and sustained pressure');
});
