import { BoxGeometry, CylinderGeometry, Matrix4, Vector3 } from 'three';
import { MeshoptSimplifier } from 'meshoptimizer';

// Forge's separate files can all use LOD0_* node names. Only the scene
// contract identifies the tier. Never touch the player body or a variant.
const hornet = 'SF_HORNET_PRODUCTION_V1';
const drifter = 'SF_DRIFTER_PRODUCTION_V1';
const kestrel = 'SF_K0_KESTREL_BORROWED_TIME_V4';

// Retain the original normalized stream types and UV seams. Accessors may
// be shared with another mesh, so never enlarge an original buffer in place.
function appendVertices(p, rows, indices) {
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

// Fold low-sided profiles into existing fixed draws. No motion, hook,
// lamp, collider, socket or damage node is repurposed.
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
  if (key === 'Warning' || key === 'Livery') {
    // Forge ships/kestrel.py: the cyan and orange sponson bands are
    // lacquer, not lamps. Seat shallow strips through the 0.65 m deck.
    // The surviving warning paint is a single bow triangle with a tiny
    // quantization box. Decode it before the compiler refits that draw.
    const warning = key === 'Warning';
    if (warning) {
      const pos = p.getAttribute('POSITION'), xyz = new Float32Array(pos.getCount() * 3);
      for (let i = 0; i < pos.getCount(); i++) xyz.set(pos.getElement(i, []), i * 3);
      p.setAttribute('POSITION', pos.clone().setArray(xyz).setNormalized(false));
    }
    for (const side of [-1, 1]) {
      add(new BoxGeometry(warning ? .18 : .90, .04, 2.5).translate(warning ? 1 : 0, .65, side * 4.525));
    }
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
  if (assetId !== hornet && assetId !== drifter && assetId !== kestrel) return;
  const root = document.getRoot();
  const asset = root.getDefaultScene()?.getExtras().spacefaceAsset;
  if (asset?.assetId !== assetId || !['lod1', 'lod2'].includes(asset.lod)) return;
  const far = asset.lod === 'lod2';
  const nodes = new Map(root.listNodes().map(node => [node.getName(), node]));
  const prefix = assetId === kestrel ? (far ? 'LOD2_' : 'LOD1_')
    : assetId === drifter ? 'LOD0_MOTION_HULL_CORE_' : 'LOD0_';
  await MeshoptSimplifier.ready;
  const keys = ['Hull', 'Mechanical'];
  if (assetId === kestrel) keys.push('Armor', 'MechanicalDark', 'Livery', 'Warning');
  for (const key of keys) {
    const node = nodes.get(prefix + key), mesh = node?.getMesh();
    if (!mesh || node.getSkin() || node.getWeights().length || mesh.getWeights().length
      || mesh.listParents().some(p => p !== node && p.propertyType === 'Node')) continue;
    const [p] = mesh.listPrimitives();
    if (!p?.getIndices() || mesh.listPrimitives().length !== 1 || p.listTargets().length) continue;
    if (key === 'Livery' || key === 'Warning') {
      fitFixtures(node, p, key);
      continue;
    }
    if (assetId === hornet && key === 'Hull') {
      widenWingBands(node, p);
      continue;
    }
    // The Drifter's distant engine bells have very few remaining sides.
    // Take more of its savings from the mid-range casing.
    const error = assetId === drifter ? .002 : assetId === kestrel ? .003 : .004;
    const fraction = !far ? .65 : assetId === drifter ? .84 : assetId === kestrel ? .70 : .60;
    reducePanel(p, fraction, error, .45);
    if (!far || key !== 'Mechanical' || assetId === drifter) continue;
    const sockets = assetId === hornet
      ? ['Port', 'Starboard'].map(side => nodes.get('SOCKET_Weapon_' + side)) : null;
    fitFixtures(node, p, key, sockets);
  }
}
