import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SHIPS, SHIP_BY_ID } from '../src/data/ships.js';
import { modelTruthShotOrigin, modelTruthSocketWorld } from '../src/data/modelTruth.js';
import { fittedGunSocketName } from '../src/data/playerGunMounts.js';
import { buildWeaponList } from '../src/systems/shipSpec.js';
import { rendererCoordinates } from '../src/render/rendererCoordinates.js';
import { fittedGunMounts, installFittedGuns, updateFlightGunKit } from '../src/render/fittedGuns.js';
import { GUN_JOINT, installFittedGunMotion } from '../src/render/fittedGunMotion.js';
import { createWeaponImpactVfxMethods } from '../src/render/vfx/weaponImpactVfx.js';
import { releaseStaticBatchGeometryTree } from '../src/render/staticBatchGeometryCache.js';
import { WeaponVfxPresenter } from '../src/render/weapons/presenter.js';

function fit(t, defId, fittings, radius = SHIP_BY_ID.get(defId).collisionRadius) {
  const entity = { id: 74, type: 'ship', isPlayer: true, team: 0, pos: { x: 7, z: -19 }, rot: 1.71,
    radius, data: { defId } };
  const root = new THREE.Group(), hull = new THREE.Group();
  root.add(hull);
  hull.scale.setScalar(radius);
  root.position.set(entity.pos.x, 0, entity.pos.z);
  root.rotation.y = -entity.rot;
  const meshes = new Map([[entity.id, root]]);
  const pose = (id, name) => rendererCoordinates.socketWorldPose.call({ _meshes: meshes }, id, name);
  function refit(parts) {
    entity.data.fittings = parts;
    entity.data.weapons = buildWeaponList(SHIP_BY_ID.get(defId), parts, true, null, false);
    installFittedGuns(root, hull, entity);
    root.updateMatrixWorld(true);
  }
  refit(fittings);
  t.after(() => releaseStaticBatchGeometryTree(root));
  return { entity, root, hull, meshes, refit, pose };
}

function activeFit(t, defId, fittings) {
  const fitment = fit(t, defId, fittings);
  const { entity, root, hull, meshes } = fitment;
  root.userData.hull = hull;
  root.userData.presentationOccupantGeneration = entity.occupantGeneration = 12;
  const owned = [];
  installFittedGunMotion(root, owned, updateFlightGunKit);
  t.after(() => owned.forEach(mat => mat.dispose()));
  assert.equal(owned.length, 2);
  const shaders = owned.map(mat => {
    const src = THREE.ShaderLib[mat.isMeshBasicMaterial ? 'basic' : 'standard'];
    const shader = { ...src, uniforms: {} };
    mat.onBeforeCompile(shader);
    return shader;
  });
  assert.ok(shaders[0].uniforms.uGunCycle === shaders[1].uniforms.uGunCycle);
  const uniforms = shaders[0].uniforms;
  const state = { playerId: entity.id, entities: new Map([[entity.id, entity]]), render: { meshes } };
  function tick(now, a11y = {}) { root.userData.updateAuthoredMotion(entity, now, a11y, state); }
  tick(0);
  return { ...fitment, uniforms, state, tick };
}

test('installed Adventure parts and Swarm picks put the same machine on the shoulders and clear on restart', t => {
  const gun = 'wpn_pulse_laser_s';
  const a = activeFit(t, 'ship_kestrel', [gun]), peer = activeFit(t, 'ship_kestrel', [gun]);
  const group = a.root.getObjectByName('FittedGuns');
  const hull = group.getObjectByName('FittedGun_Hardware'), lights = group.getObjectByName('FittedGun_Lenses');
  const socket = a.pose(a.entity.id, fittedGunSocketName(0));
  const stock = hull.geometry, faces = () => hull.geometry.index.count / 3;
  const counts = [faces()];
  let disposed = false;
  const nodes = [];
  for (const id of ['gunner_plus_shot', 'gunner_bounce', 'gunner_pierce']) {
    nodes.push(id);
    a.state.run = { ruleset: 'swarm', pilot: { nodes: nodes.slice() } };
    a.tick(nodes.length);
    assert.ok(faces() > counts.at(-1));
    counts.push(faces());
    if (nodes.length === 1) hull.geometry.addEventListener('dispose', () => { disposed = true; });
    const current = hull.geometry;
    a.tick(nodes.length + .05);
    assert.equal(hull.geometry, current);
  }
  assert.ok(disposed, 'previous card combination released');
  assert.equal(peer.root.getObjectByName('FittedGun_Hardware').geometry, stock);
  assert.deepEqual(a.pose(a.entity.id, fittedGunSocketName(0)), socket);
  assert.equal(group.children.filter(c => c.isMesh).length, 2);
  assert.ok(hull.geometry.boundingBox.min.z < -.665 && hull.geometry.boundingBox.max.z > .665);
  const station = fit(t, 'ship_kestrel', [gun, 'mod_twin_mount', 'mod_bank_shot', 'mod_piercing_core']);
  for (const draw of [hull, lights]) {
    const stationGeo = station.root.getObjectByName(draw.name).geometry;
    assert.deepEqual(draw.geometry.attributes.position.array, stationGeo.attributes.position.array);
    assert.deepEqual(draw.geometry.attributes.color.array, stationGeo.attributes.color.array);
  }
  a.state.run = null;
  a.tick(4);
  assert.equal(faces(), counts[0]);
  assert.equal(group.userData.pylonFit, 0);
});

