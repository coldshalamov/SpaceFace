import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createSimulation } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { input, applyFlightKeyEvent } from '../src/systems/input.js';
import { SHEET_KIND } from '../src/render/vfx/kit/forceSheets.js';
import { massSeed } from '../src/systems/massSeed.js';
import { fields } from '../src/systems/fields.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import { PowerFx } from '../src/render/vfx/kit/powerFx.js';
import { vfx } from '../src/render/vfx.js';

// The real key, the real field pass, the worker bridge and the live presenter.
function scene(t, onEvent, systems = [input, fields]) {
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
  Object.assign(Object.create(vfx), { bus, state, _powerFx: fx, _subs: [] })._subscribe();
  for (const name of ['fields:deployed', 'fields:contacts']) sim.bus.on(name, p => {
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

test('Pin holds an entrant under opposing loads, cancellation drains only the picture and recycled ids reject old hits', t => {
  let rock, immune, pair;
  const s = scene(t, (name, packet, before, fx) => {
    if (name !== 'fields:contacts') return;
    assert.ok(!packet.contacts.some(h => h.targetId === immune.id));
    assert.equal(fx.sparks.emitted - before, packet.contacts.length * 2);
    const hits = packet.contacts.filter(h => h.targetId === rock.id);
    if (hits.length !== 2) return;
    assert.notEqual(hits[0].fieldId, hits[1].fieldId);
    assert.ok(hits[0].dx * hits[1].dx + hits[0].dz * hits[1].dz < 0);
    const [origin, velocity] = fx.sparks.attrs;
    for (const h of hits) {
      const i = before + 2 * packet.contacts.indexOf(h);
      assert.equal(h.generation, rock.occupantGeneration);
      const x = origin.getX(i) - rock.pos.x, z = origin.getZ(i) - rock.pos.z;
      assert.ok(Math.abs(Math.hypot(x, z) - rock.radius) < 1e-4);
      assert.ok((x*h.dx + z*h.dz) * (h.kind === 'well' ? 1 : -1) > 0);
      assert.ok(velocity.getX(i)*h.dx + velocity.getZ(i)*h.dz > 0);
      assert.ok(Math.abs(velocity.getX(i)*h.dz - velocity.getZ(i)*h.dx) < 1e-4);
      assert.equal(origin.getW(i), Math.fround(fx.time));
    }
    pair = packet;
  }, [massSeed, fields]);
  const { sim, state, fx, bus } = s;
  const step = () => { sim.step(); fx.update(1/60, state); };
  state.input ??= {};
  state.input.aimWorld = { x: 44, z: 0 };
  state.input.actions = { deployWell: true };
  for (let i = 0; i < 10; i++) step();
  assert.equal(fx.sparks.emitted, 0);
  assert.ok(fx.sheets.sustainedCursor > 1);
  rock = s.rock(85, 0);
  immune = s.rock(85, 45, 0);
  state.input.aimWorld = { x: 85, z: 0 };
  state.input.actions.deployMassSeed = true;
  for (let i = 0; i < 32; i++) step();
  assert.ok(state.massSeedStakes.list.some(r => r.started && r.targetId === rock.id));
  state.input.actions.deployRepulsor = true;
  for (let i = 0; i < 14 && !pair; i++) step();
  assert.ok(pair, 'both accepted sources reached the same pinned occupant in one step');
  const echo = fx.echoes.get(pair.contacts.find(h => h.kind === 'repulsor').fieldId);
  const loaded = echo.loads.findIndex(load => load?.id === rock.id);
  assert.ok(loaded >= 0);
  const depth = fx.sheets.arrays[2][4*loaded];
  fx.update(0, state);
  assert.equal(fx.sheets.arrays[2][4*loaded], depth, 'paused sample holds the loaded front');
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
  fx.update(0, state);
  assert.ok(fx.sheets.arrays[2][4*loaded] < depth, 'the next occupant carries no retained pressure');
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

test('empty powered silhouettes stay distinct without distortion or flash lights', t => {
  const s = scene(t, () => {});
  s.state.settings.video = { motionReduce: true, flashReduce: true };
  s.press('Digit1');
  for (let i = 0; i < 10; i++) { s.sim.step(); s.fx.update(1/60, s.state); }
  const sheets = s.fx.sheets;
  const [, B, , D, , F] = sheets.arrays;
  assert.equal(sheets.sustainedCursor, 5);
  assert.equal(D[19], SHEET_KIND.LENS_THROAT);
  assert.equal(new Set([B[1], B[5], B[9], B[13]]).size, 4);
  for (let i = 0; i < 16; i += 4) {
    assert.equal(D[i+3], SHEET_KIND.ACCRETION);
    assert.ok(B[i+1] > B[i+2] && F[i] > 0);
  }
  s.press('Digit2');
  for (let i = 0; i < 24; i++) { s.sim.step(); s.fx.update(1/60, s.state); }
  assert.equal(sheets.sustainedCursor, 8);
  for (let i = 0; i < 12; i += 4) {
    assert.equal(D[i+3], SHEET_KIND.BOW_WALL);
    assert.equal(B[i+1], B[i+2]);
    assert.ok(F[i] > 0);
  }
  assert.equal(s.fx.sparks.emitted, 0);
});
