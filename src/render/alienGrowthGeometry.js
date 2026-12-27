import {
  buildLoftedLobeData, createFoldedTorusGeometry, createSculptedCarapaceGeometry, mergePartsGeometry,
} from './faunaOpenGeometry.js';

// The yard grew around the pressure machinery. The tendons run in pairs,
// the valves fold over a slit and the oldest organs still have a socket
// where the dry dock used to be. All dimensions are in prop radii.
const TAU = 2 * Math.PI;
const lobe = (path, rings = 7, sides = 6, depth = .14) =>
  buildLoftedLobeData(path, { rings, sides, depth, folds: 3, phase: 1.8 });

// Bend the centreline in a radial plane, then sweep it across the tangent.
function rib(angle, path, rings = 7) {
  const c = Math.cos(angle), s = Math.sin(angle);
  return lobe(path.map(([r, y, bend, width, thickness]) =>
    [c*r - s*bend, y, s*r + c*bend, width, thickness]), rings, 5);
}

function tendons(cable, hanging) {
  const parts = [];
  for (let i = 0; i < (cable ? 3 : 5); ++i) {
    const side = i % 2 ? -1 : 1, a = i * 2.41;
    const h = (hanging ? 1.12 : 1.61) * (1 - .09*i);
    parts.push(rib(a, [
      [.9, -.12, -.12, .05, .08],
      [.6, .04, 0, .18, .13],
      [.21, .23*h, .11*side, .12, .12],
      [.16, .68*h, .26*side, .1, .08],
      [hanging ? .64 : .5, h, .11, .095, .072],
      [hanging ? .91 : .73, h*(hanging ? .61 : .96), -.11, .04, .031],
      [hanging ? .77 : .9, h*(hanging ? .37 : 1.12), -.17, .014, .014],
    ], 9));
  }
  return mergePartsGeometry(parts);
}

function lungs(chimney) {
  const parts = [];
  // Broken trumpet stalks grow up past the incandescent gill.
  for (let i = 0; i < 3; ++i) {
    const h = (chimney ? 2.04 : 1.72) * (1 - .12*i);
    parts.push(rib(i*TAU/3 + .62, [
      [.76, -.14, -.04, .11, .15],
      [.46, .09, .15, .26, .23],
      [.24, h*.31, .18, .32, .34],
      [.31, h*.67, .04, .34, .22],
      [.24, h*.92, -.06, .19, .145],
      [chimney ? .52 : .13, h, -.1, .06, .09],
    ], 9));
  }
  return mergePartsGeometry(parts);
}

function gills() {
  const parts = [];
  for (let i = 0; i < 3; ++i) {
    const h = 1.65 - i*.17;
    parts.push(rib(i*TAU/3 + 1.53, [
      [.33, .32, .18, .025, .02],
      [.4, h*.56, .16, .075, .052],
      [.34, h*.73, .06, .065, .047],
      [.15, h, -.05, .03, .03],
    ], 5));
  }
  return mergePartsGeometry(parts);
}

function husk() {
  const parts = [];
  for (let i = 0; i < 5; ++i) {
    const height = 1.15 - .13 * (i % 3);
    parts.push(rib(i*TAU/5, [
      [.12, -.17, -.11, .11, .16],
      [.48, .03, .06, .23, .21],
      [.58, .42, .24, .195, .16],
      [.43, height*.82, .32, .17, .115],
      [.2, height, .24, .045, .034],
    ]));
  }
  return mergePartsGeometry(parts);
}

function heart() {
  return mergePartsGeometry([lobe([
    [0, .04, 0, .25, .26], [.1, .3, .04, .46, .39],
    [0, .69, 0, .49, .43], [-.17, .85, -.07, .23, .23],
    [-.14, 1.04, .01, .16, .11],
  ], 9, 11, .2)]);
}

function follicles() {
  const parts = [];
  for (let i = 0; i < 5; ++i) {
    const h = .69 - .082*i;
    parts.push(rib(i*2.4, [
      [.12, -.07, .05, .1, .09],
      [.35, h*.4, -.04, .25, .19],
      [.49, h*.74, 0, .21, .16],
      [.52, h, .04, .06, .07],
    ], 5));
  }
  return mergePartsGeometry(parts);
}

