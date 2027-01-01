// Legacy modular bridges. The modules fit different ship classes, so
// preserve their mounts, authored names and material groups.
// Each detail is seated at the surface it describes, in model space.
import { Matrix4, Vector3 } from 'three';
import { expandPositionRange } from './shipTierSurfaces.mjs';

const sides = [-1, 1];

function dome(get, level, nodeAt) {
  // Seat the bottom course inside the faceted gasket. Its old forward
  // edge protruded through the metal when the sill was seen edge on.
  const node = nodeAt('Dome_Glass'), [p] = node.getMesh().listPrimitives();
  const world = new Matrix4().fromArray(node.getWorldMatrix()), local = world.clone().invert();
  expandPositionRange(p);
  const pos = p.getAttribute('POSITION'), v = new Vector3();
  for (let i = 0; i < pos.getCount(); i++) {
    v.fromArray(pos.getElement(i, [])).applyMatrix4(world);
    if (v.y > .866) continue;
    const scale = 1 - (.866 - v.y) * .104;
    v.x = 1.25 + (v.x - 1.25) * scale;
    v.z *= scale;
    pos.setElement(i, v.applyMatrix4(local).toArray());
  }
  const sill = get('Dome_Mount_Collar', true);
  const hoop = get('cockpit_dome_Material_Accent_Merged', true);
  const rail = get('cockpit_dome_Material_Mechanical_Merged', true);
  // Ellipse under the lip of the original glass.
  const ring = (w, r) => Array.from({ length: 24 }, (_, i) => {
    const a = i * Math.PI / 12;
    return [r * Math.cos(a), w * Math.sin(a)];
  });
  sill.sweep(1, [1.2, 0, 0], [
    [-.08, ring(1.76, 1.28)], [.16, ring(2.3, 1.593)],
    [.393, ring(2.3, 1.621)], [.596, ring(2.3, 1.621)],
  ]);
  // A gimbal boot under the pressure seal, where the old ring passed
  // straight through the bottom of the mount.
  get('DET_collar_seam', true).section(1, [1.21, 0, 0], [
    [-1.15, .446, .663, .225], [-.52, .846, 1.085, .273],
    [-.281, .846, 1.356, .319], [.09, 1.09, 1.49, .31],
  ]);
  const point = (a, x, r) => [x, .38 + 1.35 * r * Math.cos(a), 1.56 * r * Math.sin(a)];
  for (let i = -8; i < 8; i++) {
    const a = i * Math.PI / 16, b = a + Math.PI / 16;
    const a1 = point(a, .91, 1.04), a2 = point(a, 1.236, 1.045);
    const b1 = point(b, .91, 1.04), b2 = point(b, 1.236, 1.045);
    hoop.face([a1, b1, b2, a2]);
    hoop.face([a1, point(a, .91, .956), point(b, .91, .956), b1]);
    hoop.face([a2, b2, point(b, 1.236, .956), point(a, 1.236, .956)]);
  }
  rail.section(0, [0, 1.687, 0], [
    [.314, .087, .172, .053], [.757, .317, .247, .101],
    [1.114, .423, .246, .101], [1.771, .073, .122, .054],
  ]);
  for (const d of sides) {
    const rib = get('DET_frame_rib_' + (d < 0 ? 'L' : 'R'), true);
    const side = t => {
      const angle = t * Math.PI / 2;
      return [1.22 - 2.17 * Math.sin(angle), .379 + .961 * Math.cos(angle), d * 1.179 * Math.cos(angle)];
    };
    for (let i = 0; i < 7; i++) rib.beam(side(i / 7), side((i + 1) / 7), .094, 1, 5);
    rail.beam([-.45, .222, d * .98], [.942, .267, d * 1.48], .148, 1, 5);
    const hub = get('DET_mount_bolt' + (d > 0 ? '.001' : ''), true);
    hub.radial(2, [1.06, .441, d * 1.49], [[-.13, .267], [.13, .267]], 10);
  }
  get('DET_core_stencil', true).box([1.076, 1.994, -.157], [.208, .052, .173]);
  get('DET_glass_scratch', true).box([1.068, 2.025, 0], [.121, .067, .297]);
}

