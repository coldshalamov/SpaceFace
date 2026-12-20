import { IMPULSE_CHARGES } from '../src/data/impulseCharges.js';
import { bombScenario } from './helpers/bombScenario.mjs';
import { resolveAdditionalActionVfxReceipt } from '../src/render/vfx/actionEventRecipes.js';
import { PowerFx } from '../src/render/vfx/kit/powerFx.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { impulseCharges } from '../src/systems/impulseCharges.js';
import { fixture as lineFixture } from './massline-cadence/support.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { EmergentPayloadPresentation } from '../src/render/forceLanguage/emergentPayloadPresentation.js';
import { createEmergentPrimitivePools } from '../src/render/forceLanguage/emergentPrimitivePools.js';

function fixture() {
  const scene = new THREE.Scene();
  let origin = 0;
  const view = new EmergentPayloadPresentation(scene, { toLocal: (x, z, out) => Object.assign(out, { x: x - origin, z }) });
  const a = { id: 1, alive: true, pos: { x: 20, z: 10 }, rot: 0, radius: 8 };
  const b = { id: 2, alive: true, pos: { x: 100, z: 10 }, rot: 0, radius: 10 };
  const world = { projectiles: [], stickies: [], coatings: [], polarities: [], hijacks: [], gongs: [], springs: [], links: [], owners: {} };
  const state = { simTime: 1, settings: {}, entities: new Map([[1, a], [2, b]]), emergent: world };
  const step = (dt = 1 / 60) => { state.simTime += dt; view.update(dt, state); };
  return { scene, view, state, world, a, b, step, rebase: value => { origin = value; } };
}
function position(mesh, index = 0) {
  const matrix = new THREE.Matrix4(); mesh.getMatrixAt(index, matrix);
  return new THREE.Vector3().setFromMatrixPosition(matrix);
}

test('all traveling primitive payloads have distinct visible geometry at their real positions', () => {
  const { view, state, world, step, rebase } = fixture();
  try {
    const kinds = ['sticky', 'primer', 'grav', 'mass', 'polarity', 'hijack', 'gong', 'quantum', 'shrapnel'];
    world.projectiles = kinds.map((kind, i) => ({ alive: true, kind, x: 50 + i, z: 12, vx: 200, vz: 0, age: 0.2 }));
    const before = structuredClone(world);
    step();
    const geometrySignatures = new Set();
    for (let i = 0; i < kinds.length; i++) {
      const mesh = view.meshes.get(kinds[i]);
      assert.equal(mesh.count, 1); assert.equal(mesh.visible, true);
      assert.equal(position(mesh).x, 50 + i);
      geometrySignatures.add(JSON.stringify(Array.from(mesh.geometry.attributes.position.array)));
    }
    assert.equal(geometrySignatures.size, kinds.length, 'travel identity is in the silhouette, not just tint');
    assert.deepEqual(world, before, 'presentation does not write the projectile ledger');
    rebase(40); view.update(2, state);
    assert.equal(position(view.meshes.get('mass')).x, 13, 'floating-origin updates preserve the world anchor while paused');
    for (const shot of world.projectiles) shot.alive = false;
    step();
    assert.equal(view.slots.size, 0, 'consumed shots stop drawing immediately rather than flying through their target');
  } finally { view.dispose(); }
});

test('attached hardware follows actual hosts, first-target tags and links, then retires', () => {
  const { scene, view, state, world, a, b, step } = fixture();
  try {
    world.stickies.push({ hostId: 1, ox: 3, oz: 2, armed: true });
    world.coatings.push({ hostId: 1, until: 5 });
    world.polarities.push({ hostId: 2, charge: -1 });
    world.hijacks.push({ hostId: 2, until: 5 });
    world.gongs.push({ hostId: 1, next: 1.45, left: 4 });
    world.springs.push({ aId: 1, bId: 2, rest: 40 });
    world.links.push({ aId: 1, bId: 2 });
    world.owners[7] = { grav: 1, quantum: 2 };
    step();
    for (const [kind, count] of Object.entries({ sticky: 1, primer: 3, polarity: 2, hijack: 1, gong: 3, spring: 1, link: 1, grav: 1, quantum: 1 })) {
      assert.equal(view.meshes.get(kind).count, count, `${kind} state is visible`);
    }
    assert.equal(position(view.meshes.get('sticky')).x, 23);
    a.pos.x += 10; step();
    assert.equal(position(view.meshes.get('sticky')).x, 33);
    assert.equal(position(view.meshes.get('spring')).x, (a.pos.x + b.pos.x) / 2);
    b.alive = false; step();
    assert.equal(view.meshes.get('link').count, 0, 'dead endpoints never leave a live-looking connection');
    for (const key of Object.keys(world)) world[key] = key === 'owners' ? {} : [];
    step();
    const frozen = position(view.meshes.get('sticky')).clone();
    view.update(10, state);
    assert.deepEqual(position(view.meshes.get('sticky')), frozen, 'paused residue does not fall or expire on display time');
    step(0.3);
    assert.equal(view.slots.size, 0);
    for (const mesh of view.meshes.values()) assert.equal(mesh.visible, false);
  } finally { view.dispose(); }
  assert.equal(scene.children.length, 0);
});

test('world replacement clears old mechanisms and reduced motion freezes gong stroke', () => {
  const { view, state, world, step } = fixture();
  try {
    world.gongs.push({ hostId: 1, next: 1.45, left: 4 });
    state.settings.video = { motionReduce: true, flashReduce: true };
    step();
    const matrix = Array.from(view.meshes.get('gong').instanceMatrix.array);
    step(0.2);
    assert.deepEqual(Array.from(view.meshes.get('gong').instanceMatrix.array), matrix);
    assert.ok(view.meshes.get('gong').material.emissiveIntensity < 0.2);
    state.emergent = { projectiles: [] }; step();
    assert.equal(view.slots.size, 0);
  } finally { view.dispose(); }
});

