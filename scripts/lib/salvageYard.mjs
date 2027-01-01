import { duct } from './fittingDuct.mjs';
import { Matrix4, Vector3 } from 'three';
import { expandPositionRange } from './shipTierSurfaces.mjs';

// Keep the open gate and diagonal bracing from the salvager's original
// pen. The dark load now sits in a tapered steel hopper between the posts.
function salvageSkip(get, level) {
  const rust = get('deadmetal_rust'), steel = get('BrushedMetal_steel');
  const iron = get('Mechanical'), black = get('MechanicalDark_scorch', true);
  const close = level === 0, near = level < 2;

  black.section(1, [-.8, 0, 0], [[-1.12, 2.22, 4.3, .41], [-.59, 2.52, 4.84, .56],
    [-.24, 2.46, 4.83, .53]]);
  rust.section(1, [-.8, 0, 0], [[-1.79, 2.12, 4.29, .51], [-.69, 3, 5.55, .35],
    [-.48, 3, 5.55, .35]]);
  if (near) {
    black.section(2, [-3.74, -.14, -1], [[-1, .88, .2], [.28, 1.26, .62], [1, .92, .41]]);
    // Uneven plates and cable between the battered case and the torn sheet.
    iron.beam([-1.44, -.48, 1.22], [-.77, .35, 1.66], .24, 1, 6);
    steel.beam([-3.46, -.41, .2], [-2.18, .58, -.46], .21);
    // One bent thrust line still has its ferrule and torn stub.
    iron.beam([-3.83, -.29, .25], [-3.22, 1.07, .47], .43, 1, 7);
    steel.beam([-3.22, 1.07, .47], [-1.83, .52, 1.38], .37, 1, 7);
    rust.beam([-3.34, .86, .43], [-3.17, 1.17, .48], .52, 1, 7);
    rust.section(0, [-2.55, -.12, .84], [[-1.2, .29, .46, .14], [1.13, .52, .89, .19]]);
  }
  for (const side of [-1, 1]) {
    const z = 2.9 * side;
    // Saddle runners leave a clear lifting channel beneath the skip.
    black.section(2, [-.8 + side * 2.93, -1.89, 0], [[-2.48, .68, .41, .12],
      [2.48, .68, .41, .12]]);
    if (near) {
      for (const end of [-1, 1]) {
        const x = -.8 + end * 2.93;
        steel.box([x, -1.52, side * 2.32], [1.5, .19, .58]);
        rust.box([x, -1.92, side * 2.48], [.94, .35, .055]);
      }
      iron.section(0, [-.8, -.75, side * 2.92], [[-4.6, .21, .08, .052],
        [-4.1, .46, .16, .09], [4.1, .46, .16, .09], [4.6, .21, .08, .052]]);
      if (close) {
        for (const x of [-4.36, -2.57, .38, 2.42]) {
          steel.beam([x, -.27, side * 3.04], [x, -1.15, side * 3.04], .115, 1, 4);
        }
      }
    }
    for (const x of [-6, 4.4]) {
      const axis = [x, 0, z];
      steel.section(1, axis, [[2.37, .24, .24], [2.95, .32, .32], [3.13, .32, .32]]);
      if (near) {
        iron.section(1, axis, [[-.88, .37, .37, .12], [-.36, .37, .37, .12], [.17, .32, .32, .09]]);
        if (close) get('Warning').box([x, .15, z], [.61, .22, .61]);
      }
    }
    // The diagonal pair carries hooded lamps. The starboard hinge also
    // carries the red caution strobe above its end cap.
    const x = side === 1 ? -6 : 4.4;
    iron.beam([x, 3.11, z], [x + side * .36, 3.32, z - side * .36], .2);
    steel.section(2, [-.8, -.46, z], [[-.095, 5.23, .16], [.095, 5.23, .16]]);
    if (near) {
      for (const x of [-3.55, 1.98]) {
        rust.beam([x, -.6, z], [x + .6, 1.88, z], .12, 1, 4);
      }
    }
  }
  iron.radial(1, [4.4, 0, -2.9], [[3.21, .23], [3.56, .18]], near ? 8 : 5);
  iron.beam([-6.08, 2.09, -2.85], [-6.72, 2.09, -2.58], .16);
}