function slab(get, level, nodeAt) {
  // The glass originally sampled the same rust-coloured sheet as the
  // armour, at full roughness. Retain its texture and give it the cool
  // smoked response of the recessed bridge. Only this module uses it.
  const pane = nodeAt('cockpit_slab_Material_Glass_Merged').getMesh().listPrimitives()[0].getMaterial();
  pane.setBaseColorFactor([.19, .61, .94, 1]).setRoughnessFactor(.235)
    .setEmissiveFactor([.003, .019, .027]);
  const belt = get('Slab_Bridge_Block', true);
  const roof = get('cockpit_slab_Material_Mechanical_Merged', true);
  const glass = get('cockpit_slab_Material_Glass_Merged', true);
  // Armoured hopper with a dark wraparound viewport, broad rear armour
  // and a visor cut back at both corners to reveal the laminated edge.
  belt.section(0, [0, .475, 0], [
    [-.8, .216, .91, .109], [-.16, .52, 1.351, .247],
    [2.39, .52, 1.7, .337], [3.34, .413, 1.578, .26], [3.991, .202, 1.012, .16],
  ]);
  belt.section(0, [0, 1.042, 0], [
    [-.61, .246, 1.09, .137], [.211, .547, 1.5, .23],
    [1.741, .552, 1.554, .183], [2.207, .422, 1.2, .183],
  ]);
  glass.section(0, [0, 1.087, 0], [
    [1.68, .379, 1.458, .102], [2.603, .459, 1.651, .144],
    [3.324, .38, 1.612, .122], [4.055, .272, .874, .085],
  ]);
  roof.section(0, [0, 1.486, 0], [
    [-.388, .088, .903, .043], [.357, .31, 1.635, .136],
    [2.149, .324, 1.85, .145], [3.17, .182, 1.433, .086], [3.393, .093, .686, .062],
  ]);
  for (const d of sides) {
    const seam = get('DET_panel_seam_' + (d < 0 ? 'L' : 'R'), true);
    seam.beam([1.87, .663, 1.541 * d], [2.373, 1.528, 1.742 * d], .11, 1, 4);
    seam.beam([3.406, .773, 1.49 * d], [3.057, 1.549, 1.691 * d], .075, 1, 4);
    belt.beam([-.219, .973, 1.339 * d], [1.98, .925, 1.568 * d], .154, 1, 5);
    get('DET_mount_bolt' + (d > 0 ? '.001' : ''), true)
      .radial(2, [.376, 1.087, d * 1.432], [[-.188, .211], [.188, .211]], 8);
  }
  get('DET_wiper_scar', true).beam([3.992, .829, 0], [3.337, 1.476, 0], .082, 1, 4);
  const grille = get('DET_vent_grille_detail', true);
  // A comb of deep defroster fins along one shoulder and an offset
  // service stripe. No indicator or illuminated window on the roof.
  for (let i = 0; i < 5; i++) grille.box([.38 + i * .241, 1.769, .735], [.141, .082, .894]);
  get('DET_belt_stencil', true).box([1.872, 1.796, -.738], [.082, .027, 1.031])
    .box([1.688, 1.796, -.962], [.084, .027, .586]);
  get('DET_rust_streak', true).beam([-.47, 1.24, -.665], [.32, 1.706, -.82], .118);
  get('DET_laminate_scratch', true).box([2.7, 1.685, 0], [.431, .134, 1.89]);
  get('DET_dock_scuff', true).box([2.762, 1.747, 0], [.115, .057, 1.545]);
}

function recessed(get) {
  const skirt = get('cockpit_recessed_Material_Hull_Merged', true);
  const hood = get('cockpit_recessed_Material_Mechanical_Merged', true);
  const trim = get('cockpit_recessed_Material_Accent_Merged', true);
  const slit = get('Recessed_Sensor_Slit', true);
  skirt.section(0, [0, .237, 0], [
    [-.9, .131, .51, .072], [.229, .326, 1.272, .159],
    [1.818, .393, 1.567, .199], [3.693, .371, 1.654, .193], [4.81, .117, .675, .069],
  ]);
  slit.section(0, [0, .67, 0], [
    [1.16, .186, .798, .047], [2.689, .255, 1.628, .113],
    [3.61, .189, 1.565, .088], [4.604, .162, .586, .035],
  ]);
  hood.section(0, [0, .819, 0], [
    [-.383, .173, .556, .079], [.598, .35, 1.203, .156], [1.925, .361, 1.75, .136],
    [3.316, .209, 1.59, .086], [4.39, .046, .545, .025],
  ]);
  for (const d of sides) {
    trim.beam([1.288, .464, d * 1.353], [1.864, .886, d * 1.608], .147, 1, 5);
    skirt.beam([1.68, 1.071, d * 1.207], [3.76, .867, d * .685], .106, 1, 4);
  }
  get('DET_armor_brow', true).beam([.636, .836, 0], [3.76, .882, 0], .198, 1, 4);
  get('DET_mount_collar', true).section(0, [0, .451, 0], [
    [-.75, .214, .459, .091], [.481, .439, .904, .225],
  ]);
  get('DET_stencil_quiet', true).box([.361, 1.065, -.009], [.329, .093, .966]);
  get('DET_mount_bolt', true).radial(1, [.017, 0, 0], [[.723, .202], [1.106, .184]], 8);
  get('DET_dash_panel', true).box([2.746, 1.06, 0], [.35, .07, 1.613]);
  get('DET_sensor_cluster', true).box([4.419, .62, 0], [.398, .198, .2]);
}

export const bridgeFittings = [
  ['SF_COCKPIT_DOME', dome],
  ['SF_COCKPIT_SLAB', slab],
  ['SF_COCKPIT_RECESSED', recessed],
];