test('viscosity retains its horizontal reach while its wet crests stay below ship bodies', () => {
  const pools = createEmergentPrimitivePools();
  try {
    const field = { x: 0, z: 0, radius: 56, life: 5 };
    pools.update({ simTime: 1, emergent: { fields: [field], presentationCount: 1,
      presentation: [{ kind: 'gel', x: 0, z: 0, scale: 56 }] } });
    const matrix = new THREE.Matrix4(), scale = new THREE.Vector3();
    pools.gels.getMatrixAt(0, matrix); scale.setFromMatrixScale(matrix);
    assert.equal(scale.x, 56); assert.equal(scale.z, 56);
    assert.ok(scale.y <= 5, 'large radius does not turn the deposit into a tall opaque mound');
  } finally { pools.dispose(); }
});

test('a real plate keeps its rotating bite through Line release and rebase, then hands off once', () => {
  const { state, bus, player, payload, attachment, attachments } = lineFixture();
  state.settings.video = { flashReduce: true };
  const charge = { id: 81, type: 'charge', alive: true, radius: 1.2, rot: .4,
    pos: { x: payload.pos.x + 3, z: payload.pos.z }, vel: { x: 0, z: 0 },
    data: { chargeId: 'charge_standard', ownerId: player.id, spawnedAt: state.simTime } };
  state.entities.set(charge.id, charge);
  state.entityList.push(charge);
  const system = Object.assign(Object.create(impulseCharges), { state, bus, helpers: {}, _stickScratch: [] });
  system._resetChainState();
  const line = Object.assign(Object.create(tetherGameplay), { bus, state });
  line._adoptExisting({ listForEntity: () => [attachment] }, state);
  let origin = 0;
  const lights = new Map();
  const fx = new PowerFx(new THREE.Scene(), {
    toLocal: (x, z, out) => Object.assign(out, { x: x - origin, z }),
    setPowerLight(key, value) { lights.set(key, { ...value }); return true; },
    releasePowerLight(key) { lights.delete(key); },
  });
  try {
    system._tryStick(charge, charge.data, state);
    const stuck = bus.events.find(e => e.name === 'charge:stuck').payload;
    assert.equal(stuck.hostId, payload.id);
    assert.equal(resolveAdditionalActionVfxReceipt('charge:stuck', stuck, state).targetId, charge.id);
    fx.update(0, state);
    assert.equal(line._cutActive(attachments, state, player, state.simTime), true);
    assert.equal(bus.count('tether:released'), 1);
    payload.rot = Math.PI / 2;
    system._tickCharges(1 / 60, state);
    assert.equal(charge.data.hostId, payload.id);
    assert.equal(charge.data.armed, true);
    origin = 30;
    state.render = { frameRecord: { frame: 2, presented(id, out) {
      return id === payload.id ? Object.assign(out, { x: 52, z: 1, rot: Math.PI / 2 }) : null;
    } } };
    fx.update(0, state);
    assert.equal(lights.get('bomb:81').x, 52);
    assert.equal(lights.get('bomb:81').z, 4);
    assert.equal(fx.sheets.arrays[0][0], 22);
    assert.equal(fx.sheets.arrays[0][2], 4);
    assert.equal(fx.sheets.sustainedCursor, 3);
    system._detonateOne(charge, charge.data, player.id, state);
    const receipt = bus.events.find(e => e.name === 'charge:detonated').payload;
    assert.equal(bus.count('charge:combo'), 0);
    assert.deepEqual(receipt.hostVelocity, { x: payload.vel.x, z: payload.vel.z });
    const transfer = () => fx.bomb(receipt.pos.x, receipt.pos.z, receipt.radius, receipt.id,
      { velocity: receipt.hostVelocity, hostRadius: receipt.hostRadius, shoves: receipt.shoves });
    const before = fx.stats.casts;
    transfer(); transfer();
    assert.equal(fx.stats.casts, before + 1);
    payload.pos.x += 800;
    fx.update(0, state);
    assert.equal(lights.get('bomb:81').x, receipt.pos.x);
    assert.equal(fx.sheets.sustainedCursor, 0);
    assert.equal(fx._chargeHosts.size, 0);
  } finally { fx.dispose(); }
});

test('trap arming closes the jaws and silent lifetime expiry cancels the lamp', () => {
  const t = bombScenario(), fx = new PowerFx(new THREE.Scene(), {});
  const system = Object.assign(Object.create(impulseCharges), { state: t.state, bus: t.bus, helpers: t.helpers });
  try {
    const trap = t.spawn({ type: 'charge', team: t.player.team, pos: { x: 600, z: 0 },
      data: { chargeId: 'charge_repulsion_trap', spawnedAt: t.state.simTime, ownerId: t.player.id } });
    const def = IMPULSE_CHARGES.charge_repulsion_trap;
    const advance = dt => {
      t.tick(1, dt);
      system._tickCharges(dt, t.state);
      fx.update(dt, t.state);
    };
    advance(.1);
    const spacing = () => Math.hypot(fx.sheets.arrays[0][4] - fx.sheets.arrays[0][8],
      fx.sheets.arrays[0][6] - fx.sheets.arrays[0][10]);
    const before = spacing();
    advance(def.armingDelayS);
    assert.equal(trap.data.armed, true);
    assert.ok(spacing() < before);
    advance(def.lifetimeS);
    assert.equal(trap.alive, false);
    assert.equal(fx.sheets.sustainedCursor, 0);
    assert.equal(fx._powerLights.size, 0);
    assert.equal(fx.stats.casts, 0);
  } finally { fx.dispose(); t.close(); }
});
