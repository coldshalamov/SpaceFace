import { BoxGeometry, CylinderGeometry, Matrix4, Quaternion, Vector3 } from 'three';
import { MeshoptSimplifier } from 'meshoptimizer';

// Forge's separate files can all use LOD0_* node names. Only the scene
// contract identifies the tier. Variants below instead carry all three
// tiers in one file, with independent finishes on the same tooling.
const hornet = 'SF_HORNET_PRODUCTION_V1';
const drifter = 'SF_DRIFTER_PRODUCTION_V1';
const kestrel = 'SF_K0_KESTREL_BORROWED_TIME_V4';
const wasp = 'SF_WASP_PRODUCTION_V1';
const ironback = 'SF_IRONBACK_PRODUCTION_V1';
const embedded = new Map([
  ['SF_DRIFTER_HELIX_COURIER', drifter], ['SF_DRIFTER_ARCHIVE_CENSOR', drifter],
  ['SF_KESTREL_UNDERSTORY_GROWTH', kestrel], ['SF_IRONBACK_PITBORN_JUNK', ironback],
  ['SF_WASP_SCN_PATROL', wasp], ['SF_WASP_MTS_ESCORT', wasp],
  ['SF_WASP_FREE_MILITIA', wasp], ['SF_WASP_QUIET_GHOST', wasp],
]);

// Retain the original normalized stream types and UV seams. Accessors may
// be shared with another mesh, so never enlarge an original buffer in place.
export function appendVertices(p, rows, indices) {
  for (const key of p.listSemantics()) {
    const old = p.getAttribute(key), src = old.getArray();
    const data = new src.constructor(src.length + rows.length * old.getElementSize());
    data.set(src);
    const attr = old.clone().setArray(data);
    rows.forEach((row, i) => attr.setElement(old.getCount() + i, row[key]));
    p.setAttribute(key, attr);
  }
  const index = p.getIndices();
  p.setIndices(index.clone().setArray(new (index.getArray().constructor)(indices)));
}

// The distance exporter collapsed the inboard end of the Hornet's
// graphite band to a point. Split that edge again, using the two original
// finishes and interpolated UVs. No floating decal or overlapping faces.
function widenWingBands(node, p) {
  const position = p.getAttribute('POSITION'), color = p.getAttribute('COLOR_0');
  const world = new Matrix4().fromArray(node.getWorldMatrix());
  const points = Array.from({ length: position.getCount() }, (_, i) =>
    new Vector3().fromArray(position.getElement(i, [])).applyMatrix4(world));
  const indices = Array.from(p.getIndices().getArray()), rows = [];
  for (const side of [-1, 1]) {
    const find = (x, z, dark = false) => points.findIndex((v, i) =>
      v.distanceToSquared(new Vector3(x, .12, side * z)) < .003 ** 2
      && (color.getElement(i, [])[0] < .05) === dark);
    const nose = find(.526, 1.053), inner = find(-2.882, 1.099);
    const tip = find(-3.745, 3.78, true), stripe = find(.526, 1.053, true);
    if (Math.min(nose, inner, tip, stripe) < 0) throw new Error('Hornet wing seams changed');
    const split = points.length + rows.length;
    const row = {};
    for (const key of p.listSemantics()) {
      const attr = p.getAttribute(key);
      row[key] = attr.getElement(nose, []);
      if (key === 'POSITION' || key === 'TEXCOORD_0') {
        const b = attr.getElement(inner, []);
        // Match the close wing's seam at x = -0.368.
        row[key] = row[key].map((a, j) => a + .262 * (b[j] - a));
      }
    }
    rows.push(row, { ...row, COLOR_0: color.getElement(stripe, []) });
    let changed = 0;
    for (let i = 0; i < indices.length; i += 3) {
      const face = indices.slice(i, i + 3);
      if (face.includes(nose) && face.every(k => Math.abs(points[k].y - .12) < .002)) {
        indices[i + face.indexOf(nose)] = split;
        changed++;
      }
    }
    if (changed !== 2) throw new Error('Hornet wing triangulation changed');
    indices.push(...(side > 0 ? [tip, stripe, split + 1] : [tip, split + 1, stripe]));
  }
  appendVertices(p, rows, indices);
}

export function expandPositionRange(p) {
  const pos = p.getAttribute('POSITION'), xyz = new Float32Array(pos.getCount() * 3);
  for (let i = 0; i < pos.getCount(); i++) xyz.set(pos.getElement(i, []), i * 3);
  p.setAttribute('POSITION', pos.clone().setArray(xyz).setNormalized(false));
}

