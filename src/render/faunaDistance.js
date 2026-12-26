// The outer Ceres colonies can fill hundreds of submissions along a single
// scanline. Small contacts keep volume, species markings and the living light.
// They share only geometry. Every finish belongs to the detailed animal.
import * as THREE from 'three';
import { buildLoftedLobeData, mergePartsGeometry } from './faunaOpenGeometry.js';
import { mergeCompatibleGeometries } from './geometryMerge.js';
import { buildFaunaMesh } from './faunaVisuals.js';

const cache = new Map();
const lobe = (points, rings = 2, sides = 4) =>
  buildLoftedLobeData(points, { rings, sides, folds: 3, depth: 0.08 });
const tissue = (...parts) => mergePartsGeometry(parts);

function join(...parts) {
  const geometry = mergeCompatibleGeometries(parts);
  for (const part of parts) part.dispose();
  return geometry;
}

function lens(x, y, z, rx, ry, rz) {
  return new THREE.SphereGeometry(1, 8, 4).scale(rx, ry, rz).translate(x, y, z);
}

function mite() {
  const limbs = [];
  for (const s of [-1, 1]) {
    for (const z of [-1, 0, 1]) {
      limbs.push(lobe([[s * 1.45, 0, z, .42, .31], [s * 4, .58, z * 2, .36, .28],
        [s * (z ? 5.3 : 5.9), -.65, z * 3.2, .16, .15]]));
    }
    limbs.push(lobe([[s, 0, 1.5, .58, .39], [s * 2, .17, 3.4, .45, .31], [s * .7, 0, 5, .22, .2]]));
  }
  return [
    ['sm_body', tissue(lobe([[0, .6, -5, .55, .38], [0, .2, -2, 2.55, .94],
      [0, 0, 0, 1.65, .65], [0, .15, 1.4, 2.3, .95], [0, .1, 2.55, 1, .38]], 5, 7), ...limbs)],
    ['sm_eye', lens(0, .7, 2.08, 1.06, .35, .6)],
  ];
}

function worm() {
  const plates = [[], []];
  for (let i = 0; i < 6; i++) {
    const z = -i * 2.2, x = 5.8 - .44 * i, y = (i % 2) * .5 - .3;
    plates[i % 2].push(lobe([[0, y, z - 4.6, .71 * x, 1.3], [0, y, z - 2, x, 1.6],
      [0, y, z + 1, .84 * x, .95]], 3, 6));
  }
  plates[1].push(lobe([[0, 0, -2, 4.7, 1.25], [0, .5, 3, 7.15, 2],
    [0, .1, 7, 5.1, 1.6], [0, .2, 9.4, 3, 1.1]], 4, 8));
  return [[0, tissue(...plates[0])], [1, tissue(...plates[1])]];
}

function crab() {
  const legs = [];
  for (const s of [-1, 1]) for (const z of [-1, 0, 1]) {
    legs.push(lobe([[5 * s, -.4, z * 3.1, .88, .67], [8.6 * s, .4, z * 5.4, .67, .57],
      [(z ? 9.4 : 12) * s, -2, z * 8.1 + 1, .23, .18]]));
  }
  return [
    ['ac_body', tissue(lobe([[0, .2, -6.5, 4, 1], [0, .4, 0, 9.5, 2.2],
      [0, 0, 6.9, 5.5, 1.47]], 5, 10), ...legs)],
    ['ac_plate', join(lens(-2, 2.2, -1, 4.5, 1.4, 3.4), lens(2, 2.6, .6, 4.25, 1.9, 3.45))],
  ];
}

function lung() {
  // Leave a deep opening above the spore bladder, even at a grazing angle.
  const lip = [[4, -4], [7, 3], [10, 8], [14, 5], [19, -.2], [23, -5], [16, -9], [4, -4]];
  const mound = new THREE.LatheGeometry(lip.reverse().map(([r, y]) => new THREE.Vector2(r, y)), 14);
  mound.scale(1.22, 1.06, .83);
  return [['sl_mound', mound], ['sl_core', lens(0, .45, 0, 4.6, 2.65, 3.35)]];
}

function holdfast() {
  const grips = [], hoops = [];
  for (let i = 0; i < 6; i++) {
    grips.push(new THREE.CylinderGeometry(.33, .86, 25.6, 4)
      .rotateZ(Math.PI / 2).translate(27.2, 0, 0).rotateY(-i * Math.PI / 3 - .35));
  }
  for (const tilt of [-.5, .5]) {
    hoops.push(new THREE.TorusGeometry(13.76, 1.25, 4, 12).rotateY(tilt * .6).rotateX(Math.PI / 2 + tilt));
  }
  return [
    ['dk_knot', join(lens(0, 0, 0, 16, 10.56, 16), ...grips)],
    ['dk_core', join(lens(0, 8.32, 0, 5.76, 4.8, 5.76), ...hoops)],
  ];
}

