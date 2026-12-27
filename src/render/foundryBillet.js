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
      const corner = j % 2, island = corner ? seam : panel;
      point(row[j], island, 0, corner ? 1 : base);
      point(row[n], island, 1, corner ? 1 : base);
      point(next[n], island, 1, corner ? 0 : top);
      point(next[j], island, 0, corner ? 0 : top);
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
  return g;
}

// Each slot has a short hot ridge, fading through orange to the cold lip.
// Two raised cheeks under each shoe expose the heat when looking up from
// below the crane. Keep the light out of the middle of a cut-away load.
function clampShoes(hx, hy, hz) {
  const p = [], colors = [], indices = [];
  for (const side of [-1, 1]) for (const end of [-1, 1]) {
    function face(k, a, b, c) {
      if (side === end) indices.push(k + a, k + b, k + c);
      else indices.push(k + a, k + c, k + b);
    }
    function inlay(plane, lo, hi, center, width, heat = 0) {
      const k = p.length / 3, lift = heat ? 1.004 : 1.002;
      function at(u, v, intensity = 0) {
        const a = center + v * width, b = lo + u * (hi - lo);
        if (plane === 0) p.push(side * (b + v * .023) * hx, lift * hy, end * a * hz);
        if (plane === 1) p.push(side * lift * hx, (1.45 - b) * hy, end * a * hz);
        if (plane === 2) p.push(side * a * hx, b * hy, end * lift * hz);
        colors.push(.009 + intensity, .011 + intensity ** 2 * .84, .015 + intensity ** 3 * .62);
      }
      at(0, -1); at(0, 1); at(1, 1); at(1, -1);
      if (!heat) { face(k, 0,1,2); face(k, 0,2,3); return; }
      at(.23, 0, heat * .74); at(.78, 0, heat);
      face(k, 0,1,4); face(k, 4,1,2); face(k, 4,2,5);
      face(k, 5,2,3); face(k, 5,3,0); face(k, 4,5,0);
    }
    inlay(0, .54, .86, .485, .278);
    for (let i = 0; i < 4; i++) {
      inlay(0, .578, .82, .285 + i * .133, .044, .8 + .16 * Math.sin(i * 3.7 + side * end));
    }
    for (const plane of [1, 2]) {
      inlay(plane, .595, .855, .58, .158);
      inlay(plane, .626, .705, .58, .129, .76);
      inlay(plane, .745, .824, .58, .129, .93);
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
