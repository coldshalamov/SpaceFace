import * as THREE from 'three';
import { WeaponVfxPresenter } from '../../src/render/weapons/presenter.js';

const WEAPON = 'wpn_pulse_laser_s';

export function ship(id, x, z) {
  const hull = new THREE.Group();
  hull.name = 'hull';
  const mesh = new THREE.Group();
  mesh.name = `ship-${id}`;
  mesh.add(hull);
  mesh.userData.hull = hull;
  mesh.userData.sfStableEntityKey = `ship:${id}`;
  mesh.userData.sfBoundEntityId = id;
  mesh.position.set(x, 0, z);
  return { id, hull, mesh };
}

export function worldPoint(anchor, slot) {
  return anchor.localToWorld(new THREE.Vector3(slot.localX, slot.localY, slot.localZ));
}

export function closest(pool, point) {
  let best = Infinity;
  for (let i = 0; i < pool.mesh.count; i++) {
    best = Math.min(best, Math.hypot(
      pool.pos.getX(i) - point.x,
      pool.pos.getY(i) - point.y,
      pool.pos.getZ(i) - point.z,
    ));
  }
  return best;
}

export function harness(ships) {
  const entities = new Map();
  const meshes = new Map();
  for (const entry of ships) {
    entities.set(entry.id, { id: entry.id, alive: true, type: 'ship' });
    meshes.set(entry.id, entry.mesh);
  }
  const state = {
    simTime: 0,
    playerId: 1,
    settings: { video: {} },
    entities,
    entityList: [],
    render: { meshes },
  };
  const scene = new THREE.Scene();
  const presenter = new WeaponVfxPresenter({ scene, state });
  const step = (dt = 1 / 60) => {
    state.simTime += dt;
    presenter.update(dt, { state });
  };
  const hit = (id, x, z) => presenter.handleHit({
    weaponId: WEAPON,
    targetId: id,
    pos: { x, z },
    normal: { x: 1, z: 0 },
    approach: { x: -1, z: 0 },
  }, false);
  return { presenter, state, entities, meshes, scene, step, hit };
}
