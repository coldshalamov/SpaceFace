import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createSimulation } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { input, applyFlightKeyEvent } from '../src/systems/input.js';
import { massSeed } from '../src/systems/massSeed.js';
import { fields } from '../src/systems/fields.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import { PowerFx } from '../src/render/vfx/kit/powerFx.js';
import { vfx } from '../src/render/vfx.js';
import { createTargetReticle } from '../src/render/targetReticle.js';
import { SHOVE } from '../src/render/friendShove.js';
import { PULL } from '../src/render/friendPull.js';

// The real key, the real field pass, the worker bridge and the live presenter.
function scene(t, onEvent, systems = [input, fields], reticle = null) {
  const sim = createSimulation({ seed: 5172026, bus: createBus(), systems });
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
  t.after(() => { bus.clear(); fx.dispose(); sim.dispose(); });
  Object.assign(Object.create(vfx), { bus, state, _powerFx: fx, _targetReticle: reticle, _subs: [] })._subscribe();
  for (const name of ['fields:deployed', 'presentation:powerOutcome', 'fields:contacts']) sim.bus.on(name, p => {
    const receipt = projectBridgeEvent(name, p);
    assert.equal(receipt.dropped, false);
    const before = fx.sparks.emitted;
    bus.emit(name, receipt.flat);
    onEvent(name, receipt.flat, before, fx);
    if (name === 'fields:contacts') {
      const count = fx.sparks.emitted;
      bus.emit(name, receipt.flat);
      assert.equal(fx.sparks.emitted, count, 'replaying a sample step cannot strike twice');
    }
  });
  return { sim, state, fx, bus,
    rock: (x, z, fieldResponseMult = 1) => sim.spawn({ type: 'asteroid', pos: { x, z }, vel: { x: 0, z: 0 },
      radius: 8, rot: 0, physicsBody: { dynamic: true, mass: 50, fieldResponseMult }, data: {} }),
    press: code => applyFlightKeyEvent(sim.registry.get('input'), { code, pressed: true }) };
}

test('Shove input sends a stroke of the swarm to the rock really hit', t => {
  const reticle = createTargetReticle({ scene: new THREE.Scene(), eventTarget: new EventTarget(), resolve: () => null, raycast: () => null });
  t.after(() => reticle.dispose());
  let rock, struck = 0;
  const s = scene(t, (name, p) => { if (name === 'fields:contacts' && p.contacts.some(h => h.targetId === rock.id)) struck ||= s.state.simTime; },
    [input, fields], reticle);
  const local = (x, z, out) => { out.x = x; out.z = z; return out; };
  // Only the picture needs a page: with one there, the keys would look for a focused field.
  const draw = () => {
    globalThis.document = { body: { classList: { contains: () => true } } };
    try { reticle.update(s.state, local, { wallDt: 1/60, wallT: s.state.simTime }); } finally { delete globalThis.document; }
  };
  rock = s.rock(85, 0);
  draw();
  s.press('Digit2');
  const live = () => reticle.swarm.volleys.find(v => v.on);
  for (let i = 0; i < 4 && !live(); i++) s.sim.step();
  const volley = live();
  assert.ok(volley, 'on the very step the key was taken');
  draw();
  assert.deepEqual([volley.hit[0], volley.id[0], volley.hit[1]], [1, rock.id, 0], 'one stroke for the rock, the rest for the edge');
  assert.ok(reticle.swarm.body.geometry.instanceCount > 400, 'and it is drawn in that frame');
  let landed = 0;
  for (let i = 0; i < 40; i++) { s.sim.step(); draw(); if (volley.land[0] >= 0) landed ||= s.state.simTime; }
  // In Adventure the whole field pushes at once; in the Swarm a front crosses it in 0.35 s, as the strokes do.
  assert.ok(struck && landed >= struck && landed - struck < 0.2, `landed ${landed}, struck ${struck}`);
  assert.equal(volley.gx[0], rock.pos.x, 'on the rock itself');
  for (let i = 0; i < SHOVE.total * 60; i++) { s.sim.step(); draw(); }
  assert.equal(volley.on, false, 'and is home');
  assert.equal(s.fx.sparks.emitted, 0);
});

