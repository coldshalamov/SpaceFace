// A former Forge decimation pass collapsed bevels but left their shading on the
// surviving decks. Only refit affected solid shells in those source families.
// New exports author their own post-collapse weighted normals in Forge.
const LEGACY_PLACES = new Set([
  'SF_PLACE_GATE_JUMP_RING', 'SF_PLACE_STATION_REFINERY', 'SF_PLACE_STATION_TRADE_HUB',
  'SF_PLACE_STATION_FAB', 'SF_PLACE_STATION_BLACKMARKET', 'SF_PLACE_STATION_MILITARY',
  'SF_PLACE_STATION_MINING', 'SF_PLACE_STATION_RESEARCH', 'place_dead_hulk',
]);
const SOLID = /^LOD[012]_(Armor|Hull|MechanicalDark|Mechanical|BrushedMetal|Ceramic|deadmetal|Warning|Livery)(?:_|$)/;

export function refitPlacePanels(document, assetId) {
  if (!LEGACY_PLACES.has(assetId)) return 0;
  const meshes = new Set(), excluded = new Set();
  for (const node of document.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    if (!node.getSkin() && SOLID.test(node.getName()) && !node.getName().startsWith('LOD0_')) meshes.add(mesh);
    else excluded.add(mesh); // Never write through an instance used by another tier.
  }
  let changes = 0;
  for (const mesh of meshes) {
    if (excluded.has(mesh)) continue;
    for (const primitive of mesh.listPrimitives()) changes += refitPrimitive(primitive);
  }
  return changes;
}

function refitPrimitive(primitive) {
  const position = primitive.getAttribute('POSITION');
  const normal = primitive.getAttribute('NORMAL');
  const tangent = primitive.getAttribute('TANGENT');
  const indices = primitive.getIndices()?.getArray();
  if (!indices || !normal || !position || primitive.getMode() !== 4 || primitive.listTargets().length) return 0;

  // Each index is already a single fan with hard edges, UV splits and material
  // boundaries intact. Weight by area so a remaining tiny flange cannot tint
  // an entire deck. No extra geometry or attributes reach the renderer.
  const count = position.getCount();
  const sums = new Float64Array(3 * count);
  const a = [], b = [], c = [];
  for (let i = 0; i < indices.length; i += 3) {
    position.getElement(indices[i], a);
    position.getElement(indices[i+1], b);
    position.getElement(indices[i+2], c);
    const ex = b[0] - a[0], ey = b[1] - a[1], ez = b[2] - a[2];
    const fx = c[0] - a[0], fy = c[1] - a[1], fz = c[2] - a[2];
    const x = ey*fz - ez*fy, y = ez*fx - ex*fz, z = ex*fy - ey*fx;
    for (let j = i; j < i + 3; j++) {
      const off = 3 * indices[j];
      sums[off] += x;
      sums[off + 1] += y;
      sums[off + 2] += z;
    }
  }
  let changed = 0, normals, tangents;
  const n = [], t = [];
  for (let i = 0; i < count; i++) {
    const x = sums[3*i], y = sums[3*i+1], z = sums[3*i+2];
    const len = Math.hypot(x, y, z);
    if (!len) continue;
    normal.getElement(i, n);
    // Keep subtle curvature and authored highlights within ~14 degrees.
    if (n[0]*x + n[1]*y + n[2]*z >= 0.97 * len * Math.hypot(...n)) continue;
    if (!changed++) {
      // Accessors may also supply LOD0. Detach only on the first write.
      normals = normal.clone().setArray(normal.getArray().slice());
      primitive.setAttribute('NORMAL', normals);
      if (tangent) {
        tangents = tangent.clone().setArray(tangent.getArray().slice());
        primitive.setAttribute('TANGENT', tangents);
      }
    }
    normals.setElement(i, [x/len, y/len, z/len]);
    if (!tangent) continue;

    // Reproject the grain onto the repaired face and keep the bitangent
    // sign, including mirrored UV islands. If the tangent points straight
    // out, rotate it into the old normal's direction in the same plane.
    tangent.getElement(i, t);
    const d = (t[0]*x + t[1]*y + t[2]*z) / (len*len);
    let u = t[0] - d*x, v = t[1] - d*y, w = t[2] - d*z;
    if (Math.hypot(u, v, w) < 1e-5) {
      const sign = d < 0 ? 1 : -1;
      const e = (n[0]*x + n[1]*y + n[2]*z) / (len*len);
      u = sign*(n[0] - e*x);
      v = sign*(n[1] - e*y);
      w = sign*(n[2] - e*z);
    }
    const mag = Math.hypot(u, v, w);
    if (mag > 0) tangents.setElement(i, [u/mag, v/mag, w/mag, t[3]]);
  }
  return changed;
}

