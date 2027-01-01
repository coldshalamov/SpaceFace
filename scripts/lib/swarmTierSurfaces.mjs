import { Matrix4, Ray, Triangle, Vector3 } from 'three';
import { MeshoptSimplifier } from 'meshoptimizer';
import { appendVertices, expandPositionRange, splitTierFace } from './shipTierSurfaces.mjs';

const families = new Map([
  ['SF_SWARM_PICKET', 'picket'], ['SF_SWARM_WARDEN', 'warden'], ['SF_SWARM_ANCHOR', 'anchor'], ['SF_SWARM_JACKAL', 'jackal'],
  ['SF_WHOLESHIP_ASHLINE_LODE', 'lode'], ['SF_WHOLESHIP_ASHLINE_LODE_VAEL', 'vael'],
]);

function drawFor(node) {
  const mesh = node?.getMesh();
  if (!mesh || node.getSkin() || mesh.listPrimitives().length !== 1 || mesh.getWeights().length
    || mesh.listParents().some(parent => parent !== node && parent.propertyType === 'Node')) return null;
  const [p] = mesh.listPrimitives();
  if (!p.getIndices() || p.listTargets().length || p.getMode() !== 4) return null;
  const world = new Matrix4().fromArray(node.getWorldMatrix());
  return { p, world, local: world.clone().invert(), rows: [], indices: [] };
}

// These Forge leaves share one rigid pivot with uniform decode transforms.
// Cut the existing faces in place. No decals, extra materials or siblings
// attached to another moving part, even when the old stripe was lost.
function stripe(skin, accent, eligible, distance, cuts, colors) {
  const draws = skin === accent ? [skin] : [skin, accent];
  if (skin !== accent) {
    expandPositionRange(skin.p);
    expandPositionRange(accent.p);
  }
  function emit(face, painted) {
    if (face.length < 3) return;
    const draw = painted ? accent : skin;
    const base = draw.p.getAttribute('POSITION').getCount() + draw.rows.length;
    for (const vertex of face) {
      const point = new Vector3().fromArray(vertex.POSITION).applyMatrix4(draw.local);
      const row = { ...vertex, POSITION: point.toArray() };
      if (colors) row.COLOR_0 = colors[painted ? 1 : 0];
      draw.rows.push(row);
    }
    for (let i = 2; i < face.length; i++) draw.indices.push(base, base + i - 1, base + i);
  }
  for (const draw of draws) {
    const { p, world, indices } = draw;
    const pos = p.getAttribute('POSITION'), idx = p.getIndices().getArray();
    for (let i = 0; i < idx.length; i += 3) {
      const ids = [idx[i], idx[i + 1], idx[i + 2]];
      const points = ids.map(j => new Vector3().fromArray(pos.getElement(j, [])).applyMatrix4(world));
      if (!eligible(points, draw) || new Triangle(...points).getNormal(new Vector3()).y < .3) {
        indices.push(...ids);
        continue;
      }
      let face = ids.map((j, k) => ({
        POSITION: points[k].toArray(), NORMAL: p.getAttribute('NORMAL').getElement(j, []),
        TEXCOORD_0: p.getAttribute('TEXCOORD_0').getElement(j, []),
        TANGENT: p.getAttribute('TANGENT')?.getElement(j, []) || [1, 0, 0, 1],
      }));
      for (const [j, cut] of cuts.entries()) {
        const [left, right] = splitTierFace(face, distance, cut);
        emit(left, j % 2);
        face = right;
      }
      emit(face, false);
    }
  }
  for (const { p, rows, indices } of draws) appendVertices(p, rows, indices);
}

function fitVane(nodes, prefix, height, distance, width) {
  const skin = drawFor(nodes.get(prefix + 'Hull'));
  // Some starboard tiers never had an emitter draw. Carry the same
  // marking in the pale alloy already mounted on that wing.
  const light = drawFor(nodes.get(prefix + 'Lights_Cyan'));
  const accent = light || drawFor(nodes.get(prefix + 'Armor'));
  if (!skin || !accent) return;
  const half = width * (light ? .5 : .67);
  // Some light triangles spilled down a bevel. Recut those too, without
  // ever recoloring the separate alloy blocks on the unlit vanes.
  stripe(skin, accent, (vs, draw) => draw === light ? vs.some(v => v.y >= height - .03)
    : vs.every(v => Math.abs(v.y - height) < .012),
    distance, [-half, half]);
}

