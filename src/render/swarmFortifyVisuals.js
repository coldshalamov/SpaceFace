import * as THREE from 'three';
import { mergeCompatibleGeometries } from './geometryMerge.js';
import { SHARED_MATERIAL_ROLE, stampSharedMaterialRole } from './sharedMaterialRoles.js';
import { FOUNDRY_FLOOR_TOP_Y } from '../data/foundryHall.js';
import { SWARM_FLOOR_WALL_GUN_RISE_S } from '../data/swarmFloor.js';

// Four finite hardware silhouettes. Resources belong to the shared visual cache, so retiring one
// structure cannot dispose geometry or materials still used by the next wave's structures.
const resources = new Map();
const colors = {
  gravity_beacon: 0x68beec,
  repulsor_pylon: 0xe2ad57,
  tesla_pair: 0x8acbd1,
  kinetic_turret: 0xd8c8a2,
  reflector_fin: 0x9fd3e8,
};

function shared(resource) {
  resource.dispose = () => {};
  return resource;
}

function material(name, color, emissiveIntensity = 0) {
  return shared(stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    name, color, metalness: 0.65, roughness: 0.43,
    emissive: color, emissiveIntensity,
  }), SHARED_MATERIAL_ROLE.HULL));
}

function plate(radius, depth) {
  const outline = new THREE.Shape();
  for (let i = 0; i < 8; i++) {
    const angle = (i + 0.5) * Math.PI / 4;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    if (i === 0) outline.moveTo(x, z);
    else outline.lineTo(x, z);
  }
  outline.closePath();
  return new THREE.ExtrudeGeometry(outline, {
    depth, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.025, bevelSegments: 1, steps: 1,
  }).rotateX(-Math.PI / 2).translate(0, -depth / 2, 0);
}

function makeHardware(deviceId) {
  const groups = [[], [], []];
  const add = (family, geometry, x = 0, y = 0, z = 0, rotation = 0) => {
    geometry.rotateY(rotation).translate(x, y, z);
    const part = geometry.index ? geometry.toNonIndexed() : geometry;
    groups[family].push(part);
    if (part !== geometry) geometry.dispose();
  };
  if (deviceId === 'reflector_fin') {
    // The whole collider is the slab: an armored plate on braced feet, its +Z face
    // a bright mirror strip — the same face the bank-plate proxy banks shots off.
    add(0, new THREE.BoxGeometry(1.86, 0.3, 0.62), 0, 0.22);
    add(2, new THREE.BoxGeometry(1.78, 0.24, 0.05), 0, 0.24, 0.315);
    add(0, new THREE.BoxGeometry(1.7, 0.06, 0.1), 0, 0.42, -0.27);
    for (const side of [-1, 1]) {
      add(1, new THREE.BoxGeometry(0.12, 0.4, 0.4), side * 0.72, 0.02);
      add(1, new THREE.BoxGeometry(0.34, 0.06, 0.5), side * 0.72, -0.18);
    }
  } else {
    add(0, plate(0.58, 0.2), 0, 0.02);
    add(1, new THREE.CylinderGeometry(0.29, 0.36, 0.24, 12), 0, 0.24);
    const legCount = deviceId === 'gravity_beacon' ? 3 : 4;
    for (let i = 0; i < legCount; i++) {
      const a = i * Math.PI * 2 / legCount;
      add(0, new THREE.BoxGeometry(0.56, 0.13, 0.2), Math.cos(a) * 0.58, -0.04, Math.sin(a) * 0.58, -a);
      add(1, plate(0.15, 0.08), Math.cos(a) * 0.83, -0.11, Math.sin(a) * 0.83);
    }

    if (deviceId === 'gravity_beacon') {
      // A horizontal lens held inside a three-point induction cradle: a trap, not a route mast.
      add(2, new THREE.TorusGeometry(0.43, 0.055, 6, 24).rotateX(Math.PI / 2), 0, 0.51);
      add(1, new THREE.SphereGeometry(0.24, 12, 8).scale(1, 0.52, 1), 0, 0.43);
      for (let i = 0; i < 3; i++) {
        const a = i * Math.PI * 2 / 3;
        add(0, new THREE.BoxGeometry(0.13, 0.36, 0.15), Math.cos(a) * 0.43, 0.36, Math.sin(a) * 0.43, -a);
      }
    } else if (deviceId === 'repulsor_pylon') {
      // Four outward-facing pressure shoes and a braced vertical coil.
      add(0, new THREE.CylinderGeometry(0.19, 0.27, 0.67, 8), 0, 0.58);
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2;
        add(1, new THREE.BoxGeometry(0.23, 0.58, 0.32), Math.cos(a) * 0.43, 0.61, Math.sin(a) * 0.43, -a);
        add(2, new THREE.BoxGeometry(0.06, 0.39, 0.23), Math.cos(a) * 0.56, 0.64, Math.sin(a) * 0.56, -a);
      }
    } else if (deviceId === 'tesla_pair') {
      // Each physical endpoint is an open fork, leaving a clear line between the paired electrodes.
      for (const side of [-1, 1]) {
        add(0, new THREE.BoxGeometry(0.14, 0.69, 0.24), 0, 0.64, side * 0.31);
        add(2, new THREE.CylinderGeometry(0.15, 0.12, 0.2, 8), 0, 1.04, side * 0.31);
      }
      add(1, new THREE.BoxGeometry(0.34, 0.16, 0.79), 0, 0.94);
    } else {
      // Counterweighted gun cradle, twin feed drums and a supported forward barrel.
      add(0, new THREE.BoxGeometry(0.7, 0.35, 0.54), -0.07, 0.55);
      add(1, new THREE.CylinderGeometry(0.095, 0.12, 0.68, 10).rotateZ(-Math.PI / 2), 0.57, 0.59);
      for (const side of [-1, 1]) {
        add(1, new THREE.CylinderGeometry(0.2, 0.2, 0.2, 10).rotateX(Math.PI / 2), -0.16, 0.56, side * 0.35);
      }
      add(2, new THREE.BoxGeometry(0.32, 0.04, 0.18), -0.17, 0.75);
    }
  }

  const geometries = groups.map(parts => {
    const geometry = mergeCompatibleGeometries(parts);
    for (const part of parts) part.dispose();
    return shared(geometry);
  });
  return {
    geometries,
    materials: [
      material('FortifyArmoredCasing', 0x25323e),
      material('FortifyMachinedFittings', 0x82929b),
      material(`FortifyEmitter:${deviceId}`, colors[deviceId], 1.1),
    ],
    damaged: material('FortifyDamagedEmitter', 0xe38245, 0.7),
    offline: material('FortifyOfflineEmitter', 0x34414a, 0.05),
  };
}

