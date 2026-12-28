import * as THREE from 'three';
import { buildGunModels } from './gunModels.js';
import { gunSteelMaterial, gunLensMaterial } from './fittedGuns.js';
import { mergeCompatibleGeometries } from './geometryMerge.js';
import { fieldGun } from './swarmFieldGun.js';
import { Surface } from './machinedSurface.js';
import { getGeometry } from './visualResources.js';

// Only these authored offers own a counter display. Leave explicitly placed
// dual turrets and future offers on their normal package boundary.
const MODELS = Object.freeze({
  wpn_autocannon_s: 'rotary',
  wpn_concussion_cannon_s: 'concussion',
  wpn_pulse_laser_m: 'pulse',
  wpn_railgun_m: 'rail',
  wpn_inertial_shunt_s: 'projector',
  wpn_beam_laser_m: 'beam',
});

export function floorGunModel(entity) {
  const data = entity?.data;
  if (entity?.type !== 'pickup' || data?.kind !== 'swarm_floor_pad'
      || data.packagedPropFile !== 'weapons/weapon_turret_dual.glb') return null;
  const pad = data.swarmFloorPad;
  return pad?.kind === 'wall_gun' && Object.hasOwn(MODELS, pad.defId) ? MODELS[pad.defId] : null;
}

const IRON = 0x364957, GREASE = 0x10171e, EDGE = 0xa3b3b0, PAINT = 0xf3a32c;

// Removable guns sit on two skids. The installation has its own bearing.
function shopGun(family) {
  const steel = new Surface(), glass = new Surface();
  const deck = -.235;
  const gun = buildGunModels([{
    family, tip: [1, 0, 0], slotIndex: 0, forward: [1, 0], length: 1, width: 1.17,
    lift: 0, inset: 0, deck,
  }], null);
  // Chamfered sled with a worn metal arris and shaded underside. The crown
  // and the underside have opposite winding in the XZ plane.
  function block(x, z, length, width, y, height, paint) {
    const a = length / 2, b = width / 2, c = Math.min(.034, b * .38);
    const rim = [[-a, b-c], [-a+c,b], [a-c,b], [a,b-c], [a,-b+c], [a-c,-b], [-a+c,-b], [-a,-b+c]];
    const top = rim.map(([u,v]) => [x+u, y, z+v]);
    const foot = rim.map(([u,v]) => [x+u, y-height, z+v]);
    const bevel = rim.map(([u,v]) => [x+u*.973, y+.009, z+v*.9]);
    steel.face(foot.slice().reverse(), GREASE);
    for (let i=0; i<8; i++) {
      const j = (i+1)%8;
      steel.face([foot[i],foot[j],top[j],top[i]], IRON, 1, [.21,.21,.9,.9]);
      steel.face([top[i],top[j],bevel[j],bevel[i]], i%2 ? EDGE : paint, .84);
    }
    steel.face(bevel, paint, 1, [.7,.95,.8,1,.72,.87,1,.67]);
  }
  // Steel crossbar and paired locks with open sight lines through to the
  // bearing. Amber witness marks wrap over the end facing the chase camera.
  block(.177, 0, .28, .65, deck, .062, IRON);
  for (const side of [-1,1]) {
    const z = side * .316;
    block(.18, z, .598, .133, deck+.079, .149, IRON);
    const y = deck+.092;
    for (const x of [-.068, .327]) {
      steel.face([[x,y,z-.052],[x+.041,y,z+.052],[x+.1,y,z+.052],[x+.059,y,z-.052]], PAINT);
    }
    block(.171, z, .209, .12, y+.031, .062, GREASE);
    glass.face([[.097,y+.042,z-.028],[.097,y+.042,z+.028],
      [.245,y+.042,z+.028],[.245,y+.042,z-.028]], 0xffb328, 1.32);
    glass.face([[-.121,y-.079,z-.038],[-.121,y-.079,z+.038],
      [-.121,y-.035,z+.038],[-.121,y-.035,z-.038]], 0xffb328);
  }
  return [steel, glass].map((surface,i) => {
    const frame = surface.geometry(i === 0);
    gun[i].deleteAttribute('sfGunJoint'); // no recoil on the counter
    const merged = mergeCompatibleGeometries([gun[i], frame]);
    frame.dispose();
    gun[i].dispose();
    // The pad's overhead work light is much closer than the pilot key.
    if (!i) {
      const rgb = merged.attributes.color.array;
      for (let k=0; k<rgb.length; k++) rgb[k] *= .52;
    }
    merged.userData.spacefaceSharedAsset = true;
    merged.computeBoundingBox();
    return merged;
  });
}

export function buildFloorGun(entity, family) {
  const root = new THREE.Group();
  root.name = 'SwarmShopGun_' + family;
  root.userData.kind = root.userData.interactionKind = 'pickup';
  root.userData.visualLanguage = 'swarm-shop-gun';
  const fixed = family === 'rotary' ? fieldGun() : null;
  let built;
  const bounds = new THREE.Box3();
  for (let i=0; i<2; i++) {
    const geometry = fixed ? (i ? fixed.glass : fixed.steel)
      : getGeometry('shop:gun:' + family + ':' + i, () => (built ??= shopGun(family))[i]);
    bounds.union(geometry.boundingBox);
    const material = fixed ? (i ? fixed.idle : fixed.metal) : (i ? gunLensMaterial : gunSteelMaterial);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = i ? 'ShopGunLenses' : 'ShopGunSteel';
    mesh.castShadow = mesh.receiveShadow = !i;
    root.add(mesh);
  }
  const scale = 2 * (entity.data.packagedPropRadius || entity.radius || 12) / (bounds.max.x - bounds.min.x);
  const offset = bounds.getCenter(new THREE.Vector3()).multiplyScalar(-scale);
  for (const mesh of root.children) {
    mesh.position.copy(offset);
    mesh.scale.setScalar(scale);
  }
  if (fixed) {
    const lens = root.children[1];
    root.userData.updateRuntimeState = (live, now = 0) => {
      lens.material = live?.data?.swarmFloorPad?.armedUntil > now ? fixed.live : fixed.idle;
    };
    root.userData.updateRuntimeState(entity);
  }
  return root;
}
