import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createBus } from '../src/core/eventBus.js';
import { vfx } from '../src/render/vfx.js';
import { PlasmaStreamSystem } from '../src/render/thruster/systems/plasmaStream.js';
import { resolveThrusterRecipes } from '../src/render/thruster/recipes/registry.js';
import { RcsImpulseSystem } from '../src/render/thruster/systems/rcsImpulse.js';
import { resolveEngineProfileId } from '../src/render/vfxProfiles.js';

const dt = 1 / 60;
const boost = { drive: 1, throttle: 1, boost: 1, speed: 96, speedDrive: 0.8 };

test('a viewless Hitch keeps a pitched fitted bell from the body query through the actual plasma spine and lip', t => {
  const player = { id: 4, type: 'ship', data: { defId: 'ship_kestrel' }, alive: true,
    pos: { x: 12, z: 10 }, rot: 0, radius: 9, hull: 80, hullMax: 80 };
  const scene = new THREE.Scene(), fx = Object.create(vfx);
  const state = { playerId: player.id, entities: new Map([[player.id, player]]), entityList: [player],
    combat: { entities: {} }, settings: {}, render: { scene }, content: {}, simTime: 0 };
  fx.init({ state, bus: createBus(), helpers: {} });
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.28, -0.14, 0.63));
  const socket = { x: 7, y: 2, z: 8, qx: q.x, qy: q.y, qz: q.z, qw: q.w, forward: [-1, 0, 0] };
  fx.setBodyQuery({ socketsOf(id, role) { return id === player.id && role === 'plume' ? [socket] : null; } });
  assert.equal(fx._writeProductionPlumeSockets(player), 1);
  const stream = new PlasmaStreamSystem(THREE);
  stream.attach(scene);
  t.after(() => { stream.dispose(); fx.destroy(); });
  const step = (drive, id = fx._engineProfileIdFor(player)) => {
    state.simTime += dt;
    stream.update(dt, fx._productionPlumeSocketView, drive, {}, player, state.simTime, id);
  };
  step(boost);
  const jet = stream._ribbons.material.uniforms;
  const ignition = jet.uCoreColor.value.clone();
  for (let i = 0; i < 60; i++) step(boost);
  const spine = stream._centerData;
  const base = new THREE.Vector3().fromArray(spine);
  assert.ok(base.distanceTo(new THREE.Vector3(socket.x, socket.y, socket.z)) < 1e-5);
  const axis = new THREE.Vector3(-1, 0, 0).applyQuaternion(q);
  const tip = new THREE.Vector3().fromArray(spine, spine.length - 4);
  const ray = tip.sub(base);
  assert.ok(Math.abs(ray.length() - jet.uJetLength.value) < 1e-4);
  assert.ok(ray.normalize().dot(axis) > 0.99999 && jet.uAft.value.dot(axis) > 0.99999);
  const core = jet.uCoreColor.value;
  assert.ok(core.r < ignition.r && core.b > core.g && core.g > core.r);
  assert.ok(jet.uEdgeColor.value.r > jet.uEdgeColor.value.b);
  assert.ok(stream._throat.material.uniforms.uCoreColor.value.equals(core));
  assert.ok(stream._forge.material.uniforms.uCoreColor.value.equals(core));
  const fitted = resolveEngineProfileId({ defId: 'ship_kestrel',
    slots: { engine: ['engines/engine_industrial.glb'] } }, 'ship_kestrel');
  assert.equal(fitted, 'engine_industrial');
  step(boost, fitted);
  assert.ok(core.r > core.b && jet.uMidColor.value.r > jet.uMidColor.value.b);
});

test('Mule corrections have a broader, softer burn than either player interceptor and go dark at trim', () => {
  const burn = defId => {
    const pack = resolveThrusterRecipes(resolveEngineProfileId(null, defId));
    const system = new RcsImpulseSystem(THREE, pack.rcs);
    try {
      system.fire([7, 2, 0], [1, 0, 0], 1);
      let peak = 0, duration = 0;
      for (let i = 0; i < 36; i++) {
        system.update(dt, {});
        if (system.pool.activeSlotCount) {
          duration++;
          for (let j = 0; j < system.pool.activeSlotCount; j++)
            peak = Math.max(peak, system.pool.slots[j].intensity);
        }
      }
      assert.equal(system.pool.activeSlotCount, 0);
      assert.ok(duration && peak);
      return { duration, peak, cadence: system.pulseInterval };
    } finally { system.dispose(); }
  };
  const mule = burn('ship_mule'), hitch = burn('ship_kestrel');
  for (const light of [burn('ship_hornet'), burn('ship_wasp')]) {
    assert.ok(light.duration < hitch.duration && hitch.duration < mule.duration);
    assert.ok(light.cadence < mule.cadence && light.peak > mule.peak);
  }
});
