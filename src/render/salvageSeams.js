import { Matrix4, Vector3 } from 'three';
import { SALVAGE_LAMP_TEARS } from './salvageLamp.js';

const mounts = new WeakMap();
const toHull = new Matrix4(), leafToHull = new Matrix4(), sample = new Vector3();
const directions = Array.from({ length: SALVAGE_LAMP_TEARS }, (_, i) => {
  const a = Math.PI * 2 * i / SALVAGE_LAMP_TEARS;
  return new Vector3(Math.cos(a), i % 2 ? .93 : -.23, Math.sin(a));
});

// Finding the torn lips is a one-time job per admitted model. Probe
// distributed vertices, never the full surface or the collision radius.
// Preserve the winning local anchors through drift, bank and camera lift.
function fit(root, hull, state) {
  const record = { hull, state, shape: hull.children.length, points: [], local: [] };
  const best = directions.map(() => -Infinity);
  root.updateWorldMatrix(true, true);
  toHull.copy(root.matrixWorld).invert();
  let remaining = 288;
  hull.traverse(node => {
    if (!node.isMesh || node.isInstancedMesh || remaining <= 0 || node.material?.transparent
        || node.userData?.spacefaceSocket || node.userData?.resolvingMarker === true) return;
    const p = node.geometry?.attributes?.position;
    if (!p?.count || p.itemSize < 3) return;
    leafToHull.multiplyMatrices(toHull, node.matrixWorld);
    const n = Math.min(remaining, p.count, 72);
    remaining -= n;
    for (let j = 0; j < n; j++) {
      sample.fromBufferAttribute(p, Math.floor((j + .5) * p.count / n)).applyMatrix4(leafToHull);
      for (let i = 0; i < best.length; i++) {
        const score = sample.dot(directions[i]);
        if (!(score > best[i])) continue;
        best[i] = score;
        (record.local[i] ||= new Vector3()).copy(sample);
      }
    }
  });
  record.points = record.local.map(() => new Vector3());
  mounts.set(root, record);
  return record;
}

// The scratch lives with the view. Three world coordinates already include
// the frame origin. An unavailable authoring boundary must not throw
// free-floating sparks into a player's approach.
export function salvageSeams(root) {
  if (!root?.isObject3D) return null;
  if (!root.visible || root.userData.pipelinesPending) return false;
  const hull = root.userData.hull || root;
  if (hull.visible === false) return false;
  const state = root.userData.authoredAssetState;
  let record = mounts.get(root);
  if (!record || record.hull !== hull || record.state !== state || record.shape !== hull.children.length) {
    record = fit(root, hull, state);
  }
  const { points, local } = record;
  if (!points.length) return false;
  root.updateWorldMatrix(true, false);
  for (let i = 0; i < points.length; i++) points[i].copy(local[i]).applyMatrix4(root.matrixWorld);
  return points;
}