// A player-built site Bank Plate: the same oriented slab geometry as the Reflector Fin
// (its collider is the same foundry:bank-plate OBB), re-skinned as site hardware —
// dark clockwork casing, machined fittings, and a brighter mirror face on the working
// side (+Z local, the face the proxy banks off). A shielded plate's mirror goes dark,
// matching the physics: a shielded plate does not bank at its face angle.
let siteBankPlateKit = null;
export function buildSiteBankPlateVisual(entity) {
  if (!entity?.data?.siteBankPlate) return null;
  if (!siteBankPlateKit) {
    const hardware = makeHardware('reflector_fin');
    siteBankPlateKit = {
      geometries: hardware.geometries,
      materials: [
        material('SiteBankCasing', 0x2b3440),
        material('SiteBankFittings', 0x8fa3b0),
        material('SiteBankMirror', 0x9fd3e8, 1.35),
      ],
      shielded: material('SiteBankMirrorShielded', 0x39434e, 0.1),
    };
  }
  const kit = siteBankPlateKit;
  const root = new THREE.Group();
  root.name = 'SiteBankPlate';
  for (let i = 0; i < kit.geometries.length; i++) {
    const mesh = new THREE.Mesh(kit.geometries[i], kit.materials[i]);
    mesh.name = ['SiteBankCasing', 'SiteBankFittings', 'SiteBankMirror'][i];
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);
  }
  const radius = Math.max(1, Number(entity.radius) || 12);
  root.scale.setScalar(radius);
  root.userData.kind = 'beacon';
  root.userData.interactionKind = 'site-bank-plate';
  root.userData.visualLanguage = 'site-bank-plate';
  const mirror = root.children[2];
  root.userData.updateRuntimeState = (live) => {
    mirror.material = live && Number(live.shield) > 0 ? kit.shielded : kit.materials[2];
  };
  root.userData.updateRuntimeState(entity);
  return root;
}

export function buildSwarmFortifyVisual(entity) {
  const deviceId = entity?.data?.swarmFortify?.deviceId;
  if (!Object.hasOwn(colors, deviceId)) return null;
  let kit = resources.get(deviceId);
  if (!kit) {
    kit = makeHardware(deviceId);
    resources.set(deviceId, kit);
  }
  const root = new THREE.Group();
  root.name = `Fortify:${deviceId}`;
  for (let i = 0; i < kit.geometries.length; i++) {
    const mesh = new THREE.Mesh(kit.geometries[i], kit.materials[i]);
    mesh.name = ['FortifyCasing', 'FortifyFittings', 'FortifyEmitter'][i];
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);
  }
  const radius = Math.max(1, Number(entity.radius) || 12);
  root.scale.setScalar(radius);
  root.userData.kind = 'beacon';
  root.userData.interactionKind = 'fortify-structure';
  root.userData.visualLanguage = `fortify-${deviceId}`;
  const emitter = root.children[2];
  root.userData.updateRuntimeState = (live, simTime) => {
    const record = live?.data?.swarmFortify;
    let deploymentTurn = 0;
    let deploying = record?.operational === false;
    if (deviceId === 'kinetic_turret' && Number.isFinite(record?.floorRiseAt)) {
      const elapsed = Number.isFinite(simTime) ? simTime - record.floorRiseAt : 0;
      const remaining = 1 - Math.max(0, Math.min(1, elapsed / SWARM_FLOOR_WALL_GUN_RISE_S));
      const riseOffset = remaining ** 2;
      const floor = (FOUNDRY_FLOOR_TOP_Y - (Number(live.pos?.y) || 0)) / radius;
      const depth = floor + 0.15 - riseOffset;
      deploymentTurn = riseOffset * 2 * Math.PI;
      deploying = remaining > 0;
      for (const mesh of root.children) mesh.position.y = depth;
    }
    if (deviceId === 'kinetic_turret' && Number.isFinite(record?.aimHeading)) {
      const heading = record.aimHeading - (Number.isFinite(live.rot) ? live.rot : 0) + deploymentTurn;
      for (const mesh of root.children) mesh.rotation.y = -heading;
    }
    const fraction = live?.hullMax > 0 ? live.hull / live.hullMax : 1;
    const unavailable = record?.offline === true || deploying
      || (deviceId === 'kinetic_turret' && record?.ammo === 0);
    emitter.material = live?.alive === false || fraction <= 0 || unavailable
      ? kit.offline : fraction <= 0.35 || record?.heat >= 80 ? kit.damaged : kit.materials[2];
  };
  root.userData.updateRuntimeState(entity);
  return root;
}
