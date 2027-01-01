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
import { createFriendWorks } from '../src/render/friendWorks.js';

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
    const kinds = ['sticky', 'primer', 'grav', 'mass', 'polarity', 'hijack', 'gong', 'quantum', 'shrapnel', 'arc_caster'];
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

test('mechanisms follow the real incline, share hull paint and only publish occupied instances', () => {
  const { view, state, world, a, b, step } = fixture();
  try {
    a.pos.y = -18; b.pos.y = 42;
    world.projectiles.push({ alive: true, kind: 'mass', x: 40, y: 17, z: 11, vx: 3, vy: -4, vz: 0 });
    world.links.push({ aId: 1, bId: 2 });
    world.springs.push({ aId: 1, bId: 2, rest: 45 });
    world.stickies.push({ hostId: 2, ox: 0, oy: -1, oz: 3 });
    step();
    const matrix = new THREE.Matrix4();
    function ends(kind, dx, dy) {
      const mesh = view.meshes.get(kind);
      mesh.getMatrixAt(0, matrix);
      assert.ok(Math.abs(matrix.elements[0] - dx) < 1e-4 && Math.abs(matrix.elements[1] - dy) < 1e-4, kind);
      assert.ok(Math.abs(matrix.elements[13] - (a.pos.y + b.pos.y + 3.6) / 2) < 1e-4);
    }
    ends('spring', 80, 60);
    ends('link', 80, 60);
    const shot = view.meshes.get('mass');
    shot.getMatrixAt(0, matrix);
    assert.ok(Math.abs(matrix.elements[1] + 2.3 * 0.8) < 1e-4);
    assert.equal(position(shot).y, 18.5);
    assert.equal(shot.material.vertexColors, true);
    assert.equal(shot.instanceColor, null);
    const paint = shot.geometry.attributes.color;
    assert.equal(paint.isInstancedBufferAttribute, true);
    assert.equal(paint.getW(0), 1);
    assert.deepEqual(paint.updateRanges.map(({ start, count }) => [start, count]), [[0, 4]]);
    assert.deepEqual(shot.instanceMatrix.updateRanges.map(({ start, count }) => [start, count]), [[0, 16]]);
    const poseVersion = shot.instanceMatrix.version, paintVersion = paint.version;
    view.update(0, state);
    assert.equal(shot.instanceMatrix.version, poseVersion, 'a held pose stays resident');
    assert.equal(paint.version, paintVersion, 'a held colour stays resident');
    world.projectiles[0].x += 10; step();
    assert.equal(shot.instanceMatrix.version, poseVersion + 1);
    assert.equal(paint.version, paintVersion);
    const sticky = view.meshes.get('sticky');
    assert.equal(position(sticky).y, 44.5);
    b.pos.x = a.pos.x; b.pos.y = -68;
    world.stickies.length = 0;
    step();
    ends('spring', 0, -50);
    step(.11);
    assert.ok(Math.abs(sticky.geometry.attributes.color.getW(0) - .5) < 1e-5);
    assert.ok(shot.geometry.index.count * 24 > shot.geometry.attributes.position.count * 24 + shot.geometry.index.array.byteLength);
  } finally { view.dispose(); }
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
  const works = createFriendWorks();
  const worksFrame = { ship: { on: true, x: 0, y: 0, z: 0, r: 15 }, winch: { x: 0, y: 2, z: 0 }, core: { on: false, x: 0, z: 0 }, body: { x: 0, y: 0, z: 0 }, reduced: false, sparse: false, asleep: false };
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
    // The player's own charge is the friend wound up, not a sheet: PowerFx keeps only its light,
    // and friendWorks holds the ball on the host at the rebased place (52-30, 4).
    assert.equal(fx.sheets.sustainedCursor, 0, 'a friend charge has no sustained sheet');
    state.simTime += 0.5; // past the pour out of your hull, so the ball is on the plate itself
    works.read(state, (x, z, out) => Object.assign(out, { x: x - origin, z }), null, 0.3);
    const held = works.charges.find((c) => c.id === charge.id);
    assert.ok(held?.on && held.held, 'the friend holds the stuck charge');
    assert.ok(Math.abs(held.x - 22) < 1e-9 && Math.abs(held.z - 4) < 1e-9,
      `the ball sits at the rebased host place (${held.x}, ${held.z})`);
    const ball = [];
    works.draw(worksFrame, (o) => { if (o.a > 0.02) ball.push({ ...o }); });
    assert.ok(ball.filter((o) => Math.hypot(o.x - 22, o.z - 4) < 12).length > 70, 'one tight ball on the plate');
    state.simTime -= 0.5;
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
    works.read(state, (x, z, out) => Object.assign(out, { x: x - origin, z }), null, 0.3);
    state.simTime += 0.3;
    works.read(state, (x, z, out) => Object.assign(out, { x: x - origin, z }), null, 0.3);
    assert.equal(works.charges.some((c) => c.on && c.id === charge.id), false, 'the ball is gone with the charge');
  } finally { fx.dispose(); works.dispose(); }
});

