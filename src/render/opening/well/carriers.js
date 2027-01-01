import * as T from 'three';
import { mergeStaticChunkGeometries } from '../../arenaSets/staticDeckGeometry.js';
import { releaseMatrix } from '../cabinet/rackParts.js';
import { at, mesh } from './kit.js';

// Window film belongs to the cell. One shared sheet of the same residents
// seen in the Cabinet, recessed behind the pressure door of each drawer.
export function fillWindows(parent, fronts, people) {
  if (!fronts.size || !people) return;
  const panes = [];
  const pane = new T.PlaneGeometry(5.5, 4.3).translate(0, 2.65, .25);
  for (const matrices of fronts.values()) for (const matrix of matrices) {
    const i = panes.length;
    const slot = (i * 7 + Math.floor(i / 13)) % 16;
    const geometry = pane.clone();
    const uv = geometry.attributes.uv;
    for (let j = 0; j < 4; j++) {
      uv.setXY(j, (slot % 4 + .06 + .88 * uv.getX(j)) / 4,
        (3 - Math.floor(slot / 4) + .06 + .88 * uv.getY(j)) / 4);
    }
    const light = .12 + .83 * Math.max(0, Math.sin(i * 3.74)) ** 2;
    panes.push({ geometry, matrix, material: { color: new T.Color(0xffdbac).multiplyScalar(light) } });
  }
  mesh(parent, mergeStaticChunkGeometries(panes, true), new T.MeshBasicMaterial({ map: people, vertexColors: true }));
}

export function carriers(root, k, site) {
  const { crossing, cabin, ...parts } = k.carriers;
  for (const side of [-1, 1]) {
    const span = at(root, new T.Group(), side * 62, -10, -451);
    span.rotation.y = -side * .24;
    span.rotation.z = side * .035;
    mesh(span, crossing.geometry, crossing.material).castShadow = true;
    mesh(span, cabin.geometry, cabin.material);
  }
  const trolley = at(root, new T.Group(), 110, 4, -250);
  trolley.scale.setScalar(2.4);
  const joints = [];
  for (const [name, part] of Object.entries(parts)) {
    const jaw = mesh(trolley, part.geometry, part.material);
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
