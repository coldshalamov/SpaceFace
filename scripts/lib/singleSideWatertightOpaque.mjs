import { solidShells } from './solidShells.mjs';

// The legacy edge count is used by the material audit to identify
// exposed sheets. It cannot establish a shell's orientation.
const WELD_DECIMALS = 4;

function weldKey(x, y, z) {
  return `${x.toFixed(WELD_DECIMALS)},${y.toFixed(WELD_DECIMALS)},${z.toFixed(WELD_DECIMALS)}`;
}

/** Boundary edge count for one primitive, with coincident vertices welded. */
export function primitiveBoundaryEdges(primitive) {
  const indices = primitive.getIndices();
  const position = primitive.getAttribute('POSITION');
  if (!position) return Number.POSITIVE_INFINITY;
  const vertexCount = position.getCount();
  if (vertexCount < 3) return 0;

  const remap = new Map();
  const welded = new Int32Array(vertexCount);
  const element = [0, 0, 0];
  for (let i = 0; i < vertexCount; i += 1) {
    position.getElement(i, element);
    const key = weldKey(element[0], element[1], element[2]);
    let id = remap.get(key);
    if (id === undefined) {
      id = remap.size;
      remap.set(key, id);
    }
    welded[i] = id;
  }

  const edges = new Map();
  const bump = (a, b) => {
    if (a === b) return; // degenerate triangle edge: not a surface boundary
    const key = a < b ? `${a}_${b}` : `${b}_${a}`;
    edges.set(key, (edges.get(key) || 0) + 1);
  };

  const array = indices ? indices.getArray() : null;
  const triangleCount = array ? array.length : vertexCount;
  for (let t = 0; t + 2 < triangleCount; t += 3) {
    const a = welded[array ? array[t] : t];
    const b = welded[array ? array[t + 1] : t + 1];
    const c = welded[array ? array[t + 2] : t + 2];
    bump(a, b);
    bump(b, c);
    bump(c, a);
  }

  let boundary = 0;
  for (const count of edges.values()) if (count === 1) boundary += 1;
  return boundary;
}

const NON_OPAQUE_NAME = /glass|canopy|windscreen|window|visor|lens|hologram|decal|flag|pennant|bunting|blade|frond|leaf|foliage|smoke|plume|flame|trail|ribbon/i;

function frontSideOnly(primitive, sourceAssetId, name) {
  if (primitive.getMode() !== 4 || primitive.getAttribute('JOINTS_0') || primitive.listTargets().length) return false;
  // These two render contracts intentionally show only the authored front.
  // The Hush is a void seen from within. The Massline core's atlas includes
  // one-sided trim on the fixed frame and spindle, meeting at T-junctions.
  if (sourceAssetId === 'place_hush_gap' && name === 'HushVoidDisc') return true;
  if (sourceAssetId === 'place_works_massline_core' && /^Material_Atlas_LOD[01]$/.test(name)) return true;
  const shells = solidShells(primitive);
  return shells.length > 0 && shells.every(shell => shell.closed && !shell.flip.length);
}

// A positive total volume can hide a small inverted shell. Require
// opposite edge directions and outward volume on each component.
export function singleSideWatertightOpaque(options = {}) {
  const { dryRun = false, sourceAssetId } = options;
  return (document) => {
    const root = document.getRoot();
    const perMaterial = new Map();

    for (const mesh of root.listMeshes()) {
      for (const primitive of mesh.listPrimitives()) {
        const material = primitive.getMaterial();
        if (!material?.getDoubleSided()) continue;
        const record = perMaterial.get(material) || { closed: true, triangles: 0, primitives: 0 };
        record.primitives += 1;
        const indices = primitive.getIndices();
        const position = primitive.getAttribute('POSITION');
        record.triangles += indices
          ? Math.round(indices.getCount() / 3)
          : Math.round((position ? position.getCount() : 0) / 3);
        if (record.closed) record.closed = frontSideOnly(primitive, sourceAssetId, material.getName());
        perMaterial.set(material, record);
      }
    }

    const flipped = [];
    const skipped = [];
    for (const [material, record] of perMaterial) {
      const name = material.getName() || '(unnamed)';
      if (material.getAlphaMode() !== 'OPAQUE') {
        skipped.push({ name, reason: `alphaMode=${material.getAlphaMode()}`, triangles: record.triangles });
        continue;
      }
      if (NON_OPAQUE_NAME.test(name) || material.getExtension('KHR_materials_transmission')) {
        skipped.push({ name, reason: 'name reads as a thin surface', triangles: record.triangles });
        continue;
      }
      if (!record.closed) {
        skipped.push({ name, reason: 'unproven outward shell', triangles: record.triangles });
        continue;
      }
      if (!dryRun) {
        material.setDoubleSided(false);
      }
      flipped.push({ name, triangles: record.triangles, primitives: record.primitives });
    }

    return {
      flipped,
      skipped,
      flippedTriangles: flipped.reduce((sum, row) => sum + row.triangles, 0),
      skippedTriangles: skipped.reduce((sum, row) => sum + row.triangles, 0),
    };
  };
}

export const SINGLE_SIDE_REPORT_SCHEMA = 'spaceface.singleSideWatertightOpaque.v1';
