// Stand-in casting for the opening camera and lighting pass.
import * as T from 'three';
import { layBoxOnSheet, STEEL } from '../../arenaSets/foundrySteelSheet.js';
import { buildFoundrySeatedLamp } from '../../arenaSets/foundryDeckLamps.js';
import { fillWindows } from './carriers.js';
import { storeLight } from './storedLight.js';
import { enamel } from './enamel.js';
import { at } from './kit.js';

// One draw per finish and section. Dimensions live in the instance, so
// a long rail and a drawer lip can share the same worn edge and bevel.
export function works(parent, k) {
  const batches = new Map(), fronts = new Map();
  let fitting = null, panel;
  const panels = [];
  const pose = new T.Object3D();
  const frame = new T.Matrix4();
  const pipe = new T.CylinderGeometry(.5, .5, 1, 6).rotateZ(Math.PI / 2);
  const stone = new T.IcosahedronGeometry(.5, 0);
  const lens = buildFoundrySeatedLamp();
  const bulb = new T.MeshBasicMaterial({ vertexColors: true });
  const box = new T.BoxGeometry();
  const sheets = new Map();
  let plate;
  function steel(island) {
    if (!sheets.has(island)) sheets.set(island, layBoxOnSheet(box.clone(), island, STEEL.rail));
    return sheets.get(island);
  }
  function piece(geometry, material, color, x, y, z, w, h, d, yaw = 0, tilt = 0) {
    const key = geometry.id + '/' + material.id;
    if (!batches.has(key)) batches.set(key, { geometry, material, rows: [] });
    pose.position.set(x, y, z);
    pose.rotation.set(0, yaw, tilt, 'YXZ');
    pose.scale.set(w, h, d);
    pose.updateMatrix();
    batches.get(key).rows.push([pose.matrix.clone().premultiply(frame), new T.Color(color), fitting, panel]);
  }
  return {
    fitting(id = null) { fitting = id; },
    origin(x, y, z, yaw = 0, gallery = false) {
      frame.makeRotationY(yaw).setPosition(x, y, z);
      panel = null;
      if (gallery && z > -330) {
        panel = { x, z, opacity: 1, ranges: [] };
        panels.push(panel);
      }
    },
    beam(color, x, y, z, w, h, d, yaw = 0, island = STEEL.flange, tilt = 0) {
      piece(steel(island), k.trim, color, x, y, z, w, h, d, yaw, tilt);
    },
    pipe(color, x, y, z, length, diameter, tilt = 0, yaw = 0) {
      piece(pipe, k.wall, color, x, y, z, length, diameter, diameter, yaw, tilt);
    },
    cell(front, x, y, z, sx, sy) {
      if (!fronts.has(front)) fronts.set(front, []);
      pose.position.set(x, y, z);
      pose.scale.set(sx, sy, .72);
      pose.rotation.set(-.045, Math.PI, 0, 'YXZ');
      pose.updateMatrix();
      fronts.get(front).push({ matrix: pose.matrix.clone().premultiply(frame), id: fitting, slot: -1, panel });
    },
    lamp(x, y, z, size, gain, color = 0xffce88) {
      const tint = new T.Color(color).multiplyScalar(gain);
      piece(lens, bulb, tint, x, y, z, size, size * .22, size * .4, Math.PI / 2);
      const pos = new T.Vector3(x, y, z).applyMatrix4(frame);
      k.lamps.push({ layer: 0, x: pos.x, z: pos.z, radius: size * 5, strength: gain });
    },
    number(x, y, z, n) {
      plate ??= enamel();
      const { geometry, material } = plate(n);
      piece(geometry, material, 0xffffff, x, y, z, 1, 1, 1, Math.PI);
    },
    rubble(x, y, z, r, seed) {
      piece(stone, k.rock, 0xffffff, x, y, z, r, r * .72, r * .87, seed * 3, seed);
    },
    slab(mat, color, ...args) { piece(box, mat, color, ...args); },
    finish(bake = false) {
      fillWindows(parent, fronts, k.people);
      const banks = [];
      function bank({ geometry, material }, count) {
        const m = at(parent, new T.InstancedMesh(geometry, material, count));
        m.receiveShadow = true;
        m.frustumCulled = false;
        m.instanceMatrix.setUsage(T.DynamicDrawUsage);
        return m;
      }
      for (const [front, matrices] of fronts) {
        const group = bank(front, matrices.length);
        const near = front.near && bank(front.near, matrices.length);
        group.userData.tareParts = matrices;
        banks.push({ group, near, matrices });
      }
      if (bake) {
        let last;
        const field = storeLight(parent, k, batches);
        const frustum = new T.Frustum(), vp = new T.Matrix4(), sphere = new T.Sphere(undefined, 9);
        return (site, now, camera) => {
          field(site, now);
          if (!camera) return;
          const step = Math.min(1, 5 * (now - (last ?? now)));
          last = now;
          for (const bank of panels) {
            const p = site.pilot.pos;
            const blocked = Math.abs(bank.x-p.x) < 45 && bank.z > p.z-12 && bank.z < camera.position.z+24;
            const next = T.MathUtils.clamp(bank.opacity + (blocked ? -step : step), 0, 1);
            if (next === bank.opacity) continue;
            bank.opacity = next;
            for (const { rgba, first, count } of bank.ranges) {
              for (let i = first; i < first+count; i++) rgba.setW(i, next);
              rgba.addUpdateRange(first*4, count*4);
              rgba.needsUpdate = true;
            }
          }
          frustum.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
          for (const { group, near, matrices } of banks) {
            if (near) near.count = 0;
            group.count = 0;
            for (const part of matrices) {
              if (part.gone || part.panel?.opacity < .5) { part.slot = -1; continue; }
              sphere.center.setFromMatrixPosition(part.matrix);
              part.close = !!near && camera.position.distanceToSquared(sphere.center) < 1600;
              const draw = part.close ? near : group;
              part.slot = frustum.intersectsSphere(sphere) ? draw.count++ : -1;
              if (part.slot >= 0) draw.setMatrixAt(part.slot, part.matrix);
            }
            if (near) {
              near.visible = near.count > 0;
              if (near.visible) near.instanceMatrix.needsUpdate = true;
            }
            group.visible = group.count > 0;
            group.instanceMatrix.needsUpdate = true;
          }
        };
      }
      for (const { geometry, material, rows } of batches.values()) {
        const group = at(parent, new T.InstancedMesh(geometry, material, rows.length));
        group.userData.tareParts = rows.flatMap(([matrix, , id], slot) => id ? [{ id, matrix, slot }] : []);
        group.castShadow = group.receiveShadow = !material.isMeshBasicMaterial;
        for (let i = 0; i < rows.length; i++) {
          group.setMatrixAt(i, rows[i][0]);
          group.setColorAt(i, rows[i][1]);
        }
      }
      batches.clear();
    },
  };
}
