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

// The real key, the real field pass, the worker bridge and the live presenter.
function scene(t, onEvent) {
  const sim = createSimulation({ seed: 5172026, bus: createBus(), systems: [input, fields] });
  const { state } = sim;
  state.mode = 'flight';
  state.settings.gameplay.powerFire = 'press';
  state.settings.gameplay.controlScheme = 'pilot';
  const player = sim.spawn({ ...makeShipEntitySpec('ship_kestrel', { pos: { x: 0, z: 0 }, rot: 0 }), isPlayer: true });
  state.playerId = player.id;
  state.world = { ...state.world, currentSectorId: 'sector_a' };
  const bus = createBus(), fx = new PowerFx(new THREE.Scene(), {
    toLocal(x, z, out) { out.x = x; out.z = z; return out; },
  });
  t.after(() => { bus.clear(); fx.dispose(); });
  Object.assign(Object.create(vfx), { bus, state, _powerFx: fx, _subs: [] })._subscribe();
  for (const name of ['fields:deployed', 'fields:contacts']) sim.bus.on(name, p => {
    const receipt = projectBridgeEvent(name, p);
    assert.equal(receipt.dropped, false);
    const before = fx.sparks.emitted;
    bus.emit(name, receipt.flat);
    onEvent(name, p, before, fx);
  });
  return { sim, state, fx,
    rock: (x, z) => sim.spawn({ type: 'asteroid', pos: { x, z }, vel: { x: 0, z: 0 },
      radius: 8, rot: 0, physicsBody: { dynamic: true, mass: 50 }, data: {} }),
    press: code => applyFlightKeyEvent(sim.registry.get('input'), { code, pressed: true }) };
}

test('Shove input reaches the visible rock via the accepted field pass and bridge', t => {
  let hits = 0, rock;
  const s = scene(t, (name, p, before, fx) => {
    if (name !== 'fields:contacts') return;
    const hit = p.contacts.find(h => h.targetId === rock.id);
    assert.ok(hit.dx > 0 && hit.dz === 0);
    assert.equal(fx.sparks.emitted - before, 2);
    assert.ok(fx.sparks.attrs[1].getX(before) > 0);
    hits++;
  });
  rock = s.rock(55, 0);
  s.press('Digit2');
  for (let i = 0; i < 8; i++) s.sim.step();
  assert.ok(hits >= 2, 'first contact and sustained pressure');
});

test('Pull input opens a visible intake on empty space, then grips two rocks on accepted force only', t => {
  let center = null;
  const pulled = new Map();
  const s = scene(t, (name, p, before, fx) => {
    if (name === 'fields:deployed') { center = { x: p.center.x, z: p.center.z }; return; }
    assert.equal(fx.sparks.emitted - before, p.contacts.length * 2, 'one stroke pair per accepted contact');
    for (const hit of p.contacts) if (!pulled.has(hit.targetId)) pulled.set(hit.targetId, { dx: hit.dx, dz: hit.dz });
  });
  s.press('Digit1');
  for (let i = 0; i < 4; i++) s.sim.step();
  assert.ok(center, 'the key cast a Pull');
  const empty = s.fx.sparks.emitted;
  s.fx.update(1 / 60, s.state);
  assert.ok(s.fx.sheets.sustainedCursor > 1, 'the intake and its throat draw with no victim');
  assert.equal(s.fx.sparks.emitted, empty);
  assert.equal(pulled.size, 0);

  const rocks = [s.rock(center.x + 70, center.z), s.rock(center.x, center.z + 70)];
  const spots = rocks.map(r => ({ x: r.pos.x, z: r.pos.z }));
  for (let i = 0; i < 12; i++) s.sim.step();
  for (const [i, rock] of rocks.entries()) {
    const hit = pulled.get(rock.id);
    assert.ok(hit, 'each rock has its own receipt');
    assert.ok(hit.dx * (center.x - spots[i].x) + hit.dz * (center.z - spots[i].z) > 0, 'towards the throat');
  }
});
