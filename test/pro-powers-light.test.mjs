import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { vfx, EVENT_LIGHT_POOL_SIZE, EVENT_LIGHT_TRANSIENT_RESERVE } from '../src/render/vfx.js';
import { HeadlightPool } from '../src/render/headlights.js';
import { NocturneRuntime } from '../src/render/nocturne/runtime.js';
import { FieldForcePresentation } from '../src/render/forceLanguage/fieldForcePresentation.js';

function fixture(count = 1, nocturne = true) {
  const scene = new THREE.Scene();
  const bodies = Array.from({ length: count }, (_, i) => ({ id: i + 2, type: 'ship', alive: true,
    pos: { x: Math.cos(i * 2.399963) * 120, z: Math.sin(i * 2.399963) * 120 }, vel: { x: 0, z: 0 }, radius: 6 }));
  const state = { mode: 'flight', tick: 0, simTime: 0, playerId: 1, entities: new Map(bodies.map(b => [b.id, b])),
    entityList: bodies, fields: { active: [] }, settings: { video: {}, accessibility: {} }, render: { scene } };
  const renderer = { shadowMap: { enabled: false }, toneMappingExposure: 1 };
  const headlights = nocturne ? new HeadlightPool(scene) : null;
  const runtime = nocturne ? new NocturneRuntime({ scene, renderer, state, headlights }) : null;
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 1, 2000);
  camera.position.set(0, 300, 173.205); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(true);
  const system = Object.create(vfx);
  Object.assign(system, { _scene: scene, state, _admissionSerial: 0, _powerFx: null,
    _spawnLocalXZ: { x: 0, z: 0 }, _spawnAdmissionPriority: 1 });
  system._initEventLights();
  return { scene, bodies, state, system, runtime, camera, dispose() {
    system.destroy(); runtime?.dispose(); headlights?.dispose();
  } };
}
function points(scene, active = false) {
  let count = 0; scene.traverse(node => { if (node.isPointLight && (!active || node.intensity > 0)) count++; });
  return count;
}

test('production Pull and Shove each occupy one real pooled point at one and fifty bodies', () => {
  for (const count of [1, 50]) for (const kind of ['well', 'repulsor']) {
    const h = fixture(count), physicalBefore = points(h.scene);
    assert.equal(physicalBefore, 3, 'the existing Nocturne GPU census stays fixed');
    const fx = h.system._ensurePowerFx(); fx.update(0, h.state);
    const field = { id: `${kind}:one`, kind, center: { x: 0, z: 0 }, radius: kind === 'well' ? 190 : 170 };
    fx.onFieldDeployed({ ...field, fieldId: field.id }, h.state); h.state.fields.active.push(field);
    h.state.tick = kind === 'well' ? 9 : 1; h.state.simTime = h.state.tick / 60;
    fx.update(1 / 60, h.state); h.runtime.flush(h.camera);
    const leased = h.system._lights.filter(slot => slot.active && slot.sustainedKey?.startsWith('power:'));
    assert.equal(leased.length, 1); assert.equal(points(h.scene, true), 1);
    assert.equal(points(h.scene), physicalBefore, 'a cast never mounts another GPU light or material variant');
    assert.equal(leased[0].obj.color.getHex(), kind === 'well' ? 0xd9c8ff : 0xffd9a0);
    const first = leased[0]; h.system._setPowerLight(first.sustainedKey.slice(6), fx._powerLights.values().next().value);
    assert.equal(h.system._lights.filter(slot => slot.active).length, 1);
    assert.equal(h.system._findSustainedEventLight(first.sustainedKey), first, 'updates reuse the same lease');
    h.dispose();
  }
});

test('five named powers can lease the existing logical pool without changing GPU or fallback budgets', () => {
  const h = fixture();
  const source = { x: 0, y: 10, z: 0, color: '#d9c8ff', intensity: 1, radius: 190 };
  for (const key of ['pull:a', 'shove:b', 'pin:c', 'bomb:d', 'plow:e']) assert.equal(h.system._setPowerLight(key, source), true);
  assert.equal(h.system._lights.filter(slot => slot.active).length, 5);
  assert.equal(h.system._lights.length, 32, 'the existing logical source capacity is reused');
  assert.equal(points(h.scene), 3, 'Nocturne continues to multiplex its three physical GPU points');
  h.dispose();
  const fallback = fixture(1, false);
  for (let i = 0; i < EVENT_LIGHT_POOL_SIZE - EVENT_LIGHT_TRANSIENT_RESERVE; i++) {
    assert.ok(fallback.system._claimEventLightSlot(1, `resident:${i}`));
  }
  assert.equal(fallback.system._claimEventLightSlot(1, 'overflow'), null);
  assert.equal(points(fallback.scene), EVENT_LIGHT_POOL_SIZE);
  fallback.dispose();
});

test('Pin generic cues and owned field glows cannot add a duplicate light', () => {
  const h = fixture();
  let duplicate = 0;
  h.system._eventLight = () => { duplicate++; return true; };
  h.system._spawnPresentationSprite = () => { duplicate++; };
  for (const id of ['massSeed.frameLock', 'massSeed.collapse']) h.system._onPresentationCue({ id,
    particles: 18, lights: 1, position: { x: 0, z: 0 }, lane: 'utility' });
  assert.equal(duplicate, 0);
  const field = new FieldForcePresentation(h.scene);
  h.state.fields.active = [{ id: 'owned', kind: 'well', center: { x: 0, z: 0 }, radius: 190, ownerId: 1 }];
  field.update(0, h.state); h.state.simTime = 0.3; field.update(0.3, h.state);
  const reads = [{ active: false, score: 0, color: new THREE.Color() }];
  field.glowRead(reads, 1, 0, 0, new Set(['owned']));
  assert.equal(reads[0].active, false, 'the generic field adapter yields to the existing power source');
  field.dispose(); h.dispose();
});
