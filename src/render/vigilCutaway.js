// Ceres wreck. Reach coordinates are in the shipwright's metres, centred
// on the physical site. The flight prism runs the length of the hull at
// z = -92..16, y = -35..39. The pressure walls and keel stay in the scene.
import { BufferAttribute, BufferGeometry, Matrix4, Quaternion, Vector3 } from 'three';
import { registerPackageGeometryView } from './packageCpuDetach.js';

// A triangle can span the whole opening without a single vertex in it.
// Keep a bit for each clipping plane and combine all three corners. The
// wider, taller cut takes the bridge clock and the bows of its guy wires.
const ROOF = 1, PORT = 2, STARBOARD = 4;
// Eight longitudinal bays in each side of the hull. The deep starboard
// industrial wing has three rows. Refit only when a bay enters or leaves
// the sightline, never on every frame of flight along the aisle.
const HATCH = 8, INBOARD = 16, PLANT = 32, OUTBOARD = 64;
const bay = x => Math.min(7, Math.max(0, Math.floor((x + 320) / 80)));
const span = (first, last) => (2 << last) - (1 << first);

function sectionMask(eye, pilot, last) {
  const left = Math.min(eye.x, pilot.x), right = Math.max(eye.x, pilot.x);
  const back = Math.min(eye.z, pilot.z), front = Math.max(eye.z, pilot.z);
  if (left > 325 || right < -325 || back > 148 || front < -148) return 0;
  const crosses = span(bay(left - 14), bay(right + 14));
  let mask = 0;
  if (back <= (last & 255 ? -74 : -80)) mask |= crosses;
  if (front >= (last & 0xff00 ? -1 : 5) && back <= 66) mask |= crosses << 8;
  if (front >= (last & 0xff0000 ? 38 : 44) && back <= 106) mask |= crosses << 16;
  if (front >= (last & 0xff000000 ? 78 : 84)) mask |= crosses << 24;
  return mask;
}

function fitSections(bin, roofOpen, mask) {
  const { view, groups, low, sections, ranges } = bin;
  const next = mask & bin.incident;
  // Only the index belongs to the cutaway. The package attributes and all
  // material slots stay shared. In the ordinary aisle a switch is range-only.
  if (!next && !bin.mask) {
    if (groups) view.groups = roofOpen ? low : groups;
    else view.setDrawRange(0, roofOpen ? bin.count : Infinity);
    return;
  }
  if (bin.mask === next && bin.open === roofOpen) return;
  const attr = view.index;
  const out = attr.array;
  const source = bin.source ??= out.slice();
  bin.mask = next;
  bin.open = roofOpen;
  let first = out.length, last = 0;
  for (let j = 0; j < ranges.length; ++j) {
    const group = ranges[j];
    const end = group.start + (roofOpen && next ? low[j].count : group.count);
    let dest = group.start;
    for (let i = dest; i < end; i += 3) {
      if (sections[i / 3] & next) continue;
      if (out[dest] !== source[i] || out[dest + 1] !== source[i + 1] || out[dest + 2] !== source[i + 2]) {
        first = Math.min(first, dest);
        out[dest] = source[i];
        out[dest + 1] = source[i + 1];
        out[dest + 2] = source[i + 2];
        last = dest + 3;
      }
      dest += 3;
    }
    bin.cut[j].count = dest - group.start;
  }
  if (first < last) {
    // Keep pending ranges intact when an inactive LOD changes before a draw.
    for (const range of attr.updateRanges) {
      first = Math.min(first, range.start);
      last = Math.max(last, range.start + range.count);
    }
    attr.clearUpdateRanges();
    attr.addUpdateRange(first, last - first);
    attr.needsUpdate = true;
  }
  const drawing = next ? bin.cut : roofOpen ? low : ranges;
  if (groups) view.groups = drawing;
  else view.setDrawRange(0, next || roofOpen ? drawing[0].count : Infinity);
}

