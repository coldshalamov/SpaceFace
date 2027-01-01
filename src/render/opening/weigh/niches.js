import * as T from 'three';
import { punches } from './type.js';

// One casting with six workbench origins on a seven metre grid. Keep the
// original vertex order so each item retains its own release range.
export function furnish(road, cast, stone, bays) {
  const kit = cast.place(road, 'shelters', 0, 0, 0, 0);
  kit.material = stone;
  kit.geometry = kit.geometry.clone();
  const { position, normal } = kit.geometry.attributes;
  const point = new T.Vector3(), n = new T.Vector3();
  const frames = bays.map(([x,y,z,turn]) => new T.Matrix4().makeRotationY(turn).setPosition(x,y,z));
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i);
    const row = point.y > 0 ? 0 : 1, col = Math.round(point.x / 7);
    const frame = frames[3 * row + col + 1];
    point.x -= col * 7;
    point.y -= row ? -3.5 : 3.5;
    point.applyMatrix4(frame);
    n.fromBufferAttribute(normal, i).transformDirection(frame);
    position.setXYZ(i, point.x, point.y, point.z);
    normal.setXYZ(i, n.x, n.y, n.z);
  }
  const stencil = punches(road, 40, 0x31190e);
  stencil.stamp('571', 0, -.12, 1.85, .98, .43, frames[5]);
  stencil.finish();
}

export function gallery(box, x, z, s, wet) {
  // A service drift, blocked several metres in by a ribbed bulkhead.
  const edge = x + s * 29;
  for (const sign of [-1, 1]) {
    box(4, edge, -.14, z + 3.12 * sign, 14, 7.2, 1.3);
    box(0, edge, -.14 + 3.53 * sign, z, 14, .24, 5.2);
    for (let k = 0; k < 4; k++) {
      box(0, x + s * (22 + k * 3), -.15, z + 2.44 * sign, .46, 6.8, .43);
    }
    box(1, edge, -3.16, z + 1.33 * sign, 14, .23, .22);
  }
  box(3, x + s * 35, 0, z, .33, 7.2, 5);
  for (let k = 0; k < 13; k++) box(1, x + s * 34.77, -3 + .5 * k, z, .18, .08, 4.97);
  if (wet) box(1, edge, -2.93, z, 14, .06, 5);
}