function kelp() {
  const blades = [-1, 1].map(s => lobe([[-7.6, 1.4, s * 9.8, .26, .14],
    [-2.2, 1.35, s * 3.65, .99, .23], [3.6, 1.32, -s * 2.8, .42, .14]]));
  return [
    ['dk_link', join(lens(0, 0, 0, 10.12, 1.74, 5.04), tissue(...blades))],
    ['dk_node', join(lens(0, 0, 0, 2.1, 2.1, 2.1),
      new THREE.TorusGeometry(1, .11, 4, 10).rotateY(Math.PI / 2).scale(5.46, 3.64, 5.46))],
  ];
}

// Radius of the main visible form in world units (the thin holdfast grips
// extend farther). The detail switch measures the projected diameter.
const shapes = new Map([
  ['suture_mite', [6.4, mite]], ['casket_worm', [14, worm]], ['archive_crab', [12.6, crab]],
  ['stone_lung', [29, lung]], ['drift_kelp', [11, kelp]], ['kelp_root', [16, holdfast]],
]);

function borrowed(geometry, source) {
  const mesh = new THREE.Mesh(geometry, source.material);
  mesh.name = (source.name || 'cw_plate') + '_distant';
  mesh.userData.borrowedGeometryMaterial = true;
  return mesh;
}

// Motion callbacks can sleep while a colony is distant. Use Three's camera
// traversal so a fast approach or a cut restores the detailed body immediately.
export function buildFlightFaunaMesh(entity, canvas) {
  const detail = buildFaunaMesh(entity);
  if (!detail) return null;
  const data = detail.userData, link = data.kelpLink;
  const id = data.speciesId === 'drift_kelp' && !link ? 'kelp_root' : data.speciesId;
  const spec = shapes.get(id);
  if (!spec) return detail;
  const [radius, make] = spec;
  if (!cache.has(id)) {
    const parts = make();
    for (const [, geometry] of parts) geometry.userData.spacefaceSharedAsset = true;
    cache.set(id, parts);
  }
  const distant = new THREE.Group();
  const facing = link ? new THREE.Group() : distant;
  for (const [key, geometry] of cache.get(id)) {
    const source = typeof key === 'number' ? detail.children[key] : detail.getObjectByName(key);
    facing.add(borrowed(geometry, source));
  }
  const cord = link && borrowed(link.cord.geometry, link.cord);
  if (link) {
    cord.quaternion.copy(link.cord.quaternion);
    facing.add(cord);
    distant.add(facing);
  }
  const root = new THREE.LOD();
  root.name = detail.name;
  detail.name = 'Fauna_detail';
  distant.name = 'Fauna_distant';
  distant.visible = false;
  root.addLevel(detail, 0);
  root.addLevel(distant, radius * 42);
  const move = data.updateAuthoredMotion;
  let pinned = false;
  root.userData = { ...data, updateAuthoredMotion(live, now, a11y, state) {
    move(live, now, a11y, state);
    root.userData.faunaMotionRead = data.faunaMotionRead;
    root.userData.faunaDriveState = data.faunaDriveState;
    const pilot = state?.player;
    pinned = live?.id != null && (pilot?.targetId === live.id || pilot?.tether?.targetId === live.id);
    distant.scale.copy(detail.scale);
    distant.quaternion.copy(detail.quaternion);
    if (link) {
      facing.position.copy(link.facing.position);
      facing.quaternion.copy(link.facing.quaternion);
      facing.scale.copy(link.facing.scale);
      cord.visible = link.cord.scale.y > 0;
      cord.scale.copy(link.cord.scale);
      cord.position.copy(link.cord.position);
    }
  } };
  root.userData.updateAuthoredMotion(entity, 0, {}, null);
  root.update = camera => {
    if (!camera?.isPerspectiveCamera) return;
    const w = root.matrixWorld.elements, view = camera.matrixWorldInverse.elements;
    const depth = -(view[2] * w[12] + view[6] * w[13] + view[10] * w[14] + view[14]);
    const diameter = radius * (canvas?.height || 720) * Math.abs(camera.projectionMatrix.elements[5]);
    const small = !pinned && depth > radius + camera.near
      && diameter < (distant.visible ? 46 : 32) * (depth - radius);
    if (small === distant.visible && detail.visible !== small) return;
    detail.visible = !small;
    distant.visible = small;
    root._currentLevel = small ? 1 : 0;
  };
  return root;
}
