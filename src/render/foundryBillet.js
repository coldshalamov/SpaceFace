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

/**
 * The Foundry crane's steel billet (src/data/foundryArenaPlan.js FOUNDRY_BILLET): a square-section
 * ingot exactly on its floor collider's box (sg02's rock box, half extents 0.78 x 0.8 x 0.86 of the
 * radius), worn bolted steel with a clamp boss and banks of hot vents on the cheeks. The
 * Foundry set hangs the same build (same shared geometry and materials) on the crane's trolley when a
 * round clear takes the live load off the clamp, so the trolley carries it home without a blink.
 */
export function buildFoundryBillet(e) {
  const R = Math.max(6, Number(e.radius) || 40);
  const g = new THREE.Group();
  const hx = 0.78 * R, hy = 0.8 * R, hz = 0.86 * R;
  const body = new THREE.Mesh(getGeometry('foundry:billet:' + R,
    () => casting(hx, hy, hz)), foundryFreightMaterial());
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);
  // The rig can cross the entire firing lane above the pilot. Keep the four
  // glowing clamp shoes as a footprint while the suspended ingot is cut.
  // The loose load always presents the full collider, even on the rope.
  g.setClampCutaway = cut => {
    if (body.visible === !cut) return false;
    body.visible = !cut;
    return true;
  };
  const vents = getGeometry('foundry:billet-vents:' + R, () => clampShoes(hx, hy, hz));
  g.add(new THREE.Mesh(vents, getMaterial('foundry:vent-heat',
    () => new THREE.MeshBasicMaterial({ color: foundryCoreColor(), vertexColors: true }))));
  g.userData.kind = 'prop';
  g.userData.roomToy = 'billet';
  return g;
}

export { foundryFreightMaterial };
