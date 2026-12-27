// Ceres wreck. Reach coordinates are in the shipwright's metres, centred
// on the physical site. The flight prism runs the length of the hull at
// z = -92..16, y = -35..39. The pressure walls and keel stay in the scene.
import { BufferAttribute, BufferGeometry, Matrix4, Quaternion, Vector3 } from 'three';
import { registerPackageGeometryView } from './packageCpuDetach.js';

// A triangle can span the whole opening without a single vertex in it.
// Keep a bit for each clipping plane and combine all three corners. The
// wider, taller cut takes the bridge clock and the bows of its guy wires.
const ROOF = 1, PORT = 2, STARBOARD = 4;
function* classifyVertices(position, transform) {
  const flags = new Uint8Array(position.count);
  const p = new Vector3();
  for (let i = 0; i < position.count; i++) {
    if (i && i % 8192 === 0) yield;
    p.fromBufferAttribute(position, i).applyMatrix4(transform);
    const bridge = p.x > 78 && p.x < 240 && p.y > 47;
    // Overhead looks slightly north of vertical. The upper port ribs
    // otherwise still mask the ship near that wall (45 horizontal per 157 up).
    const port = p.z > -106 || p.z + 0.29 * p.y > -93;
    flags[i] = (p.y > 38 ? ROOF : 0) | (port ? PORT : 0) | (p.z < (bridge ? 53 : 25) ? STARBOARD : 0);
  }
  return flags;
}

// Partition each original material range once, retaining the exact winding.
// On the live package a bin is one indexed mesh. The composed emergency
// lamps can also arrive as a material group in a static merged mesh.
function* partition(mesh, transform) {
  const source = mesh.geometry;
  const position = source.attributes.position;
  if (!position?.count) return;
  const index = source.index?.array;
  const count = index?.length || position.count;
  const flags = yield* classifyVertices(position, transform);
  const Index = position.count < 65535 ? Uint16Array : Uint32Array;
  const ordered = new Index(count);
  const groups = Array.isArray(mesh.material) && source.groups.length ? source.groups : null;
  const ranges = groups || [{ start: 0, count, materialIndex: 0 }];
  const low = [];
  let overhead = 0;
  for (const group of ranges) {
    const end = group.start + group.count;
    let floor = group.start, roof = end;
    for (let i = group.start; i < end; i += 3) {
      if (i && i % 12288 === 0) yield;
      const a = index ? index[i] : i;
      const b = index ? index[i + 1] : i + 1;
      const c = index ? index[i + 2] : i + 2;
      const cut = (flags[a] | flags[b] | flags[c]) === (ROOF | PORT | STARBOARD);
      const at = cut ? (roof -= 3) : floor;
      ordered[at] = a;
      ordered[at + 1] = b;
      ordered[at + 2] = c;
      if (!cut) floor += 3;
    }
    overhead += end - roof;
    low.push({ ...group, count: floor - group.start });
  }
  if (!overhead) return;

  // Draw ranges belong to this mounted wreck. Geometry and material records
  // from the loader can also be in use by a preview, a replacement or Cryo.
  const view = new BufferGeometry();
  view.name = source.name;
  for (const [name, attribute] of Object.entries(source.attributes)) view.setAttribute(name, attribute);
  view.setIndex(new BufferAttribute(ordered, 1));
  view.boundingBox = source.boundingBox;
  view.boundingSphere = source.boundingSphere;
  if (groups) view.groups = groups;
  // A plain Mesh doesn't emit dispose. Register the buffer view itself as
  // the borrower's lifetime, so package rehydration knows these are aliases.
  registerPackageGeometryView(source, { geometry: view, addEventListener: view.addEventListener.bind(view) });
  if (source.userData.spacefaceSharedAsset || source.userData.spacefaceCpuDetach) {
    view.addEventListener('dispose', () => {
      // Three releases every attached buffer when a geometry is disposed.
      // The view owns only its index. Leave the shared attributes resident.
      view.attributes = {};
    });
  }
  mesh.geometry = view;
  return { view, groups, low, count: count - overhead };
}