test('fork optics converge independently, keep the aperture and release the beam piston once', t => {
  const gun = 'wpn_pulse_laser_s';
  const a = activeFit(t, 'ship_wasp', [gun, gun]);
  const { entity, state, uniforms, tick } = a;
  entity.rot = 0;
  state.input = { aimIntentActive: true, aimWorld: { x: entity.pos.x + 5 * entity.radius, z: entity.pos.z } };
  tick(0.15);
  const cycle = uniforms.uGunCycle.value;
  assert.ok(cycle[0].y > 0 && cycle[1].y < 0);
  for (const name of ['FittedGun_Hardware', 'FittedGun_Lenses']) {
    const attrs = a.root.getObjectByName(name).geometry.attributes;
    const tags = attrs.sfGunJoint;
    const seen = new Set();
    for (let i = 0; i < tags.count; i++) {
      if (tags.getY(i) !== 7) continue;
      const slot = tags.getX(i);
      const tip = a.root.userData.fittedGuns[slot].tip;
      assert.ok(Math.abs(tags.getZ(i) - tip[0]) + Math.abs(tags.getW(i) - tip[2]) < 1e-6);
      seen.add(slot);
    }
    assert.equal(seen.size, 2);
  }
  const beam = { ownerId: entity.id, ownerGeneration: 12, weaponId: gun, hardpointIdx: 0, beamBurst: 37, dir: -0.07 };
  state.render.combatBeams = { beams: [beam] };
  tick(0.2);
  assert.ok(cycle[0].y < 0 && uniforms.uGunKick.value[0].length() > 0);
  tick(0.41);
  assert.equal(uniforms.uGunKick.value[0].length(), 0);
  assert.ok(uniforms.uGunSeat.value[0].w > 1);
  beam.beamBurst++;
  tick(0.42);
  assert.ok(uniforms.uGunKick.value[0].length() > 0);
  beam.ownerGeneration++;
  tick(0.7);
  assert.ok(cycle[0].y > 0);
  assert.equal(uniforms.uGunSeat.value[0].w, 1);
});

test('a committed rotary shot spins only the occupied wing and keeps its muzzle on the solver', t => {
  const gun = 'wpn_autocannon_s';
  const a = activeFit(t, 'ship_wasp', [gun, gun]);
  const b = activeFit(t, 'ship_wasp', [gun, gun]);
  const metal = fit => fit.root.getObjectByName('FittedGun_Hardware');
  assert.equal(metal(a).geometry.id, metal(b).geometry.id);
  assert.notEqual(metal(a).material.id, metal(b).material.id);
  const motion = a.uniforms.uGunCycle.value, kick = a.uniforms.uGunKick.value;
  const fire = createWeaponImpactVfxMethods({})._onFire;
  const vfx = { state: a.state, _scene: {}, _dirAngle: () => 0, _muzzleProfile: () => ({}),
    _weaponPresenter: { handleFire() {} }, _emitBallisticMuzzleExhaust() {} };
  const receipt = { ownerId: a.entity.id, weaponId: gun, hardpointIdx: 1, origin: { x: 0, z: 0 } };
  fire.call(vfx, { ...receipt, ownerGeneration: 11 });
  a.tick(0.016);
  assert.equal(kick[1].length(), 0);
  fire.call(vfx, { ...receipt, ownerGeneration: 12 });
  a.tick(0.033);
  assert.ok(kick[1].x < 0);
  assert.ok(Math.abs(motion[1].y) > 0 && motion[1].z > 0);
  assert.equal(kick[0].length(), 0);
  assert.equal(motion[0].y, 0);
  assert.equal(b.uniforms.uGunKick.value[1].length(), 0);
  const shot = modelTruthShotOrigin(a.entity, a.entity.data.weapons[1]);
  assert.ok(new THREE.Vector3().copy(a.pose(a.entity.id, fittedGunSocketName(1))).distanceTo(shot) < 1e-5);
  const spin = motion[1].y;
  a.tick(0.033);
  assert.equal(motion[1].y, spin, 'held clock');
  a.tick(0.11, { reducedMotion: true, reducedFlash: true });
  assert.equal(motion[1].y, spin, 'reduce motion keeps the shaft still');
  a.tick(2);
  assert.equal(kick[1].length(), 0);
  assert.equal(motion[1].z, 0);
});

