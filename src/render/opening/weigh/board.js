import * as T from 'three';
import { at } from '../well/kit.js';
import { punches } from './type.js';
import { lights } from './stock.js';

const format = value => value == null ? '' : value.toFixed(1);
function message(s) {
  const count = s?.count ?? 613;
  const rows = [['ROLL', '612'], ['COUNT', count], count === 613 ? ['OVER', 1] : ['CORRECT', ''],
    ['GROSS', s ? format(s.gross) : '1.9'], ['TARE', s ? format(s.tare) : '1.9'], ['NET', s ? format(s.net) : '0.0']];
  return rows.map(([label, n]) => label.padEnd(8) + String(n).padStart(3) + ' ').join('');
}

export function ledger(hall, cast) {
  const board = at(hall, new T.Group(), 0, 4.62, -1018);
  board.rotation.y = Math.PI;
  cast.place(board, 'counter', 0, 0, 0, 0);
  lights(board, 0xffbb6c, [[0, 2.22, 1.16, 15.9, .115, .24]]);
  const ink = punches(board, 1800, 0xded1af);
  const tin = new T.MeshStandardMaterial({ color: 0xffffff, roughness: .64, metalness: .29 });
  const leaves = at(board, new T.InstancedMesh(new T.BoxGeometry(.642, .574, .046), tin, 216));
  // The first rehearsal may be behind the board. Warm the instance-colour variant too.
  leaves.setColorAt(0, new T.Color());
  leaves.boundingSphere = new T.Sphere(new T.Vector3(0, 0, .7), 9);
  const pivot = new T.Object3D(), centre = new T.Matrix4(), color = new T.Color();
  const cells = Array.from({ length: 72 }, () => ({ old: ' ', next: ' ', start: -1 }));
  let previous = '', busy = false;
  function half(i, letter, side, turn, shade) {
    const col = i % 12;
    pivot.position.set((i < 36 ? -4.27 : 4.27) + (col - 5.5) * .687, (1 - Math.floor(i / 12) % 3) * 1.28, .713);
    pivot.rotation.x = turn;
    pivot.updateMatrix();
    centre.makeTranslation(0, side * .31, turn ? .031 : 0).premultiply(pivot.matrix);
    leaves.setMatrixAt(leaves.count, centre);
    color.setHex(col >= 8 ? 0x473621 : 0x222320).multiplyScalar(shade);
    leaves.setColorAt(leaves.count++, color);
    ink.stamp(letter, 0, 0, turn ? .071 : .043, .597, .98, pivot.matrix, side);
  }
  return (s, now, lift) => {
    board.position.y = 4.62 + lift;
    board.visible = lift < 5.4;
    if (!board.visible) return;
    const next = message(s);
    if (!busy && previous === next) return;
    busy = false;
    ink.reset();
    leaves.count = 0;
    cells.forEach((cell, i) => {
      if (cell.next !== next[i]) {
        cell.old = previous ? cell.next : next[i];
        cell.next = next[i];
        cell.start = previous ? now + (i % 12) * .012 : now - 1;
      }
      const t = T.MathUtils.clamp((now - cell.start) / .235, 0, 1);
      const theta = Math.PI * t * t;
      half(i, t === 0 ? cell.old : cell.next, 1, 0, 1);
      half(i, t < 1 ? cell.old : cell.next, -1, 0, .85 - .79 * Math.sin(theta));
      if (t < 1) {
        busy = true;
        if (!t) return;
        if (theta < Math.PI / 2) half(i, cell.old, 1, theta, .96);
        else half(i, cell.next, -1, theta - Math.PI, .9);
      }
    });
    ink.finish();
    leaves.instanceMatrix.needsUpdate = leaves.instanceColor.needsUpdate = true;
    previous = next;
  };
}
