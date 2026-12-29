// A detonator row going off (battle's light:blast) has a picture, a floor mark and a sound, on the page only.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createBus } from '../src/core/eventBus.js';
import { observeBridgeTraffic, projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import { PowerFx } from '../src/render/vfx/kit/powerFx.js';
import { SPARK_SHAPE } from '../src/render/vfx/kit/sparkLook.js';
import { vfx } from '../src/render/vfx.js';
import { createFloorMarksSystem, FLOOR_MARK_CAPACITY, LIGHT_BLAST_MARK_SHARE } from '../src/render/floorMarks.js';
import { audio as audioSystem } from '../src/audio/audioSystem.js';

const blast = (x = 10, z = 0, radius = 40) => ({ pos: { x, z }, radius });

test('the event crosses the worker bridge as it was sent', () => {
  const bus = createBus(), sent = [];
  const off = observeBridgeTraffic(bus, { source: 'worker', state: { tick: 3 }, incarnation: 1, suppressedTypes: new Map() },
    (record) => sent.push(record));
  bus.emit('light:blast', blast(12, -7, 55));
  off();
  assert.deepEqual(sent.map((r) => r.type), ['light:blast']);
  const out = projectBridgeEvent('light:blast', blast(12, -7, 55));
  assert.ok(!out.dropped);
  assert.deepEqual(out.flat, blast(12, -7, 55));
});

test('vfx draws it: pooled sparks sized by the radius, and no pilot-charge event', () => {
  const bus = createBus(), heard = [];
  bus.on('charge:detonated', () => heard.push('charge'));
  const fx = new PowerFx(new THREE.Scene(), {});
  const system = Object.create(vfx);
  system._scene = fx.scene;
  system._powerFx = fx;
  system._onLightBlast(blast(10, 0, 20));
  const each = fx.sparks.emitted;
  assert.ok(each >= 6, 'a flash, a fire body and streaks');
  const size = (i) => fx.sparks.attrs[2].getY(i);
  const small = size(0);
  system._onLightBlast(blast(10, 0, 60));
  assert.ok(size(each) > small * 2, 'a wider blast draws bigger');
  for (let i = 0; i < 100; i++) system._onLightBlast(blast(i, 0, 40));
  assert.equal(fx.sparks.emitted, each * 102, 'none of a hundred goes without');
  assert.deepEqual(heard, []);
  fx.dispose();
});

test('the running vfx hears it on its own bus', async () => {
  const { bindNocturneScene } = await import('../src/render/nocturne/bridge.js');
  const { DynamicLightPool } = await import('../src/render/dynamicLightPool.js');
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 } };
  const state = { playerId: 1, player: {}, entities: new Map([[1, player]]), entityList: [player],
    settings: { video: {}, accessibility: {} }, render: { scene: new THREE.Scene() }, content: {} };
  bindNocturneScene(state.render.scene, new DynamicLightPool(state.render.scene));
  const system = Object.create(vfx), bus = createBus();
  system.init({ state, bus, helpers: {} });
  const before = system._ensurePowerFx().sparks.emitted;
  bus.emit('light:blast', blast());
  assert.ok(system._powerFx.sparks.emitted > before);
});

test('the floor scorches it, and a crowd of them never takes the pilot\'s own marks', () => {
  const bus = createBus(), state = { entities: new Map() };
  const marks = createFloorMarksSystem(new THREE.Scene());
  marks.bindBus(bus, state);
  marks.update(0, { active: true, state });
  bus.emit('light:blast', blast(0, 0, 40));
  assert.equal(marks.ring.activeCount, 1);
  for (let i = 0; i < 500; i++) bus.emit('light:blast', blast(i * 3, 90, 40));
  const share = Math.ceil(FLOOR_MARK_CAPACITY * LIGHT_BLAST_MARK_SHARE);
  assert.equal(marks.ring.activeCount, share);
  assert.equal(marks.ring.fadingCount(), 0, 'nothing was pushed into retirement');
  marks.dispose();
});

test('many in one frame make a few voices, louder for a crowd, at the nearest', () => {
  const bus = createBus(), plays = [];
  const state = { playerId: 1, entities: new Map([[1, { pos: { x: 0, z: 0 } }]]), settings: { audio: {} } };
  const audio = Object.create(audioSystem);
  audio.init({ state, bus, helpers: {}, registry: { get: () => null } });
  audio.play = (id, opts) => plays.push({ id, gain: opts.gain, x: opts.position.x });
  const frame = () => { plays.length = 0; audio.update(1 / 60, 0); return [...plays]; };
  bus.emit('light:blast', blast(300, 0));
  const one = frame();
  assert.deepEqual(one.map((p) => p.id), ['sfx_explosion_small']);
  for (let i = 200; i > 0; i--) bus.emit('light:blast', blast(100 + i, 0));
  const many = frame();
  assert.equal(many.length, 3, 'two hundred blasts, three voices');
  assert.equal(many[0].x, 101, 'placed at the nearest');
  assert.ok(many[0].gain > one[0].gain);
  assert.deepEqual(frame(), [], 'heard once');
});

test('on a budgeted preset a crowd of blasts leaves the pilot\'s flash and puff alone', () => {
  const fx = new PowerFx(new THREE.Scene(), {});
  fx.sparks.update(0, { budgetActive: true });
  for (let i = 0; i < 60; i++) fx.lightBlast(i, 0, 40);
  const before = fx.sparks.emitted;
  const spark = (shape) => fx._spark(0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 1, 1, 1, shape, 0);
  spark(SPARK_SHAPE.GLOW); spark(SPARK_SHAPE.PUFF);
  assert.equal(fx.sparks.emitted, before + 2);
  fx.dispose();
});