// Concord scanner. Preserve the two clear edges of the centre lane and
// the authored direction of the read heads. The old 14 cm stems were
// almost invisible against the ground from a normal flight camera.
function transponderGate(get, level, nodeAt) {
  const shoe = get('Armor'), rail = get('Mechanical');
  const navy = get('Armor_navy'), band = get('Warning');
  const near = level < 2;
  if (level === 0) {
    // Cold enamel on the ribs and detector heads, charcoal behind them.
    const enamel = nodeAt('Armor').getMesh().listPrimitives()[0].getMaterial();
    enamel.setBaseColorFactor([.145, .174, .192, 1]);
  }
  for (const s of [-1, 1]) {
    const pylon = [0, 0, 9.94 * s], post = [0, 0, 4.5 * s];
    if (!near) {
      // Two broad tapers keep the feet and crown, one slim stem under
      // each detector. Retain both dark cheeks framing the scanner.
      shoe.section(1, pylon, [[.34, 1.22, .89, 0], [3.12, .78, .69, 0]]);
      navy.section(1, pylon, [[9.4, .82, .69, 0], [12.72, 1.22, .93, 0]]);
      rail.section(1, post, [[.62, .81, .42, 0], [5.93, .31, .26, 0]]);
      shoe.section(1, post, [[5.22, .5, .32, 0], [5.91, .89, .8, 0], [7.04, .83, .81, 0]]);
      for (const d of [-1, 1]) rail.box([d * .995, 6.4, 4.5 * s], [.086, .97, 1.59]);
      continue;
    }
    shoe.section(1, pylon, [[.34, 1.22, .89, .24], [1.34, 1.15, .85, .28], [3.12, .78, .69, .2]]);
    navy.section(1, pylon, [[9.4, .82, .69, .18], [11.9, 1.28, .98, .26], [12.72, 1.18, .88, .26]]);
    rail.section(1, post, [[.62, .84, .42, .16], [1.66, .63, .38, .12], [5.93, .31, .26, .09]]);
    shoe.section(1, post, [[5.22, .5, .32, .11], [5.91, .89, .8, .18], [7.04, .83, .81, .14]]);
    // Return the leading edge of the crown to the crossbeam.
    shoe.section(2, [0, 12.42, s * 3.39], [[-1.76, .22, .69, .14], [1.76, .22, .69, .14]]);
    band.section(1, post, [[1.54, .7, .42, .14], [1.82, .68, .42, .14]]);
    shoe.section(1, pylon, [[11.26, 1.32, 1, .28], [11.72, 1.34, 1.03, .3]]);
    for (const d of [-1, 1]) {
      const x = .7 * d;
      shoe.box([x, 6.24, 9.6 * s], [.21, 8.4, .58]);
      band.box([x, 2.36, 9.6 * s], [.32, .55, .65]);
      rail.beam([x, 9.1, 9.6 * s], [x, 11.6, 7.06 * s], .22, 1, 4);
      if (level === 0) {
        shoe.beam([x, 11.67, s * 8.84], [x, 11.67, s * 1.53], .18, 1, 4);
        rail.beam([d * .26, 1.47, s * 4.91], [d * .26, 5.78, s * 5.02], .114, 1, 5);
      }
    }
  }
  if (near) {
    // The lit inner strips were recessed completely inside the face plates.
    // Move them inward by 7 cm without changing their colour or radiance.
    const node = nodeAt('Lights_Cyan'), p = node.getMesh().listPrimitives()[0];
    const world = new Matrix4().fromArray(node.getWorldMatrix());
    const local = world.clone().invert(), v = new Vector3();
    expandPositionRange(p);
    const pos = p.getAttribute('POSITION');
    for (let i = 0; i < pos.getCount(); i++) {
      v.fromArray(pos.getElement(i, [])).applyMatrix4(world);
      if (Math.abs(v.z) < 8.6) continue;
      v.z -= Math.sign(v.z) * .07;
      pos.setElement(i, v.applyMatrix4(local).toArray());
    }
  }
}

