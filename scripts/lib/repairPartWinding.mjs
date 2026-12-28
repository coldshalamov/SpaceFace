import { solidShells } from './solidShells.mjs';

// Reviewed rigid parts from generate_ship_parts_library.py and the three
// Works machines. Some bevel strips and lathed sides face in while their
// caps face out. Repair the welded render mesh only. Do not infer solid
// interiors for arbitrary ships or wrecks.
const PARTS = new Set([
  'cockpit_dome', 'cockpit_recessed', 'cockpit_slab',
  'engine_industrial', 'engine_ion_small', 'engine_ion_twin', 'engine_plasma_ring', 'engine_resonator',
  'fin_crystalline', 'fin_delta', 'fin_radiator_grid', 'fin_stabilator', 'fin_swept_smuggler', 'fin_wedge',
  'greeble_antennas', 'greeble_armor_plates', 'greeble_hatches', 'greeble_nav_lights',
  'greeble_pipes', 'greeble_rcs', 'greeble_vents',
  'pod_repair_patch', 'pod_utility', 'skid_quad', 'skid_trio',
  'weapon_gatling', 'weapon_heavy_cannon', 'weapon_lance', 'weapon_pulse_cannon',
  'weapon_railgun', 'weapon_turret_dual',
  'place_works_derrick', 'place_works_extractor', 'place_works_fabricator',
]);

// A consistently inward surface can be a deliberately hollow lining.
// Only these inspected cores, caps and machine members are solid.
const INVERTED_MEMBERS = new Map([
  ['engine_plasma_ring', ['HOOK_DRIVE_CORE.001']],
  ['engine_resonator', ['HOOK_DRIVE_CORE', 'HOOK_DRIVE_PLUME']],
  ['greeble_antennas', ['greeble_antennas_Material_Hull_Merged']],
  ['weapon_lance', ['weapon_lance_Material_Accent_Merged']],
  ['place_works_derrick', ['Cube.037', 'Cube.038', 'Cube.020', 'Cube.021', 'leg_P_X_Mesh', 'leg_P_X_Mesh.001']],
  ['place_works_extractor', ['Cube.011', 'Cube.009', 'rail_P_Mesh']],
  ['place_works_fabricator', ['LOD0_fabricator', 'LOD1_fabricator']],
]);

// The four worn polygon plates have small breaks in the bevel. They are
// not closed solids. Each has two inward cap fans, n-2 triangles per side.
// Restrict the correction to the reviewed fans, keeping every edge open.
const PLATES = new Map([
  ['cockpit_recessed_Material_Hull_Merged', [492, 3]],
  ['Wedge_Main', [444, 3]],
  ['Repair_Patch', [348, 4]],
  ['pod_repair_patch_Material_Mechanical_Merged', [368, 4]],
]);

function plateCaps(mesh, shell, positions, indices) {
  const plate = PLATES.get(mesh);
  if (!plate || plate[0] !== shell.faces.length || plate[1] * 2 !== shell.flip.length) return false;
  const p = i => positions.getElement(indices[i], []);
  let low = Infinity, high = -Infinity;
  for (const i of shell.faces) {
    for (let j = 0; j < 3; j++) {
      const y = p(i + j)[1];
      low = Math.min(low, y);
      high = Math.max(high, y);
    }
  }
  let top = 0, bottom = 0;
  for (const i of shell.flip) {
    const [a, b, c] = [p(i), p(i + 1), p(i + 2)];
    const dy = (a[2]-b[2]) * (a[0]-c[0]) - (a[0]-b[0]) * (a[2]-c[2]);
    if (dy < 0 && [a,b,c].every(v => v[1] > (low + high) / 2)) top++;
    if (dy > 0 && [a,b,c].every(v => v[1] < (low + high) / 2)) bottom++;
  }
  return top === plate[1] && bottom === plate[1];
}

export const needsPartWindingRepair = sourceAssetId => PARTS.has(sourceAssetId);

export function repairPartWinding(document, sourceAssetId) {
  if (!PARTS.has(sourceAssetId)) return 0;
  let corrected = 0;
  for (const mesh of document.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const mat = prim.getMaterial();
      if (!mat || mat.getAlphaMode() !== 'OPAQUE' || /glass|canopy/i.test(mat.getName())
          || mat.getExtension('KHR_materials_transmission')
          || prim.listTargets().length || prim.getAttribute('JOINTS_0')) continue;
      const index = prim.getIndices(), position = prim.getAttribute('POSITION');
      if (!index || !position) continue;
      const indices = index.getArray().slice();
      const changed = new Set();
      for (const shell of solidShells(prim)) {
        if (shell.flip.length === shell.faces.length && !INVERTED_MEMBERS.get(sourceAssetId)?.includes(mesh.getName())) continue;
        if (!shell.closed && !plateCaps(mesh.getName(), shell, position, indices)) continue;
        for (const i of shell.flip) {
          [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]];
          for (let j = 0; j < 3; j++) changed.add(indices[i + j]);
          corrected++;
        }
      }
      if (!changed.size) continue;
      prim.setIndices(index.clone().setArray(indices));
      orientShading(prim, position, indices, changed);
    }
  }
  return corrected;
}

// Keep authored smoothing and UV splits. A normal may already be correct.
// At shared corners choose its hemisphere from the area-weighted front
// faces. Reversing N and tangent.w together preserves the UV bitangent.
function orientShading(prim, position, indices, changed) {
  const normal = prim.getAttribute('NORMAL'), tangent = prim.getAttribute('TANGENT');
  if (!normal) return;
  const direction = new Float64Array(position.getCount());
  const a = [], b = [], c = [], n = [];
  for (let i = 0; i < indices.length; i += 3) {
    position.getElement(indices[i], a);
    position.getElement(indices[i + 1], b);
    position.getElement(indices[i + 2], c);
    const x = (b[1]-a[1])*(c[2]-a[2]) - (b[2]-a[2])*(c[1]-a[1]);
    const y = (b[2]-a[2])*(c[0]-a[0]) - (b[0]-a[0])*(c[2]-a[2]);
    const z = (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0]);
    for (let j = 0; j < 3; j++) {
      const v = indices[i + j];
      normal.getElement(v, n);
      direction[v] += n[0]*x + n[1]*y + n[2]*z;
    }
  }
  // Clone only the modified streams. Other primitives may share accessors.
  const normals = normal.getArray().slice(), tangents = tangent?.getArray().slice();
  for (const v of changed) {
    if (direction[v] >= 0) continue;
    for (let j = 0; j < 3; j++) normals[3*v+j] *= -1;
    if (tangents) tangents[4*v+3] *= -1;
  }
  prim.setAttribute('NORMAL', normal.clone().setArray(normals));
  if (tangent) prim.setAttribute('TANGENT', tangent.clone().setArray(tangents));
}