test('a mixed battery cycles its launch covers, rail contacts, piston and plasma independently', t => {
  const rack = ['wpn_missile_rack_m', 'wpn_railgun_m', 'wpn_concussion_cannon_s', 'wpn_plasma_cannon_m'];
  const a = activeFit(t, 'ship_colossus', rack);
  const u = a.uniforms, cycle = u.uGunCycle.value;
  assert.deepEqual(a.root.userData.fittedGuns.map(g => g.family), ['launcher', 'rail', 'concussion', 'plasma']);
  const joints = new Set(), stages = new Set();
  for (const mesh of a.hull.getObjectByName('FittedGuns').children) {
    if (!mesh.isMesh) continue;
    const attr = mesh.geometry.getAttribute('sfGunJoint');
    assert.equal(attr.count, mesh.geometry.attributes.position.count);
    for (let i = 0; i < attr.count; i++) {
      joints.add(attr.getY(i));
      if (attr.getY(i) === GUN_JOINT.COIL) stages.add(attr.getW(i));
    }
  }
  assert.deepEqual([...stages], [0, 1, 2, 3]);
  for (const id of [GUN_JOINT.DOOR, GUN_JOINT.PISTON, GUN_JOINT.FIELD]) assert.ok(joints.has(id));
  const plasma = cycle[3].z;
  a.tick(0.13);
  assert.notEqual(cycle[3].z, plasma);
  for (const [hardpointIdx, weaponId] of rack.entries()) a.hull.userData.fireFittedGun({ hardpointIdx, weaponId });
  a.tick(0.15);
  assert.equal(cycle[0].z, 1);
  assert.equal(cycle[1].z, 0);
  assert.ok(u.uGunKick.value[2].length() > 0);
  assert.ok(cycle[3].z < -0.51);
  a.tick(0.77);
  assert.ok(cycle[1].z > 0 && cycle[1].z < 1);
  a.tick(3);
  assert.equal(cycle[0].z, 0);
  assert.equal(cycle[1].z, 1);
  a.entity.alive = false;
  a.tick(4);
  assert.ok(u.uGunSeat.value[0].w < 0.05);
});

test('actual occupied slots agree with the shot solver on a turned, resized player hull', t => {
  for (const def of SHIPS) {
    const parts = def.slots.weapon.map(() => 'wpn_pulse_laser_s');
    const { entity, root, pose } = fit(t, def.id, parts, def.collisionRadius * 1.23);
    const mounts = root.userData.fittedGuns;
    assert.equal(mounts.length, parts.length, def.id);
    assert.equal(new Set(mounts.map(m => m.tip.join('/'))).size, parts.length, def.id);
    for (const gun of entity.data.weapons) {
      const p = pose(entity.id, fittedGunSocketName(gun.slotIndex));
      const q = modelTruthShotOrigin(entity, gun);
      assert.ok(Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) < 1e-5, def.id + ' ' + gun.slotIndex);
    }
    const draws = root.getObjectByName('FittedGuns').children.filter(o => o.isMesh);
    assert.equal(draws.length, 2, def.id);
    for (const mesh of draws) assert.ok(Number.isFinite(mesh.geometry.boundingSphere.radius));
    if (def.id !== 'ship_saucer') {
      const { position, color, sfGunJoint: tag } = root.getObjectByName('FittedGun_Lenses').geometry.attributes;
      const lit = new Set();
      for (let i = 0; i < tag.count; i++) {
        if (tag.getY(i) !== GUN_JOINT.FIXED || !tag.getZ(i)) continue;
        const side = tag.getZ(i);
        assert.equal(Math.sign(position.getZ(i)), side, def.id);
        assert.ok(color.getZ(i) > 1, 'cold battery lights stay visible at idle');
        const slot = mounts.find(m => m.slotIndex === tag.getX(i));
        assert.ok(slot);
        if (def.id === 'ship_wasp') assert.equal(Math.sign(slot.tip[2]), side);
        lit.add(side);
      }
      assert.equal(lit.size, 2, def.id);
    }
  }
});