// Civic pump house. Keep its roof clear of a second storey. Two squat
// condensers share an insulated supply, with service access from the pad.
function utilityModule(get) {
  const metal = get('lugs', true), fascia = get('vent');
  const shade = [.12, .15, .17], steel = [.37, .41, .45];
  for (const x of [-2.19, 2.19]) {
    for (const z of [-1.56, 1.56]) {
      // Cast tie-downs with a chamfered toe in place of solid cubes.
      metal.section(1, [x, 0, z], [[1.56, .34, .26, .12], [1.87, .34, .26, .12],
        [2.09, .18, .19, .08]], steel);
    }
    // Slide couplings grip the pipes at the ribs, inside the tie-downs.
    for (const z of [-1.2, -.7]) metal.radial(0, [x * .77, 1.87, z], [[-.11, .21], [.11, .21]], 6, shade);
  }

  // An offset turbine and a pitched cooling rack share one cast bed.
  // Keep the coolant hoses visible along the rear.
  const roof = get('band', true);
  roof.section(1, [0, 0, 0], [[.96, 2.03, 3.03, .26], [1.37, 2.03, 3.03, .26],
    [1.5, 1.97, 2.97, .32]], .61);
  const core = get('radfin_a', true), rack = get('radfin_b', true);
  const axis = [-.98, 0, .39];
  fascia.section(1, [0, 0, .3], [[1.66, 1.05, 2.11, .38], [2.02, .89, 1.9, .46]], shade);
  core.radial(1, axis, [[1.88, .98], [2.3, .88], [2.45, .77]], 12, shade);
  core.radial(1, axis, [[2.37, .73], [2.47, .73]], 12, .065);
  duct(metal, axis, [[2.33, .89], [2.57, .8], [2.57, .728], [2.38, .718]], 12, 0, Math.PI * 2, 1);
  metal.radial(1, axis, [[2.38, .24], [2.57, .19]], 8, steel);
  for (let i = 0; i < 7; i++) {
    const a = i * Math.PI * 2 / 7;
    const blade = (radius, offset, y) => [axis[0] + radius * Math.sin(a + offset), y,
      axis[2] + radius * Math.cos(a + offset)];
    // Close each stamped vane. An open sheet forces the whole shared
    // armor finish to render back faces, even on the walls and cooler.
    const top = [blade(.16, 0, 2.48), blade(.65, .25, 2.48), blade(.67, .7, 2.51), blade(.16, .55, 2.51)];
    const underside = top.map(([x, y, z]) => [x, y - .032, z]);
    rack.face(top, .52);
    rack.face([...underside].reverse(), shade);
    for (let j = 0; j < top.length; j++) {
      const next = (j + 1) % top.length;
      rack.face([top[next], top[j], underside[j], underside[next]], steel);
    }
  }
  rack.section(1, [1, 0, .31], [[1.94, .76, .94, .21], [2.29, .69, .89, .21],
    [2.85, .37, .72, .17]], shade);
  for (const x of [.43, .81, 1.19, 1.57]) {
    rack.section(1, [x, 0, .31], [[2.12, .8, .086], [3, .39, .086]], [.4, .47, .52]);
  }
  metal.box([1, 2.17, 1.06], [1.58, .11, .09], steel);
  // A rain shield over the crew entrance and recessed filter louvers.
  roof.section(2, [-1.4, .33, 0], [[1.94, .78, .15, .07], [2.21, .68, .08, .04]], .54);
  metal.box([-1.4, -1.46, 2.05], [1.34, .12, .28], steel);
  for (const height of [.23, .55, .87]) metal.box([.79, height, 2.18], [1.18, .055, .075], steel);
  for (const x of [-.61, .18]) fascia.box([x, -1.09, 2.1], [.12, .49, .07], shade);
}