// Split a convex face at a signed distance, interpolating every vertex
// stream at the same point on both sides of the cut.
export function splitTierFace(face, distance, cut = 0) {
  const left = [], right = [];
  for (let j = 0; j < face.length; j++) {
    const a = face[j], b = face[(j + 1) % face.length];
    const da = distance(a) - cut, db = distance(b) - cut;
    if (da <= 0) left.push(a);
    if (da >= 0) right.push(a);
    if (da * db >= 0) continue;
    const t = da / (da - db), split = {};
    for (const key of Object.keys(a)) split[key] = a[key].map((x, k) => x + t * (b[key][k] - x));
    left.push(split);
    right.push(split);
  }
  return [left, right];
}

// The decimator flattened both Ironback hood bands to a single amber
// triangle on port. Cut the two diagonal stripes into the surviving deck
// faces, sharing their exact edges and UVs across both existing finishes.
function cutHoodBands(nodes, prefix) {
  const draws = ['Armor', 'Warning'].map(key => {
    const node = nodes.get(prefix + key), p = node.getMesh().listPrimitives()[0];
    const world = new Matrix4().fromArray(node.getWorldMatrix());
    return { p, world, local: world.clone().invert(), indices: [], rows: [] };
  });
  // Clip in the same Float32 domain as the emitted mesh. Reading the
  // normalised integers directly can move a cut across a rounding boundary.
  const warning = draws[1].p;
  const original = warning.getAttribute('POSITION');
  expandPositionRange(warning);
  const cuts = [4.815, 5.185, 5.565, 5.935];
  function emit(draw, face) {
    const base = draw.p.getAttribute('POSITION').getCount() + draw.rows.length;
    for (const v of face) {
      const point = new Vector3().fromArray(v.POSITION).applyMatrix4(draw.local);
      draw.rows.push({ ...v, POSITION: point.toArray() });
    }
    for (let j = 2; j < face.length; j++) draw.indices.push(base, base + j - 1, base + j);
  }
  const distance = v => v.POSITION[0] - (.71 / .70) * (Math.abs(v.POSITION[2]) - 2);
  // Current Forge exports retain both complete stripes on each hood.
  // Recognise all four strips by their actual edges before re-cutting
  // the older, partially collapsed meshes.
  const strips = [0, 0, 0, 0];
  let panels = 0;
  for (const draw of draws) {
    const { p, world, indices } = draw;
    const pos = p.getAttribute('POSITION'), idx = p.getIndices().getArray();
    for (let i = 0; i < idx.length; i += 3) {
      const ids = [idx[i], idx[i + 1], idx[i + 2]];
      const points = ids.map(j => new Vector3().fromArray(pos.getElement(j, [])).applyMatrix4(world));
      if (!points.every(v => v.x > 4 && v.x < 7.2 && Math.abs(v.y - .77) < .005 && Math.abs(v.z) > 1)
        || points[1].clone().sub(points[0]).cross(points[2].clone().sub(points[0])).y < .14) {
        indices.push(...ids);
        continue;
      }
      panels++;
      if (draw === draws[1]) {
        const edges = points.map(v => distance({ POSITION: v.toArray() }));
        for (const j of [0, 2]) {
          if (Math.abs(Math.min(...edges) - cuts[j]) < .005 &&
              Math.abs(Math.max(...edges) - cuts[j + 1]) < .005) {
            strips[j + Number(points[0].z > 0)]++;
          }
        }
      }
      let face = ids.map((j, k) => ({
        POSITION: points[k].toArray(), NORMAL: p.getAttribute('NORMAL').getElement(j, []),
        TEXCOORD_0: p.getAttribute('TEXCOORD_0').getElement(j, []),
        TANGENT: p.getAttribute('TANGENT').getElement(j, []),
      }));
      for (const [band, cut] of cuts.entries()) {
        const [left, right] = splitTierFace(face, distance, cut);
        emit(draws[band % 2], left);
        face = right;
      }
      emit(draws[0], face);
    }
  }
  if (strips.every(n => n === 2)) {
    const expanded = warning.getAttribute('POSITION');
    warning.setAttribute('POSITION', original);
    expanded.dispose();
    return;
  }
  if (panels !== 8) throw new Error('Ironback cutter hood layout changed');
  for (const { p, rows, indices } of draws) appendVertices(p, rows, indices);
}