test("trap arming winds the friend's ball tighter and silent lifetime expiry cancels the lamp", () => {
  const t = bombScenario(), fx = new PowerFx(new THREE.Scene(), {});
  const system = Object.assign(Object.create(impulseCharges), { state: t.state, bus: t.bus, helpers: t.helpers });
  const works = createFriendWorks();
  const worksLocal = (x, z, out) => { out.x = x; out.z = z; return out; };
  const worksFrame = { ship: { on: true, x: 0, y: 0, z: 0, r: 15 }, winch: { x: 0, y: 2, z: 0 }, core: { on: false, x: 0, z: 0 }, body: { x: 0, y: 0, z: 0 }, reduced: false, sparse: false, asleep: false };
  try {
    const trap = t.spawn({ type: 'charge', team: t.player.team, pos: { x: 600, z: 0 },
      data: { chargeId: 'charge_repulsion_trap', spawnedAt: t.state.simTime, ownerId: t.player.id } });
    const def = IMPULSE_CHARGES.charge_repulsion_trap;
    const advance = dt => {
      t.tick(1, dt);
      system._tickCharges(dt, t.state);
      fx.update(dt, t.state);
    };
    // The player's own trap is the friend wound up, not a sheet: PowerFx keeps only its lamp, and
    // friendWorks winds the ball tighter as the charge ages toward arming.
    const spread = () => {
      works.read(t.state, worksLocal, null, 0.3);
      const c = works.charges.find((one) => one.id === trap.id);
      assert.ok(c?.on, 'the friend has the trap');
      const out = [];
      works.draw(worksFrame, (o) => { if (o.a > 0.02) out.push({ ...o }); });
      const near = out.filter((o) => Math.hypot(o.x - 600, o.z) < 30);
      assert.ok(near.length > 70, 'the ball is on the trap');
      return Math.max(...near.map((o) => Math.hypot(o.x - c.x, o.z - c.z)));
    };
    advance(.1);
    advance(.25); // past the pour out of your hull: the ball itself, still unwound
    assert.equal(fx.sheets.sustainedCursor, 0, 'a friend trap has no sustained sheet');
    const before = spread();
    advance(def.armingDelayS - .25);
    assert.equal(trap.data.armed, true);
    assert.ok(spread() < before, 'arming winds the ball tighter');
    advance(def.lifetimeS);
    assert.equal(trap.alive, false);
    assert.equal(fx.sheets.sustainedCursor, 0);
    assert.equal(fx._powerLights.size, 0);
    assert.equal(fx.stats.casts, 0);
    works.read(t.state, worksLocal, null, 0.3);
    t.state.simTime += 0.3;
    works.read(t.state, worksLocal, null, 0.3);
    assert.equal(works.charges.some((c) => c.on && c.id === trap.id), false, 'the ball is gone with the trap');
  } finally { fx.dispose(); works.dispose(); t.close(); }
});