// Current Forge exports can keep all three ram chevrons at distance. Look
// straight down just inside and just outside every edge before cutting the
// same edges again. `paint` is the painted red channel of this finish.
function keepsChevrons({ p, world }, sweep, bands, half, paint) {
  const position = p.getAttribute('POSITION'), color = p.getAttribute('COLOR_0');
  const idx = p.getIndices().getArray(), faces = [];
  for (let i = 0; i < idx.length; i += 3) {
    const points = [0, 1, 2].map(j =>
      new Vector3().fromArray(position.getElement(idx[i + j], [])).applyMatrix4(world));
    if (points.some(v => v.x > 3.3)) faces.push([idx[i], points]);
  }
  const ray = new Ray(new Vector3(), new Vector3(0, -1, 0)), hit = new Vector3();
  function painted(x, z) {
    ray.origin.set(x, 10, z);
    let y = -Infinity, red = null;
    for (const [j, [a, b, c]] of faces) {
      if (!ray.intersectTriangle(a, b, c, true, hit) || hit.y <= y) continue;
      y = hit.y;
      red = color.getElement(j, [])[0];
    }
    return red != null && Math.abs(red - paint) < .002;
  }
  // The ram narrows before the last band reaches its shoulder.
  return bands.every((x, i) => (i < bands.length - 1 ? [-1.5, -.7, -.2, .2, .7, 1.5] : [-.7, -.2, .2, .7])
    .every(z => [-half - .05, -half + .05, 0, half - .05, half + .05]
      .every((d, k) => painted(x + d - sweep * Math.abs(z), z) === (k > 0 && k < 4))));
}

export async function fitSwarmTierSurfaces(document, assetId, reducePanel) {
  const family = families.get(assetId);
  if (!family) return;
  const nodes = new Map(document.getRoot().listNodes().map(node => [node.getName(), node]));
  const ram = family === 'lode' || family === 'vael';
  await MeshoptSimplifier.ready;
  for (const level of [1, 2]) {
    const prefix = 'LOD' + level + '_';
    const body = ram ? prefix + 'MOTION_HULL_CORE_' : prefix;
    const panels = ram ? ['Hull', 'Mechanical'] : ['Armor', 'Mechanical', 'MechanicalDark'];
    // Keep the Picket's banded lids and engine block untouched.
    if (family === 'picket') {
      for (const key of ['Mechanical', 'MechanicalDark']) {
        const draw = drawFor(nodes.get(prefix + key));
        if (draw) reducePanel(draw.p, level === 1 ? .68 : .57, level === 1 ? .004 : .008, .41);
      }
      continue;
    }
    if (family === 'warden') {
      for (const side of ['PORT', 'STARBOARD']) {
        panels.push('MOTION_WARDEN_SHIELD_' + side + '_Armor', 'MOTION_WARDEN_SHIELD_' + side + '_Hull');
      }
    }
    for (const key of panels) {
      const draw = drawFor(nodes.get(body + key));
      if (!draw) continue;
      // At distance, trade tiny bevels on the stationary machinery
      // for the readable outline of the brake, rack and projector brows.
      if (!ram && key.startsWith('Mechanical')) {
        if (level === 2) reducePanel(draw.p, .58, .009, .33);
        else reducePanel(draw.p, .55, .005, .4);
      } else {
        reducePanel(draw.p, level === 1 ? .70 : .77, .003, .45);
      }
    }
    if (ram) {
      const skin = drawFor(nodes.get(body + 'Hull'));
      if (!skin) continue;
      // Forge ashline_lode.py, three .45 m bands at x = 6.2, 7.6, 9.0.
      // Vertex colors are multipliers for the distinct oxide and Vael finishes.
      const colors = family === 'vael' ? [[5, 6, 8], [16, 200, 151]] : [[3, 7, 191], [255, 255, 255]];
      if (keepsChevrons(skin, .62, [6.2, 7.6, 9], .265, colors[1][0] / 255)) continue;
      stripe(skin, skin, vs => vs.every(v => v.x > 3.3 && Math.abs(v.z) < 2.35)
        && vs.some(v => v.x > 5.75), v => v.POSITION[0] + .62 * Math.abs(v.POSITION[2]),
      [6.2, 7.6, 9].flatMap(x => [x - .265, x + .265]), colors.map(rgb => rgb.map(c => c / 255)));
    } else if (family === 'anchor') {
      fitVane(nodes, prefix + 'MOTION_ANCHOR_VANE_FORE_', .78, v => v.POSITION[0] - 5.6, .15);
      for (const side of ['PORT', 'STARBOARD']) {
        fitVane(nodes, prefix + 'MOTION_ANCHOR_VANE_' + side + '_', .67,
          v => v.POSITION[0] + 5.6 - .4 * (Math.abs(v.POSITION[2]) - 3), .16);
      }
    } else if (family === 'warden') {
      // The long graphite centerline had collapsed into a single fleck
      // on the nose. Split the five remaining deck faces at its edges.
      const deck = drawFor(nodes.get(prefix + 'Hull')), band = drawFor(nodes.get(prefix + 'Livery'));
      if (deck && band) stripe(deck, band, () => true, v => v.POSITION[2], [-.14, .14]);
      for (const side of ['PORT', 'STARBOARD']) {
        fitVane(nodes, prefix + 'MOTION_WARDEN_SHIELD_' + side + '_', .55,
          v => v.POSITION[0] - .72 * (Math.abs(v.POSITION[2]) - 4), .20);
      }
    }
  }
}