// Only one registered callback runs in the camera tail. A prepared replacement
// may briefly coexist with the live root before publication or cancellation.
const seats = new WeakMap();
function bindToScene(root, boundary, update, geometry) {
  let scene = null;
  const ancestry = [];
  function unbind() {
    for (const ancestor of ancestry) {
      ancestor.removeEventListener('added', bind);
      ancestor.removeEventListener('removed', bind);
    }
    ancestry.length = 0;
    if (!scene) return;
    if (boundary.userData.cameraPassage === update.passage) delete boundary.userData.cameraPassage;
    const owners = seats.get(scene);
    owners.splice(owners.indexOf(update), 1);
    if (owners.length) scene.userData.updateVigilCutaway = owners.at(-1);
    else {
      seats.delete(scene);
      delete scene.userData.updateVigilCutaway;
    }
    scene = null;
    update(null, null);
  }
  function bind() {
    unbind();
    let published = false;
    for (let node = root; node; node = node.parent) {
      if (node === boundary) published = true;
      if (node.isScene) {
        if (published) {
          scene = node;
          if (!seats.has(scene)) seats.set(scene, []);
          seats.get(scene).push(update);
          scene.userData.updateVigilCutaway = update;
          boundary.userData.cameraPassage = update.passage;
        }
        break;
      }
      ancestry.push(node);
      node.addEventListener('added', bind);
      node.addEventListener('removed', bind);
    }
  }
  geometry.addEventListener('dispose', unbind);
  bind();
}

/** Called while the authored-place assembly owns its CPU read lease. */
export function* installVigilCutawaySteps(root, boundary, scale) {
  if (!boundary || !(scale > 0)) return;
  const bins = [];
  const markers = [];
  const invScale = 1 / scale;
  const stack = [[root, new Matrix4().makeScale(invScale, invScale, invScale)]];
  while (stack.length) {
    const [node, parent] = stack.pop();
    if (node.matrixAutoUpdate) node.updateMatrix();
    const transform = new Matrix4().multiplyMatrices(parent, node.matrix);
    if (node.userData.worldSitePresentationFixtureId) {
      if (node.userData.worldSitePresentationFixtureId === 'marker_status') markers.push(node);
      continue;
    }
    if (node.isMesh) {
      const bin = yield* partition(node, transform);
      if (bin) bins.push(bin);
      yield;
    }
    for (const child of node.children) stack.push([child, transform]);
  }
  if (!bins.length) return;

  let open = false;
  const local = new Vector3();
  const inverse = new Matrix4();
  const rotation = new Quaternion();
  function expose(next) {
    if (open === next) return;
    open = next;
    for (const bin of bins) {
      if (bin.groups) bin.view.groups = open ? bin.low : bin.groups;
      else bin.view.setDrawRange(0, open ? bin.count : Infinity);
    }
    for (const marker of markers) marker.visible = !open;
  }
  function update(camera, pilot) {
    if (!camera || !pilot || !boundary.visible || !root.visible) return expose(false);
    const eye = camera.position;
    const dx = eye.x - pilot.x, dz = eye.z - pilot.z, rise = eye.y - pilot.y;
    // A low stern camera passes under the arches. A distant establishing
    // shot retains the whole silhouette. Separate entrance/exit thresholds
    // keep the cover stable during a view handoff and at the two mouths.
    if (rise < scale * (open ? 28 : 38) || rise > scale * (open ? 600 : 545)
        || rise * rise < (open ? 0.60 : 0.90) * (dx * dx + dz * dz)) return expose(false);
    local.copy(pilot);
    if (!boundary.parent.isScene) local.applyMatrix4(inverse.copy(boundary.parent.matrixWorld).invert());
    local.sub(boundary.position).applyQuaternion(rotation.copy(boundary.quaternion).invert())
      .divide(boundary.scale).multiplyScalar(invScale);
    const pad = open ? 20 : 9;
    expose(Math.abs(local.x) <= 324 + pad && local.z >= -92 - pad && local.z <= 16 + pad);
  }
  // The same clear prism is checked against every published triangle.
  // Only the low eye and its aim ray fit. A turn into a pressure wall or
  // a high custom camera still goes through the ordinary roof solver.
  update.passage = (x, y, z, lookX, lookZ, pad) => {
    if (!root.visible || !boundary.parent?.isScene || Math.abs(boundary.quaternion.w)<.999999) return false;
    const sz = scale*boundary.scale.z, sy = scale*boundary.scale.y;
    const rise = y-boundary.position.y;
    if (rise < -28*sy || rise > 34*sy) return false;
    const lower = boundary.position.z - 92*sz+4+pad;
    const upper = boundary.position.z + 16*sz-4-pad;
    return z>=lower && z<=upper && lookZ>=lower && lookZ<=upper;
  };
  bindToScene(root, boundary, update, bins[0].view);
}