// Forge ironback.py pick_ring: three staggered courses of nine forward-
// raked picks on each cutter. The fine steel draw disappears at LOD2,
// so seat the short picks in the existing gunmetal drums.
function addCutterPicks(add) {
  const up = new Vector3(0, 1, 0);
  for (const side of [-1, 1]) for (const [k, x] of [7.35, 8.1, 8.75].entries()) {
    const r = k === 2 ? .512 : .608;
    for (let i = 0; i < 9; i++) {
      const angle = .35 * k + (side > 0 ? .17 : 0) + 2 * Math.PI * i / 9;
      const c = Math.cos(angle), s = Math.sin(angle);
      const base = new Vector3(x, .05 + r * .92 * s, side * (1.95 + r * .92 * c));
      const end = new Vector3(x + .05, .05 + (r + .18) * s + .06 * c, side * (1.95 + (r + .18) * c - .06 * s));
      const axis = end.clone().sub(base), mid = base.lerp(end, .5);
      add(new CylinderGeometry(.025, .075, axis.length(), 3, 1, true)
        .applyQuaternion(new Quaternion().setFromUnitVectors(up, axis.normalize())).translate(mid.x, mid.y, mid.z));
    }
  }
  // The cab aerial sets the vertical fit. Omitting it also displaces
  // the entire centred profile in chase view when the tier switches.
  add(new CylinderGeometry(.025, .035, .82, 5).translate(4.6, 2.36, .7));
}

// The shallow strips fitFixtures seats where a Kestrel tier lost its paint
// or lamp: the face they restore, one box per side.
const kestrelStrips = {
  Lights_Cyan: { size: [14.79, .038, .20], at: [-2.7, 2.31, 0], face: 2.31, sides: [1] },
  Warning: { size: [.18, .04, 2.5], at: [1, .65, 4.525], face: .65, sides: [-1, 1] },
  Livery: { size: [.90, .04, 2.5], at: [0, .65, 4.525], face: .65, sides: [-1, 1] },
};

// Current Forge exports keep these strips whole at every tier. A second one
// on top would only be paid for twice. Measure the painted top that is left.
function keepsStrip(node, p, { size, at, face, sides }) {
  const world = new Matrix4().fromArray(node.getWorldMatrix());
  const position = p.getAttribute('POSITION'), idx = p.getIndices().getArray();
  const point = i => new Vector3().fromArray(position.getElement(i, [])).applyMatrix4(world);
  const area = sides.map(() => 0);
  for (let i = 0; i < idx.length; i += 3) {
    const [a, b, c] = [idx[i], idx[i + 1], idx[i + 2]].map(point);
    const up = b.clone().sub(a).cross(c.clone().sub(a)).y / 2;
    if (up <= 0) continue;
    sides.forEach((side, k) => {
      if ([a, b, c].every(v => Math.abs(v.y - face) < .015
        && Math.abs(v.x - at[0]) < size[0] / 2 + .1 && Math.abs(v.z - side * at[2]) < size[2] / 2 + .1)) area[k] += up;
    });
  }
  return area.every(value => value > .95 * size[0] * size[2]);
}

// Fold low-sided profiles into existing draws. No motion, hook, lamp,
// collider, socket or damage node is repurposed.
function fitFixtures(node, p, key, sockets) {
  const local = new Matrix4().fromArray(node.getWorldMatrix()).invert();
  const indices = Array.from(p.getIndices().getArray()), rows = [];
  function add(geometry, tone = 1) {
    const base = p.getAttribute('POSITION').getCount() + rows.length;
    geometry.applyMatrix4(local);
    geometry.computeTangents();
    const { position, normal, tangent, uv } = geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      const point = new Vector3().fromBufferAttribute(position, i).toArray();
      if (p.getAttribute('POSITION').getNormalized() && point.some(x => Math.abs(x) > 1)) {
        throw new Error('Ship fixture exceeds quantized range');
      }
      rows.push({
        POSITION: point, NORMAL: new Vector3().fromBufferAttribute(normal, i).toArray(),
        TANGENT: [tangent.getX(i), tangent.getY(i), tangent.getZ(i), tangent.getW(i)],
        TEXCOORD_0: [uv.getX(i), uv.getY(i)], COLOR_0: [tone, tone, tone],
      });
    }
    for (const index of geometry.index.array) indices.push(base + index);
  }
  if (key === 'Cutters') {
    addCutterPicks(add);
  } else if (key === 'Nacelle') {
    // The four Wasp finishes still carry their own luminous material, but
    // the two long engine channels disappear from both cheaper meshes.
    // Follow the two pitches of the dark recess, not a level chord.
    expandPositionRange(p);
    for (const side of [-1, 1]) {
      for (const [start, end, y0, y1] of [[-7.49, -3, .865, .9], [-3, .60, .9, .848]]) {
        add(new BoxGeometry(end - start, .034, .12)
          .rotateZ(Math.atan2(y1 - y0, end - start))
          .translate((start + end) / 2, (y0 + y1) / 2, side * 4.3));
      }
    }
  } else if (key === 'Lights_Cyan') {
    // Understory keeps only the curved end caps of the bioluminescent
    // stripe after simplification. Rejoin them on the same lamp draw.
    const { size, at } = kestrelStrips.Lights_Cyan;
    add(new BoxGeometry(...size).translate(...at));
  } else if (key === 'Warning' || key === 'Livery') {
    // Forge ships/kestrel.py: the cyan and orange sponson bands are
    // lacquer, not lamps. Seat shallow strips through the 0.65 m deck.
    // The surviving warning paint is a single bow triangle with a tiny
    // quantization box. Decode it before the compiler refits that draw.
    if (key === 'Warning') expandPositionRange(p);
    const { size, at: [x, y, z], sides } = kestrelStrips[key];
    for (const side of sides) add(new BoxGeometry(...size).translate(x, y, side * z));
  } else if (sockets) {
    // Forge ships/hornet.py, TipPod and TipBarrel. Leave the muzzle
    // 5 cm behind its weapon socket as on the full-resolution body.
    for (const socket of sockets) {
      const [x, y, z] = socket.getWorldTranslation();
      add(new CylinderGeometry(.15, .17, 2.1, 6).rotateZ(-Math.PI / 2).translate(x - 2.4, y, z), .35);
      add(new CylinderGeometry(.065, .065, 1.35, 6).rotateZ(-Math.PI / 2).translate(x - .725, y, z));
    }
  } else {
    // Kestrel's nine radiator ribs per flank. Bury the inner face inside the
    // existing side wall and stop at the same outer edge as the mid tier.
    for (const side of [-1, 1]) for (let i = 0; i < 9; i++) {
      add(new BoxGeometry(.5, .94, .41).translate(3.4 - 1.35 * i, .1, side * 6.355));
    }
  }
  appendVertices(p, rows, indices);
}