// A pair of tiny navigation lights on opposite sides of a port can have a
// larger bounding sphere than the hull. Sum actual triangle area offline.
// The longest occupied axis is a lower bound on the diameter, so even
// end-on views of a long thin panel have to pass a conservative area test.
// Only the extra depth draw goes away. The opaque, shadow and picking
// meshes and their normal depth writes are untouched.
function sparseStationTrim(part) {
  const xyz = part.getAttribute('POSITION'), indices = part.getIndices()?.getArray();
  if (!xyz || !indices?.length || part.getMode() !== 4 || part.listTargets().length) return false;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const a = [], b = [], c = [];
  let area = 0;
  for (let i = 0; i < indices.length; i += 3) {
    xyz.getElement(indices[i], a);
    xyz.getElement(indices[i + 1], b);
    xyz.getElement(indices[i + 2], c);
    for (let j = 0; j < 3; j++) {
      lo[j] = Math.min(lo[j], a[j], b[j], c[j]);
      hi[j] = Math.max(hi[j], a[j], b[j], c[j]);
    }
    const x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2];
    const u = c[0] - a[0], v = c[1] - a[1], w = c[2] - a[2];
    area += Math.hypot(y * w - z * v, z * u - x * w, x * v - y * u) * .5;
  }
  const radius = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) * .5;
  return area > 0 && area < .012 * Math.PI * radius * radius;
}

// Keep port-specific contact shadow data inside the GLB that needs it.
// Other modes never load a station-wide table. Helios has its own baked
// harbour light field. VIGIL uses the existing articulated hull library.
export async function bakePlacePanels(document, assetId) {
  if (!LEGACY_PLACES.has(assetId) || assetId === 'SF_PLACE_STATION_TRADE_HUB'
      || assetId === 'place_dead_hulk') return;
  const { traceCavities } = await import('../../tools/art/traceCavities.mjs');
  const parts = [[], []];
  const nodes = document.getRoot().listNodes();
  const seen = new Set(), shared = new Set();
  for (const node of nodes) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    if (seen.has(mesh)) shared.add(mesh);
    seen.add(mesh);
  }
  for (const node of nodes) {
    const mesh = node.getMesh();
    const name = node.getName();
    if (!mesh || shared.has(mesh) || node.getSkin()) continue;
    // A socket's name belongs to its unscaled parent after quantization.
    // The unnamed child keeps the actual trim on a named mesh.
    if (/^LOD[012]_(?:HOOK_NAV|Lights|Beacon)_/.test(name || mesh.getName())) {
      for (const part of mesh.listPrimitives()) {
        if (sparseStationTrim(part)) part.setExtras({ ...part.getExtras(), spacefaceSparseTrim: true });
      }
      continue;
    }
    if (!/^LOD[01]_/.test(name) || !SOLID.test(name)) continue;
    for (const part of mesh.listPrimitives()) {
      if (part.getMode() !== 4 || !part.getIndices() || !part.getAttribute('NORMAL') || part.listTargets().length) continue;
      parts[Number(name[3])].push({ part, matrix: node.getWorldMatrix(), casts: !name.includes('Livery') });
    }
  }
  // Place assets share metre units. Only the nearest 6.5 m of surrounding
  // structure subtracts sky. Keep the bright edges and lamp response.
  for (const assembly of parts) {
    traceCavities(assembly, { span: 96, reach: 6.5, gain: 6,
      attach(part, encoded) {
        if (!/^0+$/.test(encoded)) part.setExtras({ ...part.getExtras(), spacefaceCavity: encoded });
      },
    });
  }
}