test('both pilot lamp heads sit above their decks and remain in view past the upgraded pylons', t => {
  // Roof heights under the pearl lenses on the fitted LOD0 decks, port
  // then starboard. The Mule has a coach on one side and a low tow bed.
  const decks = {
    ship_hawser: [.105, .105], ship_mule: [.228, .104], ship_hornet: [.021, .021],
    ship_wasp: [.069, .069], ship_warden: [.085, .085], ship_ranger: [.059, .059],
  };
  const ray = new THREE.Raycaster();
  for (const [id, deck] of Object.entries(decks)) {
    const { root } = fit(t, id, [...SHIP_BY_ID.get(id).stockGuns, 'mod_twin_mount',
      'mod_piercing_core', 'mod_afterburner_m', 'mod_shield_liner_s']);
    const hardware = root.getObjectByName('FittedGun_Hardware');
    const steel = new THREE.Mesh(hardware.geometry, hardware.material); // Probe in hull space.
    const { position, color, sfGunJoint: tag } = root.getObjectByName('FittedGun_Lenses').geometry.attributes;
    for (const side of [-1, 1]) {
      const head = new THREE.Box3();
      for (let i = 0; i < tag.count; i++) {
        if (tag.getY(i) === GUN_JOINT.FIXED && tag.getZ(i) === side && color.getX(i) > .4) {
          head.expandByPoint(new THREE.Vector3().fromBufferAttribute(position, i));
        }
      }
      const center = head.getCenter(new THREE.Vector3());
      const clearance = center.y - deck[side < 0 ? 0 : 1];
      assert.ok(clearance > 0 && clearance < .045, id + ' lamp height');
      assert.ok(head.max.x - head.min.x > .1, id + ' visible forward cut');
      for (const eye of [new THREE.Vector3(0, 1, 0), new THREE.Vector3(-1, .4, 0).normalize()]) {
        ray.set(center, eye);
        assert.equal(ray.intersectObject(steel, false).length, 0, id + ' obstructed lamp');
      }
    }
  }
});

test('a refit changes real metal, retains sparse wings, and reuses one matching assembly', t => {
  const { root, entity, pose, hull, refit } = fit(t, 'ship_wasp', [null, 'wpn_autocannon_s']);
  const hardware = () => root.getObjectByName('FittedGun_Hardware').geometry;
  const first = hardware();
  assert.equal(root.userData.fittedGuns[0].slotIndex, 1);
  assert.equal(root.userData.fittedGuns[0].family, 'rotary');
  assert.equal(pose(entity.id, fittedGunSocketName(0)), null);
  refit(['wpn_pulse_laser_s', null]);
  assert.ok(pose(entity.id, fittedGunSocketName(0)));
  assert.equal(pose(entity.id, fittedGunSocketName(1)), null);
  assert.notEqual(hardware().index.count, first.index.count);
  refit([null, 'wpn_autocannon_s']);
  refit([null, 'wpn_autocannon_s']);
  assert.equal(hardware().id, first.id);
  assert.equal(hull.children.length, 1);
  refit([]);
  assert.equal(root.getObjectByName('FittedGuns'), undefined);
  entity.isPlayer = false;
  refit(['wpn_pulse_laser_s']);
  assert.equal(root.getObjectByName('FittedGuns'), undefined, 'traffic keeps its authored weapon geometry');
  assert.deepEqual(modelTruthShotOrigin(entity, { slotIndex: 0 }), modelTruthSocketWorld(entity, 'SOCKET_Weapon_Front'));
});

test('a lone Shiv battery caps the other probe without adding a muzzle or charging it', t => {
  const gun = 'wpn_concussion_cannon_s';
  const { root, entity, refit, pose } = fit(t, 'ship_wasp', [gun]);
  const metal = () => root.getObjectByName('FittedGun_Hardware').geometry;
  const glass = () => root.getObjectByName('FittedGun_Lenses').geometry;
  const single = metal(), contacts = glass();
  assert.ok(single.boundingBox.min.z < -0.29 && single.boundingBox.max.z > 0.29);
  assert.ok(contacts.boundingBox.max.z < 0);
  // The passive side matches the pearl cut in painted steel alone.
  const { position, color, sfGunJoint } = contacts.attributes;
  const cap = single.attributes.position;
  let corners = 0;
  for (let i = 0; i < position.count; i++) {
    if (sfGunJoint.getY(i) !== GUN_JOINT.FIXED || sfGunJoint.getZ(i) !== -1 || color.getX(i) <= .4) continue;
    for (let j = 0; j < cap.count; j++) {
      if (cap.getX(j) === position.getX(i) && cap.getY(j) === position.getY(i)
          && cap.getZ(j) === -position.getZ(i)) { corners++; break; }
    }
  }
  assert.equal(corners, 4);
  assert.equal(pose(entity.id, fittedGunSocketName(1)), null);
  refit([null, gun]);
  assert.ok(glass().boundingBox.min.z > 0);
  assert.equal(pose(entity.id, fittedGunSocketName(0)), null);
  refit([gun, gun]);
  assert.ok(metal().index.count < 2 * single.index.count, 'second battery displaces the fairing');
  assert.equal(glass().index.count, 2 * contacts.index.count);
  assert.equal(root.getObjectByName('FittedGuns').children.filter(o => o.isMesh).length, 2);
});

