import * as T from 'three';
import { mergeStaticChunkGeometries } from '../../arenaSets/staticDeckGeometry.js';
import { releaseMatrix } from '../cabinet/rackParts.js';
import { at, mesh } from './kit.js';

// A permutation keeps exactly 67 of 200 rooms lit. Each lamp has its own
// mix of aged sodium and replacement filament.
export function roomLamp(n) {
  const rank = (n * 83 + 19) % 200;
  return rank < 67 ? new T.Color(1, .34 + rank * .008, .09 + rank * .007) : null;
}

// Window film belongs to the cell. One shared sheet of the same residents
// seen in the Cabinet, recessed behind the pressure door of each drawer.
export function fillWindows(parent, fronts, people) {
  if (!fronts.size || !people) return;
  const panes = [];
  const pane = new T.PlaneGeometry(5.5, 4.3).translate(0, 2.65, .25);
  for (const matrices of fronts.values()) for (const { matrix, id, panel } of matrices) {
    const i = panes.length;
    const slot = (i * 7 + Math.floor(i / 13)) % 16;
    const geometry = pane.clone();
    const uv = geometry.attributes.uv;
    for (let j = 0; j < 4; j++) {
      uv.setXY(j, (slot % 4 + .06 + .88 * uv.getX(j)) / 4,
        (3 - Math.floor(slot / 4) + .06 + .88 * uv.getY(j)) / 4);
    }
    const lamp = roomLamp(Number(id.split('/')[1]));
    const color = lamp ? lamp.multiplyScalar(1.55 + Math.sin(i * 3.74) * .45) : new T.Color(.055, .033, .022);
    panes.push({ panel, id: id.replace('/door', '/glass'), geometry, matrix, material: { color } });
  }
  const windows = mesh(parent, mergeStaticChunkGeometries(panes, true), new T.MeshBasicMaterial({ map: people, vertexColors: true }));
  const rgb = windows.geometry.attributes.color;
  const rgba = new T.BufferAttribute(new Float32Array(rgb.count*4), 4);
  for (let i=0; i<rgb.count; i++) rgba.setXYZW(i, rgb.getX(i), rgb.getY(i), rgb.getZ(i), 1);
  windows.geometry.setAttribute('color', rgba);
  windows.material.alphaHash = true;
  panes.forEach(({ panel }, i) => panel?.ranges.push({ rgba, first: i*4, count: 4 }));
  windows.userData.tareParts = panes.map(({ id, matrix }, i) => ({ id, matrix, first: i * 6, count: 6 }));
}

export function carriers(root, k, site) {
  const { crossing, cabin, ...parts } = k.carriers;
  for (const side of [-1, 1]) {
    const span = at(root, new T.Group(), side * 62, -10, -451);
    span.rotation.y = -side * .24;
    span.rotation.z = side * .035;
    const girder = mesh(span, crossing.geometry, crossing.material);
    girder.castShadow = true;
    girder.userData.tarePart = 'crossing/' + side + '/girder';
    mesh(span, cabin.geometry, cabin.material).userData.tarePart = 'crossing/' + side + '/cabin';
  }
  const trolley = at(root, new T.Group(), 110, 4, -250);
  trolley.scale.setScalar(2.4);
  const joints = [];
  for (const [name, part] of Object.entries(parts)) {
    const jaw = mesh(trolley, part.geometry, part.material);
    jaw.userData.tarePart = 'carrier/' + name;
    jaw.castShadow = true;
    if (name === 'rail' || name === 'rack' || name === 'cage') continue;
    jaw.matrixAutoUpdate = false;
    joints.push([jaw, name]);
  }
  let release = 0;
  return dt => {
    const open = site.craneDown || site.pot.thrown || site.pot.sunk;
    if (!open) trolley.position.x = site.pot.pos.x;
    release = T.MathUtils.damp(release, open ? 1 : 0, 12, dt);
    for (const [jaw, name] of joints) {
      releaseMatrix(jaw.matrix, name, release);
      jaw.matrixWorldNeedsUpdate = true;
    }
  };
}