function membrane(mirror) {
  const fold = (r, a) => .18*r*Math.cos(4*a + r) + .14*r*Math.sin(2*a);
  return createSculptedCarapaceGeometry({
    rx: .94, rz: .79, radialRings: 5, sides: 20, lobeFreq: 6, lobeAmp: mirror ? .045 : .16,
    dorsalY: (r, a) => fold(r, a) + .21*(1-r*r),
    ventralY: (r, a) => fold(r, a) - .11*(1-r*r),
  });
}

function lamellae(flat, fan) {
  const parts = [];
  for (let i = 0; i < 6; ++i) {
    const a = fan ? -1.5 + .56*i : i*2.41;
    const h = (flat ? .44 : 1.73) * (1 - .057*i);
    parts.push(rib(a, [
      [.06, -.15, 0, .095, .15],
      [.22, .15*h, .05, .15, .19],
      [.53, .43*h, -.17, .19, .126],
      [.84, .78*h, -.12, .09, .055],
      [flat ? .93 : .72, h, .11, .018, .02],
    ], 6));
  }
  return mergePartsGeometry(parts);
}

function collar() {
  return createFoldedTorusGeometry({ R:.64, tubeRx:.24, tubeRy:.25, majorSegs:28, minorSegs:8,
    majorFolds:7, majorAmp:.1, minorFolds:3, minorAmp:.19, waveY:.14, waveFreq:3 });
}

function knot() {
  const parts = [];
  for (let i = 0; i < 3; ++i) {
    parts.push(rib(i*TAU/3, [
      [.23, .02, -.35, .15, .14], [.56, .23, .13, .21, .17],
      [.22, .66, .47, .18, .21], [-.12, 1.03, .18, .13, .14],
      [-.44, .77, -.32, .16, .15], [-.37, .21, -.11, .15, .13],
    ], 10));
  }
  return mergePartsGeometry(parts);
}

// Each finish is one indexed mesh, shared across sizes and sectors.
// Keep the cable lure separate and the severed crown completely dark.
export function assembleInfestation(id, add) {
  switch (id) {
    case 'nerve_lace':
    case 'false_cable':
      add('rigging', 'sinew', () => tendons(true, true));
      if (id === 'false_cable') add('heart', 'ember', heart, .16, .78, .28, -.17);
      else add('warp', 'bone', () => tendons(true, false), .73);
      break;
    case 'tendril_cluster':
    case 'nerve_bundle':
      add('feelers', 'skin', () => tendons(false, false));
      add('knot', 'sinew', knot, .56);
      break;
    case 'lung_bladder':
    case 'vent_lung':
    case 'spore_chimney':
      if (id === 'spore_chimney') add('flue', 'bone', () => lungs(true));
      else add('lung', 'skin', () => lungs(false));
      add('gills', 'ember', gills);
      break;
    case 'calcified_collar':
      add('socket', 'bone', collar);
      add('socket-inner', 'sinew', () => collar().rotateY(.9), .71);
      break;
    case 'node_bulb_small':
    case 'node_bulb_large':
    case 'red_core': {
      const size = id === 'node_bulb_small' ? .72 : 1;
      add('cage', 'sinew', husk, size);
      add('heart', id === 'red_core' ? 'heart' : 'ember', heart, size);
      break;
    }
    case 'memory_knot':
      add('knot', 'skin', knot);
      add('heart', 'ember', heart, .54, 0, .31, 0);
      break;
    case 'mirror_membrane':
      add('mirror', 'mirror', () => membrane(true));
      break;
    case 'cyst_cluster':
      add('sac', 'sinew', follicles);
      add('heart', 'ember', heart, .34, 0, .23, 0);
      break;
    case 'filament_sheet':
    case 'membrane_patch':
      add('web', 'sinew', () => membrane(false));
      add('sac', 'ember', follicles, .5, 0, .09, 0);
      break;
    case 'silt_root':
      add('ridge', 'skin', () => lamellae(true, false));
      break;
    case 'sensory_fan':
      add('fan', 'skin', () => lamellae(false, true));
      break;
    default:
      add('spurs', id === 'dead_crown' ? 'dead' : 'bone', () => lamellae(false, false));
  }
}