export async function fitSeparateShipTier(document, assetId, reducePanel) {
  const family = embedded.get(assetId) || assetId;
  if (![hornet, drifter, kestrel, wasp, ironback].includes(family)) return;
  const root = document.getRoot();
  const asset = root.getDefaultScene()?.getExtras().spacefaceAsset;
  if (asset?.assetId !== assetId) return;
  const inFile = embedded.has(assetId);
  if (!inFile && !['lod1', 'lod2'].includes(asset.lod)) return;
  const nodes = new Map(root.listNodes().map(node => [node.getName(), node]));
  await MeshoptSimplifier.ready;
  for (const level of inFile ? [1, 2] : [Number(asset.lod[3])]) {
    const tier = inFile || family === kestrel ? level : 0;
    const core = family === drifter || family === ironback ? 'MOTION_HULL_CORE_' : '';
    fitTier(nodes, family, 'LOD' + tier + '_' + core, level === 2, inFile, reducePanel);
  }
}

function fitTier(nodes, assetId, prefix, far, inFile, reducePanel) {
  const keys = ['Hull', 'Mechanical'];
  if (assetId === kestrel) keys.push('Armor', 'MechanicalDark', 'Livery', 'Warning');
  if ((assetId === kestrel || assetId === wasp) && inFile) keys.push('Lights_Cyan');
  if (assetId === ironback) {
    keys.push('MechanicalDark');
    cutHoodBands(nodes, prefix);
  }
  for (const key of keys) {
    const node = nodes.get(prefix + key), mesh = node?.getMesh();
    if (!mesh || node.getSkin() || node.getWeights().length || mesh.getWeights().length
      || mesh.listParents().some(p => p !== node && p.propertyType === 'Node')) continue;
    const [p] = mesh.listPrimitives();
    if (!p?.getIndices() || mesh.listPrimitives().length !== 1 || p.listTargets().length) continue;
    if (key === 'Livery' || key === 'Warning' || key === 'Lights_Cyan') {
      if (assetId === kestrel && keepsStrip(node, p, kestrelStrips[key])) continue;
      fitFixtures(node, p, assetId === wasp ? 'Nacelle' : key);
      continue;
    }
    if (assetId === hornet && key === 'Hull') {
      widenWingBands(node, p);
      continue;
    }
    // The Drifter's distant engine bells have very few remaining sides.
    // Take more of its savings from the mid-range casing.
    const error = assetId === drifter || assetId === wasp ? .002 : assetId === kestrel ? .003 : .004;
    let fraction = !far ? .65 : assetId === drifter ? .84 : assetId === kestrel ? .70 : .60;
    if (assetId === wasp) fraction = inFile ? (far ? .52 : .50) : (far ? .82 : .72);
    reducePanel(p, fraction, error, .45);
    if (!far || key !== 'Mechanical' || assetId === drifter || assetId === wasp) continue;
    const sockets = assetId === hornet
      ? ['Port', 'Starboard'].map(side => nodes.get('SOCKET_Weapon_' + side)) : null;
    fitFixtures(node, p, assetId === ironback ? 'Cutters' : key, sockets);
  }
}
