// The crane and its loose load share the same mesh and material recipes.
import { getGeometry, getMaterial } from './visualResources.js';
import { foundryCoreColor } from './look.js';
import * as THREE from 'three';
import { STEEL, layBoxOnSheet, wearSteelSheet } from './arenaSets/foundrySteelSheet.js';
import { SHARED_MATERIAL_ROLE, stampSharedMaterialRole } from './sharedMaterialRoles.js';

/** The one steel every loose Foundry load wears, off the hall's worn sheet. */
const foundryFreightMaterial = () => getMaterial('foundrytoy:freight-steel', () => stampSharedMaterialRole(wearSteelSheet(
  new THREE.MeshStandardMaterial({
    color: 0xe0dcd4, roughness: 1, metalness: 0, envMapIntensity: 0, // a closed hall has no sky to shine on its sides
  })), SHARED_MATERIAL_ROLE.STATION));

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
    () => layBoxOnSheet(new THREE.BoxGeometry(2 * hx, 2 * hy, 2 * hz), STEEL.hub, STEEL.tooth)), foundryFreightMaterial());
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
  // Pairs of recessed slots in the clamp cheeks. A dark lip falls away to
  // red heat with a few white pinches. The steel between them stays cold.
  const vents = getGeometry('foundry:billet-vents:' + R, () => {
    const positions = [], colors = [], indices = [];
    for (const side of [-1, 1]) for (const end of [-1, 1]) {
      const rail = (x0, z0, x1, z1, r, green, b) => {
        const k = positions.length / 3;
        for (const [u, v] of [[x0,z0], [x0,z1], [x1,z1], [x1,z0]]) {
          positions.push(side * u * hx, hy + .06, end * v * hz);
          colors.push(r, green, b);
        }
        if (side === end) indices.push(k,k+1,k+2, k,k+2,k+3);
        else indices.push(k,k+2,k+1, k,k+3,k+2);
      };
      rail(.61, .345, .99, .93, .011, .014, .018);
      rail(.96, .19, 1, .98, .24, .13, .047);
      rail(.41, .94, .96, .98, .24, .13, .047);
      for (let slot = 0; slot < 4; slot++) {
        const x = side * .8 * hx;
        const z = end * (.43 + slot * .125) * hz;
        for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
          const k = positions.length / 3;
          const heat = (1 - Math.abs(i) * .5) * (1 - .5 * Math.abs(j)) * (.6 + .36 * Math.sin(slot * 5 + side * end));
          positions.push(x + i * .072 * hx + j * .016 * hx, hy + .12, z + j * .026 * hz);
          colors.push(.003 + heat, .004 + heat ** 2, .006 + heat ** 3);
          if (i > -2 && j > -2) indices.push(k - 6, k - 1, k, k, k - 5, k - 6);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    return geo;
  });
  g.add(new THREE.Mesh(vents, getMaterial('foundry:vent-heat',
    () => new THREE.MeshBasicMaterial({ color: foundryCoreColor(), vertexColors: true }))));
  g.userData.kind = 'prop';
  g.userData.roomToy = 'billet';
  return g;
}

export { foundryFreightMaterial };