test('Atlas bow fire clears the bridge and tracks the physical barrel through refits', t => {
  const { root, entity, refit, pose } = fit(t, 'ship_atlas', ['wpn_concussion_cannon_m']);
  for (const id of ['wpn_concussion_cannon_m', 'wpn_pulse_laser_s']) {
    refit([id]);
    const p = modelTruthShotOrigin(entity, entity.data.weapons[0]);
    const actual = pose(entity.id, fittedGunSocketName(0));
    const world = root.localToWorld(new THREE.Vector3(0.89, 0.168, 0).multiplyScalar(entity.radius));
    assert.ok(world.distanceTo(p) < 1e-5);
    assert.ok(world.distanceTo(actual) < 1e-5);
    const shell = root.getObjectByName('FittedGun_Hardware').geometry;
    assert.ok(Math.abs(shell.boundingBox.max.x - 0.89) < 1e-5);
  }
});

test('Ranger keeps its dorsal fire line while the barrel clears the radar dish', t => {
  const { root, entity, pose } = fit(t, 'ship_ranger', [null, null, 'wpn_flak_turret_s']);
  const tip = root.localToWorld(new THREE.Vector3(0.038, 0.301, 0).multiplyScalar(entity.radius));
  assert.ok(tip.distanceTo(modelTruthShotOrigin(entity, entity.data.weapons[0])) < 1e-5);
  assert.ok(tip.distanceTo(pose(entity.id, fittedGunSocketName(2))) < 1e-5);
  const metal = root.getObjectByName('FittedGun_Hardware').geometry.attributes.position;
  for (let i = 0; i < metal.count; i++) {
    if (metal.getX(i) > -0.075) assert.ok(metal.getY(i) > 0.265, 'forebarrel above dish rim');
  }
});

test('the catalogue reads the selected fit, with intrinsic Saucer emitters left in the native ring', t => {
  const { root, refit } = fit(t, 'ship_saucer', []);
  assert.equal(root.getObjectByName('FittedGuns'), undefined);
  refit([null, 'wpn_railgun_m', null]);
  assert.deepEqual(root.userData.fittedGuns.map(m => [m.family, m.slotIndex]), [['rail', 1]]);
  const preview = { data: { defId: 'ship_colossus', showFittedGuns: true,
    fittings: ['wpn_missile_rack_m', 'wpn_concussion_cannon_s', 'wpn_beam_laser_m', 'wpn_plasma_cannon_m'] } };
  assert.deepEqual(fittedGunMounts(preview).map(m => m.family), ['launcher', 'concussion', 'beam', 'plasma']);
});

test('a swept ignition starts on the correct raised wingtip and follows its ship', t => {
  const { root, entity, pose, meshes } = fit(t, 'ship_wasp', [null, 'wpn_autocannon_s']);
  const presenter = new WeaponVfxPresenter({ scene: new THREE.Scene(), helpers: { socketWorldPose: pose } });
  t.after(() => presenter.dispose());
  presenter.state = { playerId: entity.id, entities: new Map([[entity.id, entity]]), render: { meshes }, settings: {} };
  presenter.handleFire({ ownerId: entity.id, weaponId: 'wpn_autocannon_s', hardpointIdx: 1 },
    { x: 4, z: 2 }, entity.rot, null, false);
  const shot = presenter.discharges.slots.find(s => s.alive);
  assert.ok(shot?.attached);
  const tip = pose(entity.id, fittedGunSocketName(1));
  assert.ok(Math.hypot(shot.x - tip.x, shot.y - tip.y, shot.z - tip.z) < 1e-5);
  root.position.x += 10;
  root.updateMatrixWorld(true);
  presenter.discharges.update(0.008, slot => presenter._resolveSurfacePose(slot));
  assert.ok(Math.abs(shot.x - tip.x - 10) < 1e-5);
});
