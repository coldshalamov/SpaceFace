// The crane and its loose load share the same mesh and material recipes.
import { getGeometry, getMaterial } from './visualResources.js';
import { foundryCoreColor } from './look.js';
import * as THREE from 'three';
import { STEEL, steelSheetUv, wearSteelSheet } from './arenaSets/foundrySteelSheet.js';
import { SHARED_MATERIAL_ROLE, stampSharedMaterialRole } from './sharedMaterialRoles.js';

/** The one steel every loose Foundry load wears, off the hall's worn sheet. */
const foundryFreightMaterial = () => getMaterial('foundrytoy:freight-steel', () => stampSharedMaterialRole(wearSteelSheet(
  new THREE.MeshStandardMaterial({
    color: 0xe0dcd4, roughness: 1, metalness: 0, envMapIntensity: 0, // a closed hall has no sky to shine on its sides
  })), SHARED_MATERIAL_ROLE.STATION));

// Outside of the casting only. The paired flanges carry the impact load,
// the broad cheeks sit safely inside, and the round ram print is let into
// the top between the four hot shoes. Keep the four flats on the box faces.
function casting(hx, hy, hz) {
  const p = [], uv = [], indices = [];
  function ring(y, r, flat) {
    return [[-flat, y, r], [flat, y, r], [r, y, flat], [r, y, -flat],
      [flat, y, -r], [-flat, y, -r], [-r, y, -flat], [-r, y, flat]];
  }
  function point([x, y, z], island, u, down) {
    p.push(x * hx, y * hy, z * hz);
    uv.push(...steelSheetUv(island, u, down));
  }
  function cap(row, island, bottom) {
    const k = p.length / 3, d = 2 * row[0][2];
    for (const v of row) point(v, island, .5 + v[0] / d, .5 + v[2] / d);
    for (let i = 1; i < 7; i++) {
      if (bottom) indices.push(k, k + i + 1, k + i);
      else indices.push(k, k + i, k + i + 1);
    }
  }
  let row = ring(-1, .89, .74);
  cap(row, STEEL.tooth, true);
  function band(y, radius, span, panel, seam, top = 0, base = 1) {
    const next = ring(y, radius, span);
    for (let j = 0; j < 8; j++) {
      const n = (j + 1) % 8, k = p.length / 3;
      const corner = j % 2;
      // Two red inspection doors face the ends of the line. One carries
      // the shift's chalk mark. The vented shutters stay on the long sides.
      const hatch = panel === STEEL.shutter && j % 4 === 0;
      const island = hatch ? (j === 0 ? STEEL.cheekTagged : STEEL.cheek) : corner ? seam : panel;
      const v0 = corner || hatch ? 1 : base, v1 = corner || hatch ? 0 : top;
      point(row[j], island, 0, v0); point(row[n], island, 1, v0);
      point(next[n], island, 1, v1); point(next[j], island, 0, v1);
      indices.push(k, k+1, k+2, k, k+2, k+3);
    }
    row = next;
  }
  band(-.88, 1, .8, STEEL.rail, STEEL.rolled);
  band(-.66, 1, .8, STEEL.strap, STEEL.tooth);
  band(-.54, .915, .71, STEEL.flange, STEEL.rolled);
  band(.45, .915, .71, STEEL.shutter, STEEL.toothOchre, .04, .755);
  band(.57, 1, .8, STEEL.rail, STEEL.rolled);
  band(.88, 1, .8, STEEL.foot, STEEL.tooth);
  band(1, .89, .76, STEEL.strap, STEEL.rolled);
  band(1, .51, .4, STEEL.flange, STEEL.toothOchre);
  band(.89, .44, .36, STEEL.spoke, STEEL.rolled);
  cap(row, STEEL.hub, false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('uv', new THREE.Uint16BufferAttribute(uv.map(v => Math.round(v * 65535)), 2, true));
  g.setIndex(indices);
  g.computeVertexNormals();
  const normals = g.attributes.normal.array;
  g.setAttribute('normal', new THREE.Int16BufferAttribute(
    Int16Array.from(normals, v => Math.round(v * 32767)), 3, true));
  return g;
}

// Four banks of induction slots stay visible through the crane cutaway.
// Each lip and its bright recess are one continuous surface. The steel
// between slots is the casting itself, including on the foreshortened sides.
function clampShoes(hx, hy, hz) {
  const p = [], colors = [], indices = [];
  for (const side of [-1, 1]) for (const end of [-1, 1]) {
    function slot(plane, at, heat) {
      const k = p.length / 3;
      function face(a, b, c) {
        if (side === end) indices.push(k + a, k + b, k + c);
        else indices.push(k + a, k + c, k + b);
      }
      function vertex(u, v, hot, core = false) {
        // Stagger the top row along the direction of the draw dies. The
        // side peep holes follow the belt round the chamfered corners.
        const lift = core ? 1.008 : 1.004;
        if (plane === 0) {
          p.push(side * (.554 + .274 * u + .016 * v) * hx, lift * hy, end * (at + v * .051) * hz);
        } else {
          const span = .743 - .326 * u;
          const y = plane === 1 ? 1.45 - at - .045 * v : at + .045 * v;
          if (plane === 1) p.push(side * lift * hx, y * hy, end * span * hz);
          else p.push(side * span * hx, y * hy, end * lift * hz);
        }
        const glow = core ? hot * 1.32 : hot;
        colors.push(Math.min(glow, 1), Math.min(hot * glow, 1), Math.min(hot * hot * glow, 1));
      }
      vertex(0, -1, .034); vertex(0, 1, .004);
      vertex(1, 1, .009); vertex(1, -1, .08);
      if (plane === 0) {
        vertex(.18, -.28, heat * .75, true); vertex(.18, .22, heat * .54, true);
        vertex(.83, .22, heat * .81, true); vertex(.83, -.28, heat, true);
        face(0,1,5); face(0,5,4); face(1,2,6); face(1,6,5);
        face(2,3,7); face(2,7,6); face(3,0,4); face(3,4,7);
        face(4,5,6); face(4,6,7);
      } else {
        vertex(.15, 0, heat, true); vertex(.85, 0, heat * .76, true);
        face(0,1,4); face(4,1,2); face(4,2,5);
        face(5,2,3); face(5,3,0); face(4,5,0);
      }
    }
    for (let i = 0; i < 4; i++) {
      slot(0, .286 + .137 * i, [.74, .96, 1, .83][i]);
    }
    for (const plane of [1, 2]) {
      slot(plane, .655, .98);
      slot(plane, .793, .72);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('color', new THREE.Uint8BufferAttribute(colors.map(v => Math.round(255 * v)), 3, true));
  g.setIndex(indices);
  return g;
}

/** The one light every hot part of a Foundry load gives. A vertex's colour says how much of it, and may be more than 1. */
const heatMaterial = () => getMaterial('foundry:vent-heat',
  () => new THREE.MeshBasicMaterial({ color: foundryCoreColor(), vertexColors: true }));

// The white-hot load, as light: near white in the middle of the top, yellow at its edges, and down the sides
// orange and then red as the deck takes the heat. The ordinary load is cold steel with orange slots.
const HOT_TOP = [2.5, 1.95, 0.8], HOT_EDGE = [1.9, 0.95, 0.12], HOT_SIDE = [1.55, 0.52, 0.03], HOT_FOOT = [0.75, 0.13, 0.005];
const HOT_GRID = 4;
/** The glowing block: the load's own box with its top edges broken, and no underside. */
function glowingBlock(hx, hy, hz) {
  const core = foundryCoreColor();
  const p = [], colors = [], indices = [];
  const point = (x, y, z, [r, g, b]) => {
    p.push(x, y, z);
    colors.push(r / core.r, g / core.g, b / core.b);
    return p.length / 3 - 1;
  };
  const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
  const shoulder = 0.9;
  for (let j = 0; j <= HOT_GRID; j++) for (let i = 0; i <= HOT_GRID; i++) {
    const u = 2 * i / HOT_GRID - 1, v = 2 * j / HOT_GRID - 1;
    point(u * hx * shoulder, hy, v * hz * shoulder, mix(HOT_TOP, HOT_EDGE, Math.max(Math.abs(u), Math.abs(v)) ** 3));
  }
  for (let j = 0; j < HOT_GRID; j++) for (let i = 0; i < HOT_GRID; i++) {
    const k = j * (HOT_GRID + 1) + i, down = k + HOT_GRID + 1;
    indices.push(k, down, k + 1, k + 1, down, down + 1);
  }
  const corners = [[-1, 1], [1, 1], [1, -1], [-1, -1]];
  for (let c = 0; c < 4; c++) {
    const pair = [corners[c], corners[(c + 1) % 4]];
    let above = pair.map(([x, z]) => point(x * hx * shoulder, hy, z * hz * shoulder, HOT_EDGE));
    for (const [y, heat] of [[hy * 0.9, HOT_EDGE], [hy * 0.1, HOT_SIDE], [-hy, HOT_FOOT]]) {
      const below = pair.map(([x, z]) => point(x * hx, y, z * hz, heat));
      indices.push(above[0], below[0], below[1], above[0], below[1], above[1]);
      above = below;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(indices);
  return g;
}

/** What the crane grips a white-hot load by: a steel corner on each corner of its top, a shade proud of the block. */
function cornerClamps(hx, hy, hz) {
  const p = [], uv = [], indices = [];
  const proud = 0.03 * hy, tall = 0.36 * hy;
  function box(x0, x1, y0, y1, z0, z1) {
    const at = [[x0, x1], [y0, y1], [z0, z1]];
    // Every face but the one underneath, each wound to face out.
    for (const [axis, end] of [[1, 1], [0, 0], [0, 1], [2, 0], [2, 1]]) {
      const k = p.length / 3, a = (axis + 1) % 3, b = (axis + 2) % 3;
      for (const [i, j] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
        const v = [0, 0, 0];
        v[axis] = at[axis][end];
        v[a] = at[a][i];
        v[b] = at[b][j];
        p.push(...v);
        uv.push(...steelSheetUv(axis === 1 ? STEEL.tooth : STEEL.rolled, i, j));
      }
      indices.push(...(end ? [k, k + 1, k + 2, k, k + 2, k + 3] : [k, k + 2, k + 1, k, k + 3, k + 2]));
    }
  }
  const span = (side, half, long) => (side < 0 ? [-half - proud, -half + long] : [half - long, half + proud]);
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    box(...span(x, hx, 0.44 * hx), hy - tall, hy + proud, ...span(z, hz, 0.17 * hz));
    box(...span(x, hx, 0.19 * hx), hy - tall, hy + proud * 0.9, ...span(z, hz, 0.4 * hz));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('uv', new THREE.Uint16BufferAttribute(uv.map(v => Math.round(v * 65535)), 2, true));
  g.setIndex(indices);
  g.computeVertexNormals();
  g.setAttribute('normal', new THREE.Int16BufferAttribute(
    Int16Array.from(g.attributes.normal.array, v => Math.round(v * 32767)), 3, true));
  return g;
}

/**
 * The Foundry crane's steel billet (src/data/foundryArenaPlan.js FOUNDRY_BILLET): a square-section
 * ingot exactly on its floor collider's box (sg02's rock box, half extents 0.78 x 0.8 x 0.86 of the
 * radius), worn bolted steel with a clamp boss and banks of hot vents on the cheeks. The
 * Foundry set hangs the same build (same shared geometry and materials) on the crane's trolley when a
 * round clear takes the live load off the clamp, so the trolley carries it home without a blink.
 * A load that burns through hulls (`data.burnsThrough`) is the same box, white-hot from edge to edge.
 */
export function buildFoundryBillet(e) {
  const R = Math.max(6, Number(e.radius) || 40);
  const g = new THREE.Group();
  const hx = 0.78 * R, hy = 0.8 * R, hz = 0.86 * R;
  const hot = !!e.data?.burnsThrough;
  const body = hot
    ? new THREE.Mesh(getGeometry('foundry:billet-hot:' + R, () => glowingBlock(hx, hy, hz)), heatMaterial())
    : new THREE.Mesh(getGeometry('foundry:billet:' + R, () => casting(hx, hy, hz)), foundryFreightMaterial());
  body.castShadow = true;
  body.receiveShadow = !hot;
  g.add(body);
  // The rig can cross the entire firing lane above the pilot. Keep the four
  // glowing clamp shoes (or a hot load's steel corners) as a footprint while the suspended ingot is cut.
  // The loose load always presents the full collider, even on the rope.
  g.setClampCutaway = cut => {
    if (body.visible === !cut) return false;
    body.visible = !cut;
    return true;
  };
  if (hot) {
    const clamps = new THREE.Mesh(getGeometry('foundry:billet-clamps:' + R, () => cornerClamps(hx, hy, hz)), foundryFreightMaterial());
    clamps.receiveShadow = true;
    g.add(clamps);
  } else g.add(new THREE.Mesh(getGeometry('foundry:billet-vents:' + R, () => clampShoes(hx, hy, hz)), heatMaterial()));
  g.userData.kind = 'prop';
  g.userData.roomToy = 'billet';
  return g;
}

export { foundryFreightMaterial };