// The Quiet opened a civilian freighter along its dorsal seam. The
// artificial guide lights remain absolutely straight. Everything attached
// to the old hull has been peeled up in the direction of the cut.
function funnel(get, level, nodeAt) {
  const node = nodeAt('deadmetal_faded'), p = node.getMesh().listPrimitives()[0];
  const world = new Matrix4().fromArray(node.getWorldMatrix());
  const pos = p.getAttribute('POSITION'), point = new Vector3(), index = p.getIndices();
  // The two stock lids share the paint on the intact nose. They lie
  // entirely aft of the gap between the bow at -19.8 and the cut at -18.75.
  const bow = Array.from({ length: pos.getCount() }, (_, i) =>
    point.fromArray(pos.getElement(i, [])).applyMatrix4(world).x < -19.2);
  const ids = index.getArray(), keep = [];
  for (let i = 0; i < ids.length; i += 3) {
    const a = ids[i], b = ids[i + 1], c = ids[i + 2];
    if (bow[a] !== bow[b] || bow[a] !== bow[c]) throw new Error('Funnel bow crosses the cut');
    if (bow[a]) keep.push(a, b, c);
  }
  p.setIndices(index.clone().setArray(new ids.constructor(keep)));
  const skin = get('deadmetal_faded', false, true);
  const dark = get('deadmetal_deep'), iron = get('deadmetal'), rust = get('deadmetal_rust');
  const cut = get('BrushedMetal'), near = level < 2;
  iron.section(0, [-19.5, 1.1, 0], [[-.85, 2.7, 3.37, .63], [.93, 2.87, 3.1, .56]]);
  if (near) rust.box([14.82, 3.46, 0], [.44, .66, 7.68]);
  for (const side of [-1, 1]) {
    // Station heights follow the original envelope. The two ragged lips
    // diverge at the stern instead of repeating the same damaged panel.
    const rows = side > 0
      ? [[-18.75, .68], [-16.5, 1], [-10, .93], [-9.4, .58], [-8.8, .95], [1, .87],
        [3.4, .39], [4, .82], [10.6, 1], [11.2, .54], [14.75, .27]]
      : [[-18.75, .92], [-13.3, 1], [-12.9, .46], [-11, .8], [-5.2, .78], [-3.7, .96],
        [5, .99], [5.6, .38], [8.9, .7], [13.3, .34], [14.75, .52]];
    const root = x => 5.15 - .017 * (x + 18.75);
    const edge = (x, h) => [x, root(x) + (8.692 - root(x)) * h, (3.03 + 3.205 * h) * side];
    // Keep the uneven stern and both major notches visible in silhouette.
    const outline = near ? rows : (side > 0 ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 10] : [0, 1, 2, 3, 6, 7, 8, 10]).map(i => rows[i]);
    skin.sweep(0, [0, 0, 0], outline.map(([x, h]) => {
      const [, y, z] = edge(x, h);
      const ring = [[root(x), 3.03 * side], [y, z], [y - .24, z + .3 * side], [root(x) - .38, 3.4 * side]];
      return [x, side > 0 ? ring : ring.reverse()];
    }), 1);
    if (near) {
      for (const i of level === 0 ? [1, 2, 4, 6, 8] : [1, 4, 8]) {
        const [x, h] = rows[i];
        const tip = edge(x, h * .87);
        tip[1] += .21;
        cut.beam([x, root(x), 3.25 * side], tip, .165, 1, 4);
        rust.beam([x, -.3, side * 3.55], [x, root(x), side * 3.4], .32, 1, 5);
      }
    }
    // The far strips are single faces. Seat the channels slightly
    // deeper there so the opaque backing never draws over the light.
    for (const y of [1.55, 3.85]) dark.box([3.08, y, side * 2.67], [21.45, .38, .2]);
    dark.box([2.95, near ? .73 : .744, side * 1.35], [21.32, .18, .33]);
    dark.box([-10.6, .651, side * 1.2], [.45, .22, .47]);
    if (near) {
      cut.beam([14.73, 2.98, side * 2.12], [15.66, 3.57, side * 1.55], .37, 1, 6);
      rust.beam([14.84, .78, side * 3.54], [15.74, 1.1, side * 3.09], .44, 1, 6);
    }
  }
}

export const salvageYard = [
  ['SF_PLACE_PROTEUS_FUNNEL', funnel],
  ['place_utility_module', utilityModule],
  ['place_transponder_gate', transponderGate],
  ['place_scrap_cage', salvageSkip],
];