test('Pull input sends the arm out to empty space, then hands to two rocks on accepted force only', t => {
  const reticle = createTargetReticle({ scene: new THREE.Scene(), eventTarget: new EventTarget(), resolve: () => null, raycast: () => null });
  t.after(() => reticle.dispose());
  let center = null;
  const pulled = new Map();
  const s = scene(t, (name, p) => {
    if (name === 'fields:deployed') { center = { x: p.center.x, z: p.center.z }; return; }
    if (name === 'fields:contacts') for (const hit of p.contacts) pulled.set(hit.targetId, { dx: hit.dx, dz: hit.dz });
  }, [input, fields], reticle);
  const draw = () => {
    globalThis.document = { body: { classList: { contains: () => true } } };
    try { reticle.update(s.state, (x, z, out) => { out.x = x; out.z = z; return out; }, { wallDt: 1/60, wallT: s.state.simTime }); } finally { delete globalThis.document; }
  };
  draw();
  s.press('Digit1');
  const live = () => reticle.swarm.hauls.find(v => v.on);
  for (let i = 0; i < 4 && !live(); i++) s.sim.step();
  const haul = live();
  assert.ok(center && haul, 'on the very step the key was taken');
  draw();
  assert.ok(reticle.swarm.body.geometry.instanceCount > 120, 'and it is drawn in that frame');
  assert.equal(haul.used.some(Boolean), false, 'nobody there, nobody held');

  const rocks = [s.rock(center.x + 70, center.z), s.rock(center.x, center.z + 70)];
  const immune = s.rock(center.x - 60, center.z, 0);
  for (let i = 0; i < 20; i++) { s.sim.step(); draw(); }
  for (const rock of rocks) {
    assert.ok(pulled.has(rock.id), 'each rock has its own receipt');
    const i = haul.id.indexOf(rock.id);
    assert.ok(i >= 0 && haul.used[i] && haul.land[i] >= 0, 'and a hand on it');
    assert.equal(haul.gx[i], rock.pos.x, 'that rides it');
  }
  assert.equal(haul.holds(immune.id), false, 'the force is not on this one');
  applyFlightKeyEvent(s.sim.registry.get('input'), { code: 'Digit1', pressed: false });
  const mine = haul.fieldId;
  const lives = () => s.state.fields.active.some(f => f.id === mine);
  for (let i = 0; i < 600 && lives(); i++) { s.sim.step(); draw(); if (lives()) assert.ok(haul.on && haul.letGo < 0, 'for as long as it pulls'); }
  assert.equal(lives(), false);
  for (let i = 0; i < 60 * PULL.total + 6; i++) { s.sim.step(); draw(); }
  assert.ok(!haul.on || haul.fieldId !== mine, 'let go, and home');
  assert.equal(s.fx.sparks.emitted, 0);
});

test('Pin holds an entrant under opposing loads, cancellation drains only the picture and recycled ids reject old hits', t => {
  let rock, immune, pair;
  const s = scene(t, (name, packet, before, fx) => {
    if (name !== 'fields:contacts') return;
    assert.ok(!packet.contacts.some(h => h.targetId === immune.id));
    assert.equal(fx.sparks.emitted, before, 'both are drawn by the swarm');
    const hits = packet.contacts.filter(h => h.targetId === rock.id);
    if (hits.length !== 2) return;
    assert.notEqual(hits[0].fieldId, hits[1].fieldId);
    assert.ok(hits[0].dx * hits[1].dx + hits[0].dz * hits[1].dz < 0);
    for (const h of hits) assert.equal(h.generation, rock.occupantGeneration);
    pair = packet;
  }, [massSeed, fields]);
  const { sim, state, fx, bus } = s;
  const step = () => { sim.step(); fx.update(1/60, state); };
  state.input ??= {};
  state.input.aimWorld = { x: 44, z: 0 };
  state.input.actions = { deployWell: true };
  for (let i = 0; i < 10; i++) step();
  assert.equal(fx.sparks.emitted, 0);
  assert.equal(fx.wells.size, 1);
  rock = s.rock(85, 0);
  immune = s.rock(85, 45, 0);
  state.input.aimWorld = { x: 85, z: 0 };
  state.input.actions.deployMassSeed = true;
  for (let i = 0; i < 32; i++) step();
  assert.ok(state.massSeedStakes.list.some(r => r.started && r.targetId === rock.id));
  state.input.actions.deployRepulsor = true;
  for (let i = 0; i < 14 && !pair; i++) step();
  assert.ok(pair, 'both accepted sources reached the same pinned occupant in one step');
  const oldLife = rock.occupantGeneration, id = rock.id;
  sim.helpers.removeEntity(id, { immediate: true });
  const next = s.rock(85, 0);
  assert.equal(next.id, id);
  assert.notEqual(next.occupantGeneration, oldLife);
  // Pin also emits cable grains during update. Count births only across
  // contact delivery until the sector boundary retires the stake.
  const afterReuse = fx.sparks.emitted;
  bus.emit('fields:contacts', pair);
  assert.equal(fx.sparks.emitted, afterReuse);
  sim.bus.emit('sector:exit', {});
  fx.update(0, state);
  assert.equal(fx.echoes.size, 0);
  assert.equal(fx.wells.size, 1);
  assert.ok([...fx.wells.values()].every(w => w.releaseAt === fx.time));
  const count = fx.sparks.emitted;
  bus.emit('fields:contacts', pair);
  assert.equal(fx.sparks.emitted, count);
  for (let i = 0; i < 14; i++) step();
  assert.equal(fx.wells.size, 0);
  assert.equal(fx.sheets.sustainedCursor, 0);
  assert.equal(fx.sparks.emitted, count);
});
