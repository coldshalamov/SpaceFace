import { MeshoptSimplifier } from 'meshoptimizer';
import { fitSeparateShipTier } from './shipTierSurfaces.mjs';
import { fitFrontierStone } from './frontierStone.mjs';
import { fitWorkingShips } from './workingShipFittings.mjs';
import { fitSwarmTierSurfaces } from './swarmTierSurfaces.mjs';

// Only these rigid skins have been checked against the full silhouettes.
// Keep the split across materials, the UV seams and all original vertex
// values. Pivots, glass, lamps and independently shed parts stay intact.
const ashline = new Set([
  'SF_WHOLESHIP_ASHLINE_CHOIR_BELL', 'SF_WHOLESHIP_ASHLINE_DART',
  'SF_WHOLESHIP_ASHLINE_DART_CHOIR', 'SF_WHOLESHIP_ASHLINE_RIG',
  'SF_WHOLESHIP_ASHLINE_RIG_QUIET',
]);
const distanceOnly = new Set(['SF_MULE_PITBORN_JUNK', 'SF_RANGER_VERGE_SURVEYOR']);
const weights = { NORMAL: .12, COLOR_0: .16, TEXCOORD_0: .01, TANGENT: .04 };

function reducePanel(primitive, fraction, error, importance, keepBounds = false) {
  const index = primitive.getIndices(), position = primitive.getAttribute('POSITION');
  if (!index || !position || primitive.getMode() !== 4 || primitive.listTargets().length
    || primitive.getMaterial()?.getAlphaMode() !== 'OPAQUE'
    || primitive.listSemantics().some(key => key !== 'POSITION' && !Object.hasOwn(weights, key))) return;
  const streams = [], channels = [];
  for (const [name, weight] of Object.entries(weights)) {
    const attr = primitive.getAttribute(name);
    if (!attr) continue;
    streams.push(attr);
    for (let j = 0; j < attr.getElementSize(); j++) channels.push(weight * importance);
  }
  if (!channels.length) return;
  const count = position.getCount(), xyz = new Float32Array(count * 3);
  const values = new Float32Array(count * channels.length), sample = [];
  let cursor = 0;
  for (let i = 0; i < count; i++) {
    position.getElement(i, sample);
    for (let j = 0; j < 3; j++) xyz[3 * i + j] = sample[j];
    for (const stream of streams) {
      stream.getElement(i, sample);
      for (let j = 0; j < stream.getElementSize(); j++) values[cursor++] = sample[j];
    }
  }
  const original = index.getArray();
  // Keep a witness at each extremum of a housing. The last few
  // vertices of a landing foot still set the bounds of the entire tier.
  const locks = keepBounds ? new Uint8Array(count) : null;
  if (locks) {
    for (let axis = 0; axis < 3; axis++) {
      let low = original[0], high = low;
      for (const i of original) {
        if (xyz[i * 3 + axis] < xyz[low * 3 + axis]) low = i;
        if (xyz[i * 3 + axis] > xyz[high * 3 + axis]) high = i;
      }
      locks[low] = locks[high] = 1;
    }
  }
  const [indices] = MeshoptSimplifier.simplifyWithAttributes(
    Uint32Array.from(original), xyz, 3, values, channels.length, channels, locks,
    3 * Math.floor(original.length * fraction / 3), error, ['LockBorder'],
  );
  if (indices.length && indices.length < original.length) {
    // Other primitives may reference the same accessor. The regular
    // compiler's weld/reorder removes the now-unused vertices afterwards.
    primitive.setIndices(index.clone().setArray(new original.constructor(indices)));
  }
}

export async function fitShipDistancePanels(document, assetId) {
  await fitSeparateShipTier(document, assetId, reducePanel);
  await fitSwarmTierSurfaces(document, assetId, reducePanel);
  const evidence = assetId === 'SF_POD_47A_EVIDENCE_SPINDLE';
  if (evidence || assetId === 'SF_WHOLESHIP_MANIFOLD_WARDEN' || /^SF_SHIP_TOWLINE_(MARA|ODO|KIT)$/.test(assetId)) {
    // Spend the cut on small edge loops under the fixed casing, before
    // installing new fittings. Exclude the hot rings, paint, drive and
    // every moving part; those are the tells in a fight.
    const root = document.getRoot();
    const level = Number(root.getDefaultScene().getExtras().spacefaceAsset.lod[3]);
    await MeshoptSimplifier.ready;
    const casing = evidence ? /^LOD0_(Hull|Mechanical)$/ : /^LOD[012]_(Mechanical|MechanicalDark|Ceramic_frost|Armor)$/;
    for (const node of root.listNodes()) {
      if (!casing.test(node.getName())) continue;
      for (const p of node.getMesh().listPrimitives()) {
        reducePanel(p, [.81, .65, .55][level], [.001, .0035, .007][level], .42, true);
      }
    }
  }
  fitFrontierStone(document, assetId);
  fitWorkingShips(document, assetId);
  const collector = assetId === 'SF_STORMSHIFT_COLLECTOR_V01';
  const farOnly = distanceOnly.has(assetId);
  if (!collector && !farOnly && !ashline.has(assetId)) return;
  const nodes = document.getRoot().listNodes();
  const triangles = [0, 0, 0];
  for (const node of nodes) {
    const tier = /^LOD([012])_/.exec(node.getName());
    if (!tier || !node.getMesh()) continue;
    for (const p of node.getMesh().listPrimitives()) triangles[tier[1]] += (p.getIndices()?.getCount() || 0) / 3;
  }
  if (!triangles[0]) return;
  await MeshoptSimplifier.ready;
  const pattern = collector ? /^LOD([12])_(Hull|Ceramic|Mechanical|MechanicalDark)$/
    : /^LOD([12])_MOTION_HULL_CORE_(Hull|BrushedMetal|Mechanical)$/;
  for (const node of nodes) {
    const match = pattern.exec(node.getName());
    if (!match) continue;
    const far = match[1] === '2';
    // Quantization and zero-area pruning remove up to 8% of the near
    // Surveyor skin after this step. Keep that margin on its far tier.
    const ceiling = far ? (assetId === 'SF_RANGER_VERGE_SURVEYOR' ? .138 : .15) : .30;
    if ((farOnly && !far) || triangles[match[1]] <= triangles[0] * ceiling) continue;
    const mesh = node.getMesh();
    if (!mesh || node.getSkin() || node.getWeights().length || mesh.getWeights().length
      || mesh.listParents().some(p => p !== node && p.propertyType === 'Node')) continue;
    for (const primitive of mesh.listPrimitives()) {
      // The Collector keeps its moving cheeks, fans and four canisters at
      // authored resolution. Its fixed casing carries the larger reduction.
      if (collector) reducePanel(primitive, far ? .59 : .35, far ? .011 : .0088, .35);
      else if (farOnly) reducePanel(primitive, .93, .003, 1);
      else reducePanel(primitive, far ? .85 : .68, far ? .003 : .002, 1);
    }
  }
}
