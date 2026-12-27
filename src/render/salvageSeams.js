import { Matrix4, Vector3 } from 'three';
import { SALVAGE_LAMP_TEARS } from './salvageLamp.js';
import { matchesPresentedOwner } from './worldObjectPicking.js';

const mounts = new WeakMap();
const toHull = new Matrix4(), leafToHull = new Matrix4(), sample = new Vector3();
const directions = Array.from({ length: SALVAGE_LAMP_TEARS }, (_, i) => {
  const a = Math.PI * 2 * i / SALVAGE_LAMP_TEARS;
  return new Vector3(Math.cos(a), i % 2 ? .93 : -.23, Math.sin(a));
});

// Only the paths to the winning vertices matter. Cache shared parents once,
// in parent-first order, without claiming the renderer's matrix dirty flags.
function bind(nodes, node) {
  if (!node) return null;
  if (nodes.has(node)) return nodes.get(node);
  const parent = bind(nodes, node.parent);
  const link = { node, parent, world: new Matrix4(), visible: true };
  nodes.set(node, link);
  return link;
}

// Finding the torn lips is a one-time job per admitted model. Probe
// distributed vertices, never the full surface or the collision radius.
// Preserve the winning local anchors through drift, bank and camera lift.
function fit(root, hull, state) {
  const record = { hull, state, shape: hull.children.length, points: [] };
  const owners = [];
  const best = directions.map(() => -Infinity);
  root.updateWorldMatrix(true, true, true);
  toHull.copy(root.matrixWorld).invert();
  // A packaged ship can have a dedicated fracture face. Give two opposing
  // welds to that metal even if the shell used up the ordinary sample budget.
  const candidates = [];
  let cut = null, remaining = 288;
  hull.traverseVisible(node => {
    if (!node.isMesh || node.isInstancedMesh || node.material?.transparent || node.material?.visible === false
        || node.material?.colorWrite === false || node.userData?.authoredResolvingMarker
        || node.name === 'AuthoredResolvingStandIn'
        || node.userData?.spacefaceSocket || node.userData?.resolvingMarker === true) return;
    const p = node.geometry?.attributes?.position;
    if (!p?.count || p.itemSize < 3) return;
    if (!cut && node.material?.userData?.hulkCut) cut = node;
    else if (remaining > 0) {
      candidates.push(node);
      remaining -= Math.min(p.count, 72);
    }
  });
  if (cut) candidates.unshift(cut);
  remaining = 288;
  for (const node of candidates) {
    if (!remaining) break;
    const p = node.geometry.attributes.position;
    leafToHull.multiplyMatrices(toHull, node.matrixWorld);
    const n = Math.min(remaining, p.count, 72);
    remaining -= n;
    for (let j = 0; j < n; j++) {
      sample.fromBufferAttribute(p, Math.floor((j + .5) * p.count / n)).applyMatrix4(leafToHull);
      for (let i = 0; i < best.length; i++) {
        if (cut && node !== cut && (i === 1 || i === 4)) continue;
        const score = sample.dot(directions[i]);
        if (!(score > best[i])) continue;
        best[i] = score;
        owners[i] = node;
        (record.points[i] ||= new Vector3()).copy(sample);
      }
    }
  }
  const nodes = new Map();
  for (let i = 0; i < owners.length; i++) {
    const owner = owners[i];
    const link = bind(nodes, owner);
    // Map from the original hull frame into the winning plate. The plate's
    // current pose carries the full weld and spark path, not just its centre.
    link.toPlate ??= new Matrix4().copy(owner.matrixWorld).invert().multiply(root.matrixWorld);
    link.frame ??= new Matrix4();
    link.geometry = owner.geometry;
    const point = record.points[i];
    point.mount = link;
    point.angle = Math.atan2(point.z, point.x);
  }
  record.links = Array.from(nodes.values());
  mounts.set(root, record);
  return record;
}

// The scratch lives with the view. Three world coordinates already include
// the frame origin. An unavailable authoring boundary must not throw
// free-floating sparks into a player's approach.
export function salvageSeams(root, budget = null) {
  if (!root?.isObject3D) return null;
  if (!root.visible || root.userData.pipelinesPending) return false;
  const hull = root.userData.hull || root;
  for (let node = hull; node !== root; node = node.parent) {
    if (!node || node.visible === false) return false;
  }
  const state = root.userData.authoredAssetState;
  let record = mounts.get(root);
  if (!record || record.hull !== hull || record.state !== state || record.shape !== hull.children.length) {
    if (budget) {
      if (!budget.remaining) return false;
      budget.remaining--;
    }
    record = fit(root, hull, state);
  }
  let live = false;
  for (const link of record.links) {
    const { node, parent, world } = link;
    if (node.parent !== (parent?.node ?? null) || (link.geometry && node.geometry !== link.geometry)) {
      mounts.delete(root);
      return salvageSeams(root, budget);
    }
    link.visible = node.visible && parent?.visible !== false && node.material?.visible !== false;
    if (!link.visible) continue;
    if (!node.matrixWorldAutoUpdate) world.copy(node.matrixWorld);
    else {
      if (node.matrixAutoUpdate) world.compose(node.position, node.quaternion, node.scale);
      else world.copy(node.matrix);
      if (parent) world.premultiply(parent.world);
    }
    if (link.frame) {
      link.frame.multiplyMatrices(world, link.toPlate);
      live = true;
    }
  }
  return live ? record.points : false;
}

// Reuse the work lamp's six torn lips. The winning plate carries the
// outlet AND its exhaust axis. Only the position crosses the frame origin.
export function wreckMountRoot(state, wreck) {
  const meshes = state.render?.meshes;
  const root = meshes ? meshes.get(wreck.id) : wreck.view?.root;
  if (!root?.isObject3D) return meshes ? false : null;
  return root.visible && !root.userData.pipelinesPending && matchesPresentedOwner(root, wreck) ? root : false;
}

const outlet = new Vector3(), axis = new Vector3();
export function wreckOutlet(state, wreck, angle, membrane, budget = null, preferCut = true) {
  const root = wreckMountRoot(state, wreck);
  if (!root) return root;
  const points = salvageSeams(root, budget);
  if (!points) return false;
  let lip, best = -Infinity;
  for (const point of points) {
    if (!point?.mount.visible) continue;
    const score = Math.cos(point.angle - angle) + (preferCut && point.mount.node.material?.userData?.hulkCut ? 3 : 0);
    if (score > best) { lip = point; best = score; }
  }
  if (!lip) return false;
  outlet.copy(lip).applyMatrix4(lip.mount.frame);
  axis.copy(lip).transformDirection(lip.mount.frame);
  if (membrane) membrane.toGlobal(outlet, outlet);
  outlet.dx = axis.x; outlet.dy = axis.y; outlet.dz = axis.z;
  return outlet;
}