function* classifyVertices(position, transform) {
  const flags = new Uint8Array(position.count);
  const bays = new Uint8Array(position.count);
  const p = new Vector3();
  for (let i = 0; i < position.count; i++) {
    if (i && i % 8192 === 0) yield;
    p.fromBufferAttribute(position, i).applyMatrix4(transform);
    const bridge = p.x > 78 && p.x < 240 && p.y > 47;
    // Overhead looks slightly north of vertical. The upper port ribs
    // otherwise still mask the ship near that wall (45 horizontal per 157 up).
    const port = p.z > -106 || p.z + 0.29 * p.y > -93;
    flags[i] = (p.y > 38 ? ROOF : 0) | (port ? PORT : 0) | (p.z < (bridge ? 53 : 25) ? STARBOARD : 0);
    bays[i] = bay(p.x);
    if (p.y <= 38) flags[i] |= 128;
    if (p.y > -24) {
      if (p.z <= -88) flags[i] |= HATCH;
      if (p.z >= 12 && p.z < 55) flags[i] |= INBOARD;
      if (p.z >= 55 && p.z < 95) flags[i] |= PLANT;
      if (p.z >= 95) flags[i] |= OUTBOARD;
    }
  }
  return { flags, bays };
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
  const { flags, bays } = yield* classifyVertices(position, transform);
  const sections = new Int32Array(count / 3);
  let incident = 0;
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
      const faces = flags[a] | flags[b] | flags[c];
      const cut = (faces & 7) === (ROOF | PORT | STARBOARD);
      const at = cut ? (roof -= 3) : floor;
      if ((faces & 128) && (faces & (HATCH | INBOARD | PLANT | OUTBOARD))) {
        const s = span(Math.min(bays[a], bays[b], bays[c]), Math.max(bays[a], bays[b], bays[c]));
        const zone = (faces & HATCH ? s : 0) | (faces & INBOARD ? s << 8 : 0)
          | (faces & PLANT ? s << 16 : 0) | (faces & OUTBOARD ? s << 24 : 0);
        incident |= zone;
        sections[at / 3] = zone;
      }
      ordered[at] = a;
      ordered[at + 1] = b;
      ordered[at + 2] = c;
      if (!cut) floor += 3;
    }
    overhead += end - roof;
    low.push({ ...group, count: floor - group.start });
  }
  if (!overhead && !incident) return;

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
  return { view, groups, low, ranges, cut: ranges.map(g => ({ ...g })), count: count - overhead,
    sections, incident, mask: 0 };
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

  let open = false, mask = 0;
  const local = new Vector3(), view = new Vector3();
  const inverse = new Matrix4();
  const rotation = new Quaternion();
  function expose(next, bays = 0) {
    if (open === next && mask === bays) return;
    open = next;
    mask = bays;
    for (const bin of bins) fitSections(bin, open, mask);
    for (const marker of markers) marker.visible = !open;
  }
  function update(camera, pilot) {
    if (!camera || !pilot || !boundary.visible || !root.visible) return expose(false);
    const eye = camera.position;
    const rise = (eye.y - pilot.y) * invScale;
    if (rise < -28 || rise > (open ? 600 : 545)) return expose(false);
    local.copy(pilot);
    view.copy(eye);
    if (!boundary.parent.isScene) {
      inverse.copy(boundary.parent.matrixWorld).invert();
      local.applyMatrix4(inverse);
      view.applyMatrix4(inverse);
    }
    rotation.copy(boundary.quaternion).invert();
    local.sub(boundary.position).applyQuaternion(rotation).divide(boundary.scale).multiplyScalar(invScale);
    const pad = open ? 20 : 9;
    if (Math.abs(local.x) > 324 + pad || Math.abs(local.z) > 135 + pad) return expose(false);
    view.sub(boundary.position).applyQuaternion(rotation).divide(boundary.scale).multiplyScalar(invScale);
    // Lift the crown as the orbit rises. A low chase can graze a bulkhead
    // without exposing the sky, even if the look-ahead point is outside.
    const throughRoof = rise > (open ? 28 : 34);
    // Only the part of the ray below the lifted arch crosses a pressure wall.
    if (rise > 38) view.lerp(local, 1 - 38 / rise);
    expose(throughRoof, sectionMask(view, local, mask));
  }
  // The same clear prism is checked against every published triangle.
  // Only the low eye and its aim ray fit. A turn into a pressure wall or
  // a high custom camera still goes through the ordinary roof solver.
  update.passage = (x, y, z, lookX, lookZ, pad, pilot) => {
    if (!root.visible || !boundary.parent?.isScene || Math.abs(boundary.quaternion.w)<.999999) return false;
    const sz = scale*boundary.scale.z, sy = scale*boundary.scale.y;
    const rise = y-boundary.position.y;
    if (pilot && !pad && rise >= -28*sy && rise < 320*sy
        && Math.abs(pilot.x-boundary.position.x) <= 324*scale*boundary.scale.x
        && Math.abs(pilot.z-boundary.position.z) <= 135*sz) return true;
    if (rise < -28*sy || rise > 34*sy) return false;
    const lower = boundary.position.z - 92*sz+4+pad;
    const upper = boundary.position.z + 16*sz-4-pad;
    return z>=lower && z<=upper && lookZ>=lower && lookZ<=upper;
  };
  bindToScene(root, boundary, update, bins[0].view);
}
