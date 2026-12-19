// Reference reconstruction: a pressure sphere, eight glazed service petals, machined optical
// barrels and a reveal-only pump. All dimensions are in head-radius units; +X is the nose.
import * as THREE from 'three';
import { mergeCompatibleGeometries } from './geometryMerge.js';

export const IRON_KRAKEN_MANTLE_HINGE = Object.freeze({ radius: .972, height: .22 });
// Lens front is seated in the white socket in the working pose. Service extension is
// deliberate, bounded travel along a retained telescoping barrel, never an exploded eye.
export const IRON_KRAKEN_OPTIC_RECESS = -.120;
export const IRON_KRAKEN_OPTIC_SCALE = 1.12;
const TAU = Math.PI * 2;
const UP = new THREE.Vector3(0, 1, 0);

function moved(g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  g.rotateX(rx); g.rotateY(ry); g.rotateZ(rz); g.translate(x, y, z); return g;
}
function lathe(points, steps = 32, start = 0, sweep = TAU) {
  return new THREE.LatheGeometry(points.map(p => new THREE.Vector2(p[0], p[1])), steps, start, sweep);
}
function ring(r, tube, y, segments = 48, radial = 4) {
  return moved(new THREE.TorusGeometry(r, tube, radial, segments), 0, y, 0, Math.PI / 2);
}
function merge(parts, name, shared) {
  const flat = parts.map(g => {
    const n = g.index ? g.toNonIndexed() : g;
    if (n !== g) g.dispose();
    n.clearGroups();
    if (!n.attributes.uv) n.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n.attributes.position.count * 2), 2));
    return n;
  });
  const result = mergeCompatibleGeometries(flat);
  for (const g of flat) g.dispose();
  if (!result) throw new Error('Kraken hull geometry mismatch: ' + name);
  return shared(result, name);
}
function axis(g, direction, center) {
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, direction.clone().normalize()));
  g.translate(center.x, center.y, center.z); return g;
}
function frameBox(sx, sy, sz, radialDir, tangentDir, center) {
  const upDir = new THREE.Vector3().crossVectors(tangentDir, radialDir).normalize();
  const basis = new THREE.Matrix4().makeBasis(radialDir, upDir, tangentDir);
  const g = new THREE.BoxGeometry(sx, sy, sz);
  g.applyMatrix4(basis);
  g.translate(center.x, center.y, center.z);
  return g;
}
function rod(a, b, radius = .012, sides = 6) {
  const d = new THREE.Vector3().subVectors(b, a);
  return axis(new THREE.CylinderGeometry(radius, radius, d.length(), sides), d, a.clone().add(b).multiplyScalar(.5));
}
function screw(center, normal, radius = .012, sides = 6) {
  return axis(new THREE.CylinderGeometry(radius, radius * .96, radius * .44, sides), normal, center);
}
function dome(y, a, inset = 0) {
  const t = Math.min(.999, Math.max(0, (y - .22) / .99));
  const arc = Math.sqrt(1 - t * t), r = .986 * arc + inset;
  const normal = new THREE.Vector3(Math.cos(a), .986 * t / (.99 * arc), Math.sin(a)).normalize();
  return { p: new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r), n: normal };
}
function patch(y0, y1, a0, a1, inset = 0, reverse = false, rows = 3, columns = 3) {
  const p = [], n = [], uv = [];
  const emit = (y, a, u, v) => {
    const point = dome(y, a, inset);
    p.push(point.p.x, point.p.y, point.p.z);
    const sign = reverse ? -1 : 1;
    n.push(point.n.x * sign, point.n.y * sign, point.n.z * sign); uv.push(u, v);
  };
  for (let row = 0; row < rows; row++) for (let col = 0; col < columns; col++) {
    const yA = y0 + (y1 - y0) * row / rows, yB = y0 + (y1 - y0) * (row + 1) / rows;
    const aA = a0 + (a1 - a0) * col / columns, aB = a0 + (a1 - a0) * (col + 1) / columns;
    // Outward normal for the +X-facing petal. The inner skin reverses the same winding.
    const points = reverse ? [[yA, aA], [yA, aB], [yB, aB], [yA, aA], [yB, aB], [yB, aA]]
      : [[yA, aA], [yB, aA], [yB, aB], [yA, aA], [yB, aB], [yA, aB]];
    for (const [y, a] of points) emit(y, a, (a - a0) / (a1 - a0 || 1), (y - y0) / (y1 - y0 || 1));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); return g;
}
// Beveled transition strip connecting two dome offsets (horizontal when atAngle=false, vertical when true).
function domeBevel(y0, y1, a0, a1, r0, r1, atAngle = false, reverse = false, steps = 8) {
  const p = [];
  const quad = (a, b, c, d) => {
    const vertices = reverse ? [a, c, b, a, d, c] : [a, b, c, a, c, d];
    for (const v of vertices) p.push(v.x, v.y, v.z);
  };
  for (let i = 0; i < steps; i++) {
    const s0 = i / steps, s1 = (i + 1) / steps;
    if (atAngle) {
      const yA = y0 + (y1 - y0) * s0, yB = y0 + (y1 - y0) * s1;
      quad(dome(yA, a0, r0).p, dome(yB, a0, r0).p, dome(yB, a1, r1).p, dome(yA, a1, r1).p);
    } else {
      const aA = a0 + (a1 - a0) * s0, aB = a0 + (a1 - a0) * s1;
      quad(dome(y0, aA, r0).p, dome(y1, aA, r1).p, dome(y1, aB, r1).p, dome(y0, aB, r0).p);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.computeVertexNormals(); return g;
}
function rimWall(y0, y1, a0, a1, atAngle, reverse = false, rOuter = 0, rInner = -.032, steps = 10) {
  const p = [];
  const quad = (a, b, c, d) => {
    const vertices = reverse ? [a, c, b, a, d, c] : [a, b, c, a, c, d];
    for (const v of vertices) p.push(v.x, v.y, v.z);
  };
  for (let i = 0; i < steps; i++) {
    const a = atAngle ? a0 : a0 + (a1 - a0) * i / steps, b = atAngle ? a0 : a0 + (a1 - a0) * (i + 1) / steps;
    const y = atAngle ? y0 + (y1 - y0) * i / steps : y0, z = atAngle ? y0 + (y1 - y0) * (i + 1) / steps : y0;
    quad(dome(y, a, rOuter).p, dome(z, b, rOuter).p, dome(z, b, rInner).p, dome(y, a, rInner).p);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.computeVertexNormals(); return g;
}
function domeArcRib(y, a0, a1, rInner, rOuter, halfH = .008, steps = 6) {
  return [
    patch(y - halfH, y + halfH, a0, a1, rInner, true, 1, steps),
    rimWall(y - halfH, y - halfH, a0, a1, false, false, rOuter, rInner, steps),
    rimWall(y + halfH, y + halfH, a0, a1, false, true, rOuter, rInner, steps),
  ];
}
function domeVerticalRib(y0, y1, a, rInner, rOuter, halfA = .009, steps = 8) {
  return [
    patch(y0, y1, a - halfA, a + halfA, rInner, true, steps, 1),
    rimWall(y0, y1, a - halfA, a - halfA, true, true, rOuter, rInner, steps),
    rimWall(y0, y1, a + halfA, a + halfA, true, false, rOuter, rInner, steps),
  ];
}

/** Shared rigid outer components. Window pockets are sealed mechanisms seated inside hinged doors. */
export function buildIronKrakenHullGeometry({ shared }) {
  const g = {}, ivory = [], dark = [], metal = [], orange = [];
  const lower = [];
  for (let i = 0; i <= 22; i++) {
    const y = -.57 + i / 22 * .765, t = (y - .17) / 1.07;
    lower.push([.991 * Math.sqrt(1 - t * t), y]);
  }
  // Chamfered machined shoulder running into the equator hinge ledge at y = 0.22.
  lower.push([.987, .206], [.968, .220]);
  ivory.push(lathe(lower, 64));
  // Lower cap and opaque recessed cylindrical pump-well bulkhead deck (y = 0.196 down to -0.130).
  // Fully occluded when petals are closed; frames the rising reveal pump and replaces the
  // empty hollow pit when petals are torn off the wreck.
  dark.push(lathe([[0, -.79], [.33, -.79], [.52, -.73], [.64, -.62], [.72, -.48], [.72, -.42], [0, -.42]], 48));
  dark.push(lathe([[.976, .170], [.976, .196], [.646, .196], [.636, .186], [.636, -.130], [0, -.130]], 48));
  metal.push(lathe([[.690, .198], [.645, .198], [.638, .190], [.638, .178], [.648, .178], [.650, .192], [.690, .192]], 48));
  metal.push(ring(.56, .009, -.124, 40, 4), ring(.34, .008, -.124, 32, 4));
  for (let k = 0; k < 4; k++) {
    const a = k * TAU / 4 + Math.PI / 4;
    const radial = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const tangent = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
    metal.push(frameBox(.30, .010, .022, radial, tangent, radial.clone().multiplyScalar(.45).setY(-.124)));
  }
  // Equator collar groove & stepped seat rings.
  dark.push(ring(.985, .013, .212, 72, 6), ring(.972, .009, .180, 64, 4), ring(.724, .018, -.47, 56, 4));
  metal.push(ring(.989, .0055, .193, 64, 4), ring(.697, .009, -.55, 48, 4), ring(.586, .012, -.67, 48, 4));

  // Lower pressure panels have clean meridian joints with paired clamping cleats instead of dot scatter.
  const lowerSeam = [];
  for (let i = 0; i <= 10; i++) {
    const y = -.39 + i / 10 * .54, t = (y - .17) / 1.07;
    lowerSeam.push([.993 * Math.sqrt(1 - t * t), y]);
  }
  const hinge = IRON_KRAKEN_MANTLE_HINGE;
  for (let i = 0; i < 8; i++) {
    const a = i * TAU / 8;
    const d = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const t = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
    dark.push(lathe(lowerSeam, 1, a - .004, .008));
    // Equator cleat pair astride each meridian seam.
    for (const s of [-1, 1]) {
      const ca = a + s * .036;
      const rEq = .991 * Math.sqrt(1 - Math.pow((-.24 - .17) / 1.07, 2));
      const nEq = new THREE.Vector3(Math.cos(ca), -.32, Math.sin(ca)).normalize();
      dark.push(screw(new THREE.Vector3(Math.cos(ca) * (rEq + .003), -.24, Math.sin(ca) * (rEq + .003)), nEq, .012, 6));
    }
    // Bulkhead deck radial stiffening gusset aligned under each petal bay.
    metal.push(frameBox(.19, .022, .022, d, t, d.clone().multiplyScalar(.785).setY(.201)));
    // Interleaved mantle hinge clevis lugs seated on the equator collar around hingePin (z in [-0.08, 0.08]).
    // Central saddle lug (z in [-0.032, 0.032]) + outboard cheek ears (z in [±0.074, ±0.092]) leave
    // crisp clearance for the petal's two titanium knuckles (z in [±0.038, ±0.070]).
    const clevisCenter = d.clone().multiplyScalar(hinge.radius - .004).setY(hinge.height - .008);
    dark.push(axis(new THREE.CylinderGeometry(.027, .027, .064, 12), t, clevisCenter));
    dark.push(frameBox(.056, .050, .064, d, t, d.clone().multiplyScalar(hinge.radius - .018).setY(hinge.height - .031)));
    for (const side of [-1, 1]) {
      const earPos = d.clone().multiplyScalar(hinge.radius).setY(hinge.height - .004).addScaledVector(t, side * .083);
      dark.push(axis(new THREE.CylinderGeometry(.027, .027, .018, 12), t, earPos));
      dark.push(frameBox(.058, .052, .018, d, t, d.clone().multiplyScalar(hinge.radius - .015).setY(hinge.height - .029).addScaledVector(t, side * .083)));
      metal.push(axis(new THREE.CylinderGeometry(.021, .021, .005, 10), t,
        d.clone().multiplyScalar(hinge.radius).setY(hinge.height - .004).addScaledVector(t, side * .094)));
    }
  }

  // Root actuator sockets are mechanical flange assemblies, seated below the pressure sphere.
  for (let arm = 0; arm < 8; arm++) {
    const a = arm * TAU / 8 + Math.PI / 8, d = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const center = d.clone().multiplyScalar(.83); center.y = -.40;
    ivory.push(axis(lathe([[.14, -.10], [.19, -.10], [.224, -.068], [.228, .056], [.212, .095], [.165, .10], [.152, .088]], 24), d, center));
    dark.push(axis(lathe([[.17, -.11], [.185, -.11], [.19, -.07], [.18, .10], [.152, .14], [.13, .14]], 24), d, center));
    metal.push(axis(ring(.190, .005, .093, 24, 4), d, center));
    orange.push(axis(ring(.214, .008, .070, 24, 4), d, center));
    const lateral = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
    for (let k = 0; k < 8; k++) {
      const t = k * TAU / 8;
      const p = center.clone().addScaledVector(d, .096).addScaledVector(lateral, Math.sin(t) * .194); p.y += Math.cos(t) * .194;
      dark.push(screw(p, d, .0095, 6));
    }
    const b = a + Math.PI / 8;
    dark.push(moved(new THREE.BoxGeometry(.075, .18, .032), Math.cos(b) * .66, -.59, Math.sin(b) * .66, 0, -b + Math.PI / 2));
    metal.push(moved(new THREE.BoxGeometry(.024, .16, .037), Math.cos(b) * .68, -.59, Math.sin(b) * .68, 0, -b + Math.PI / 2));
  }

  // Fixed white eye socket with stepped machined retaining gland. Inner dark liner bore (r = 0.278)
  // gives clean radial clearance over the telescoping barrel (r_max = 0.2735) across all focus travel.
  const eyeAngles = [-.59, .59];
  const eyeWhite = lathe([
    [.290, -.16], [.316, -.154], [.336, -.112], [.346, -.045], [.346, .072],
    [.339, .106], [.332, .118], [.332, .138], [.318, .154], [.298, .154], [.293, .142], [.293, -.16],
  ], 48).scale(IRON_KRAKEN_OPTIC_SCALE, 1, IRON_KRAKEN_OPTIC_SCALE);
  const eyeLiner = lathe([
    [.278, -.12], [.295, -.12], [.295, .132], [.330, .132], [.330, .144],
    [.301, .144], [.288, .136], [.278, .134], [.278, -.12],
  ], 40).scale(IRON_KRAKEN_OPTIC_SCALE, 1, IRON_KRAKEN_OPTIC_SCALE);
  for (const a of eyeAngles) {
    const d = new THREE.Vector3(Math.cos(a), .075, Math.sin(a)).normalize();
    const c = new THREE.Vector3(Math.cos(a) * .88, .04, Math.sin(a) * .88);
    const q = new THREE.Quaternion().setFromUnitVectors(UP, d);
    ivory.push(axis(eyeWhite.clone(), d, c));
    dark.push(axis(eyeLiner.clone(), d, c));
    // Machined gasket collar framing the housing seat on the sphere + titanium dust/wiper gland ring.
    const seatCollar = ring(.346 * IRON_KRAKEN_OPTIC_SCALE, .008, .068, 44, 4);
    seatCollar.applyQuaternion(q); seatCollar.translate(c.x, c.y, c.z); dark.push(seatCollar);
    const wiper = ring(.283 * IRON_KRAKEN_OPTIC_SCALE, .0045, .136, 40, 4);
    wiper.applyQuaternion(q); wiper.translate(c.x, c.y, c.z); metal.push(wiper);
    for (let k = 0; k < 8; k++) {
      const t = k * TAU / 8;
      const p = new THREE.Vector3(Math.cos(t) * .316 * IRON_KRAKEN_OPTIC_SCALE, .146, Math.sin(t) * .316 * IRON_KRAKEN_OPTIC_SCALE).applyQuaternion(q).add(c);
      dark.push(screw(p, d, .008, 6));
    }
  }
  eyeWhite.dispose();
  eyeLiner.dispose();

  // Telescoping focus barrel (pre-scale max r = 0.2735 < 0.278 fixed liner bore).
  // Closed front sits at y_socket = 0.150 (recessed cleanly inside 0.154 lip); full service travel
  // extends +0.106 outward while keeping rear (-0.094) fully retained inside the liner (-0.12).
  const eyeParts = [lathe([
    [0, -.08], [.235, -.08], [.264, -.04], [.270, .01], [.270, .16],
    [.260, .188], [.260, .212], [.273, .212], [.273, .250], [.256, .270],
    [.224, .270], [.214, .254], [.212, .222], [0, .222],
  ], 48)];
  for (const y of [.030, .068, .106, .144]) eyeParts.push(ring(.268, .0045, y, 40, 4));
  for (let k = 0; k < 12; k++) {
    const a = k * TAU / 12;
    eyeParts.push(moved(new THREE.BoxGeometry(.011, .046, .014), Math.cos(a) * .267, .105, Math.sin(a) * .267, 0, -a));
  }
  const eyeMetal = [ring(.232, .006, .263, 40, 4), ring(.196, .004, .248, 36, 4), ring(.104, .006, .251, 28, 4)];
  for (let k = 0; k < 7; k++) {
    const a = k * TAU / 7;
    const blade = new THREE.BoxGeometry(.065, .0035, .029); blade.rotateY(-a - .45);
    blade.translate(Math.cos(a) * .122, .250, Math.sin(a) * .122); eyeMetal.push(blade);
  }
  const lens = lathe([[.220, .242], [.178, .252], [.118, .258], [.055, .261], [0, .262]], 44);
  // Note: ironKrakenVisuals binds eyeMetal to m.dark, while eyeGlints uses m.metal.
  // Recessed titanium collimator rings seated behind the coated lens give crisp optical depth.
  const lensDetail = [
    ring(.202, .0045, .239, 36, 4),
    ring(.092, .0045, .239, 28, 4),
    moved(new THREE.SphereGeometry(.032, 12, 6), .046, .264, .034),
    moved(new THREE.SphereGeometry(.017, 8, 4), -.054, .261, -.044),
  ];
  lensDetail[2].scale(1, .16, 1); lensDetail[2].translate(0, .222, 0);
  lensDetail[3].scale(1, .18, 1); lensDetail[3].translate(0, .214, 0);
  g.eyeDark = merge(eyeParts, 'optical_focus_barrel', shared);
  g.eyeMetal = merge(eyeMetal, 'optical_iris_and_bezel', shared);
  g.eyeOrange = shared(ring(.259, .0085, .261, 44, 6), 'optical_orange_seal');
  g.eyeLens = shared(lens, 'convex_camera_glass');
  g.eyeGlints = merge(lensDetail, 'optical_inner_elements', shared);
  g.eyeSignals = shared(moved(new THREE.CylinderGeometry(.008, .008, .006, 8), .273, .10, -.07), 'optical_status_lamp');

  // Front heat exchanger with chamfered lip, inner titanium seal collar, and seated shutter hinge brackets.
  const throatDirection = new THREE.Vector3(1, 0, 0), throatCenter = new THREE.Vector3(.915, -.275, 0);
  ivory.push(axis(lathe([[.09, -.10], [.162, -.10], [.188, -.035], [.184, .048], [.160, .078], [.126, .078], [.126, -.05]], 32), throatDirection, throatCenter));
  dark.push(axis(lathe([[0, -.04], [.12, -.04], [.133, .015], [.129, .064], [.112, .064], [.112, -.025], [0, -.025]], 32), throatDirection, throatCenter));
  metal.push(axis(ring(.130, .005, .066, 32, 4), throatDirection, throatCenter));
  orange.push(axis(ring(.154, .0085, .070, 32, 6), throatDirection, throatCenter));
  g.apertureShutter = shared(moved(new THREE.SphereGeometry(1, 16, 8, 0, Math.PI).scale(.022, .147, .147), 0, 0, -.147), 'recovery_throat_shutter');
  for (const side of [-1, 1]) {
    metal.push(moved(new THREE.CylinderGeometry(.012, .012, .285, 8), .994, -.275, side * .147));
    for (const y of [-.405, -.145]) {
      metal.push(moved(new THREE.CylinderGeometry(.018, .018, .022, 8), .994, y, side * .147));
      dark.push(rod(new THREE.Vector3(.87, y, side * .147), new THREE.Vector3(.994, y, side * .147), .017, 6));
    }
  }
  // Small side-facing siphon, physically separate from the central two-jaw beak.
  const siphonCenter = new THREE.Vector3(.46, -.66, 0), siphonDirection = new THREE.Vector3(.92, -.39, 0).normalize();
  ivory.push(axis(lathe([[.07, -.15], [.12, -.15], [.132, -.08], [.112, .08], [.162, .158], [.162, .202], [.122, .202], [.08, .08]], 32), siphonDirection, siphonCenter));
  dark.push(axis(lathe([[.07, -.04], [.08, .08], [.12, .206], [.102, .206], [.065, .06]], 24), siphonDirection, siphonCenter));
  metal.push(axis(ring(.138, .006, .152, 28, 4), siphonDirection, siphonCenter));
  orange.push(axis(ring(.156, .009, .180, 32, 6), siphonDirection, siphonCenter));

  // Eight hinged service petals with chamfered outer edges, stepped titanium viewport bezels,
  // sealed interior cassettes, inner stiffening ribs, and pinned hinge knuckles.
  const white = [], black = [], steel = [], red = [], glass = [];
  const half = Math.PI / 8 - .0085;
  const rows = [.22, .30, .40, .50, .62, .76, .90, 1.04, 1.12, 1.19];
  const cols = [-half, -.25, -.21, .21, .25, half];
  for (let iy = 0; iy < rows.length - 1; iy++) for (let ia = 0; ia < cols.length - 1; ia++) {
    const isWindow = rows[iy] >= .50 && rows[iy + 1] <= 1.04 && cols[ia] >= -.21 && cols[ia + 1] <= .21;
    if (isWindow) continue;
    white.push(patch(rows[iy], rows[iy + 1], cols[ia], cols[ia + 1]));
    black.push(patch(rows[iy], rows[iy + 1], cols[ia], cols[ia + 1], -.032, true));
  }
  // Beveled outer enamel perimeter walls and top crown seat collar.
  for (const a of [-half, half]) white.push(rimWall(.22, 1.19, a, a, true, a < 0));
  for (const y of [.22, 1.19]) white.push(rimWall(y, y, -half, half, false, y > .22));
  steel.push(domeBevel(1.160, 1.189, -half + .018, half - .018, .004, .001, false, false, 8));
  // Subtle recessed dark panel break grooves (no dot scatter).
  for (const y of [.400, .498, 1.050, 1.110]) {
    black.push(patch(y, y + .005, -half + .004, half - .004, .0025, false, 1, 8));
  }
  // Restrained load-path fastener seats aligned to internal transverse ribs + crown latch bolts.
  for (const sign of [-1, 1]) {
    for (const y of [.30, .46, .77, 1.08, 1.145]) {
      const on = dome(y, sign * (half - .036), .003);
      black.push(screw(on.p, on.n, y > 1.09 ? .0075 : .0095, 6));
    }
  }
  for (const a of [-.14, .14]) {
    const on = dome(1.142, a, .003);
    black.push(screw(on.p, on.n, .0085, 6));
  }
  // Signature vermilion warning apron cleanly framed between horizontal seams.
  red.push(patch(.405, .494, -.195, .195, .004, false, 2, 6));
  for (const a of [-.12, 0, .12]) {
    const on = dome(.450, a, .006);
    black.push(screw(on.p, on.n, .007, 6));
  }
  // Compact recessed louver vent cluster on lower starboard panel.
  for (let i = 0; i < 4; i++) black.push(patch(.325 + i * .014, .331 + i * .014, .210, .295, .0035, false, 1, 3));
  for (const a of [-.29, -.23]) {
    const on = dome(.352, a, .0035);
    black.push(screw(on.p, on.n, .012, 6));
    const pin = dome(.352, a, .010);
    steel.push(screw(pin.p, pin.n, .005, 6));
  }

  // Stepped machined titanium viewport bezel + dark inner gasket rabbet + glazing seat.
  for (const a of [-.21, .21]) steel.push(rimWall(.50, 1.04, a, a, true, a > 0, .006, -.032, 10));
  for (const y of [.50, 1.04]) steel.push(rimWall(y, y, -.21, .21, false, y < 1.04, .006, -.032, 8));
  steel.push(
    domeBevel(.486, .500, -.226, .226, .002, .007, false, false, 8),
    domeBevel(1.040, 1.054, -.226, .226, .007, .002, false, false, 8),
    domeBevel(.492, 1.048, -.228, -.210, .002, .007, true, false, 10),
    domeBevel(.492, 1.048, .210, .228, .007, .002, true, false, 10),
  );
  // Thin dark gasket line inside the titanium frame lip.
  for (const a of [-.214, .214]) black.push(patch(.500, 1.040, a - .004, a + .004, .0065, false, 10, 1));
  black.push(patch(.496, .503, -.218, .218, .0065, false, 1, 6), patch(1.037, 1.044, -.218, .218, .0065, false, 1, 6));
  glass.push(patch(.502, 1.038, -.207, .207, -.023, false, 10, 4));

  // Sealed interior viewport cassette: closes the gap between petal inner skin (-0.032) and
  // opaque backing (-0.098) so splayed petals read as solid cast housings on live reveal & wreck.
  black.push(
    patch(.50, 1.04, -.21, .21, -.095, false, 8, 3),
    patch(.50, 1.04, -.21, .21, -.098, true, 8, 3),
    rimWall(.50, 1.04, -.21, -.21, true, true, -.032, -.098, 8),
    rimWall(.50, 1.04, .21, .21, true, false, -.032, -.098, 8),
    rimWall(.50, .50, -.21, .21, false, false, -.032, -.098, 6),
    rimWall(1.04, 1.04, -.21, .21, false, true, -.032, -.098, 6),
  );
  // Machined inner cassette machinery (visible through glazing live, exposed cleanly on wreck).
  const pHeadBot = [dome(.545, -.165, -.066).p, dome(.545, .165, -.066).p];
  const pHeadTop = [dome(.995, -.165, -.066).p, dome(.995, .165, -.066).p];
  steel.push(rod(pHeadBot[0], pHeadBot[1], .014, 6), rod(pHeadTop[0], pHeadTop[1], .014, 6));
  for (const sign of [-1, 1]) {
    const a = sign * .092;
    const pBot = dome(.55, a, -.066).p, pMid = dome(.77, a, -.066).p, pTop = dome(.99, a, -.066).p;
    black.push(rod(pBot, pMid, .022, 8));
    steel.push(rod(pMid, pTop, .011, 6));
    steel.push(rod(dome(.65, a - .025, -.066).p, dome(.65, a + .025, -.066).p, .019, 6));
    steel.push(rod(dome(.89, a - .020, -.066).p, dome(.89, a + .020, -.066).p, .016, 6));
  }
  const cBlock = dome(.76, 0, -.066).p;
  const cNorm = dome(.76, 0).n;
  black.push(frameBox(.044, .115, .105, cNorm, new THREE.Vector3(0, 0, 1), cBlock));
  red.push(screw(cBlock.clone().addScaledVector(cNorm, .023), cNorm, .016, 8));
  steel.push(rod(dome(.89, -.092, -.060).p, dome(.89, .092, -.060).p, .008, 6));
  steel.push(rod(dome(.62, -.092, -.060).p, dome(.62, .092, -.060).p, .008, 6));

  // Inner petal structural stiffening ribs (titanium) — transforms splayed petals on live reveal & wreck.
  for (const sign of [-1, 1]) {
    steel.push(...domeVerticalRib(.26, 1.13, sign * .248, -.044, -.031, .011, 8));
  }
  for (const y of [.265, .460, 1.075]) {
    steel.push(...domeArcRib(y, -half + .022, half - .022, -.045, -.031, .010, 6));
  }
  // Back-side cassette cross ribs seated on the opaque inner face (-0.098).
  steel.push(...domeArcRib(.66, -.195, .195, -.107, -.097, .009, 4));
  steel.push(...domeArcRib(.88, -.195, .195, -.107, -.097, .009, 4));
  steel.push(...domeVerticalRib(.51, 1.03, 0, -.108, -.097, .011, 6));

  // Paired titanium petal hinge knuckles concentric with hingePin (z in [±0.038, ±0.070]) + enamel gussets.
  for (const side of [-1, 1]) {
    const z = side * .054;
    steel.push(moved(new THREE.CylinderGeometry(.029, .029, .032, 12), hinge.radius, hinge.height, z, Math.PI / 2));
    white.push(moved(new THREE.BoxGeometry(.026, .062, .030), hinge.radius + .008, hinge.height + .025, z, 0, 0, -.18));
  }

  // Beveled solid blanking cover seated *inside* the same titanium viewport bezel on even petals.
  const blankParts = [
    patch(.518, .730, -.190, .190, -.001, false, 6, 4),
    patch(.770, 1.022, -.190, .190, -.001, false, 7, 4),
    patch(.736, .764, -.190, .190, -.009, false, 1, 4),
    domeBevel(.501, .518, -.208, .208, -.018, -.001, false, false, 6),
    domeBevel(1.022, 1.039, -.208, .208, -.001, -.018, false, false, 6),
    domeBevel(.518, 1.022, -.208, -.190, -.018, -.001, true, false, 8),
    domeBevel(.518, 1.022, .190, .208, -.001, -.018, true, false, 8),
    domeBevel(.730, .736, -.190, .190, -.001, -.009, false, false, 4),
    domeBevel(.764, .770, -.190, .190, -.009, -.001, false, false, 4),
  ];

  const finishPetal = (parts, name) => {
    const geo = merge(parts, name, x => x);
    geo.translate(-hinge.radius, -hinge.height, 0);
    return shared(geo, name);
  };
  g.shell = finishPetal(white, 'beveled_pressure_mantle');
  g.shellDetail = finishPetal(black, 'mantle_inner_skin_seams_and_fasteners');
  g.shellMetal = finishPetal(steel, 'viewport_actuators_and_window_jambs');
  g.shellAccent = finishPetal(red, 'mantle_warning_markings');
  g.shellGlass = finishPetal(glass, 'recessed_inspection_glazing');
  g.shellBlank = finishPetal(blankParts, 'solid_mantle_service_cover');

  // Stepped central service crown cap + retained spindle hardware (exact heights preserved).
  g.crown = shared(lathe([
    [0, -.015], [.182, -.015], [.205, 0], [.205, .016], [.192, .032],
    [.158, .042], [.098, .043], [.084, .038], [0, .038],
  ], 40), 'central_service_cap');
  const crownHardware = [ring(.162, .005, .041, 32, 4), ring(.094, .005, .040, 24, 4)];
  for (let k = 0; k < 6; k++) {
    crownHardware.push(moved(new THREE.CylinderGeometry(.008, .008, .005, 6), Math.cos(k * TAU / 6) * .134, .043, Math.sin(k * TAU / 6) * .134));
  }
  g.crownMetal = merge(crownHardware, 'service_cap_fasteners', shared);
  g.capSpindle = shared(new THREE.CylinderGeometry(.047, .056, 1, 12), 'retained_cap_spindle');
  g.capSleeve = shared(new THREE.CylinderGeometry(.071, .075, .18, 12), 'cap_spindle_gland');
  g.hingePin = shared(new THREE.CylinderGeometry(.022, .022, .16, 12), 'mantle_hinge_pin');

  // Split siphon valve with ribs and a small safety-orange lip.
  const jaw = [new THREE.SphereGeometry(1, 24, 12, 0, Math.PI).scale(.30, .20, .30)];
  for (let k = 0; k < 4; k++) jaw.push(moved(new THREE.BoxGeometry(.016, .13, .17), -.21 + k * .14, .02, .18));
  g.beak = merge(jaw, 'split_siphon_valve', shared);
  g.beakRed = shared(moved(new THREE.BoxGeometry(.26, .045, .025), 0, -.04, .284), 'siphon_caution_plate');
  g.beakMetal = shared(moved(new THREE.BoxGeometry(.29, .009, .027), 0, -.012, .284), 'siphon_split_edge');

  // Static neutral optical variants for the wreck, accumulated explicitly (no array tail slicing).
  const wreckDark = [], wreckMetal = [], wreckOrange = [], staticLens = [], staticIris = [];
  for (const a of eyeAngles) {
    const d = new THREE.Vector3(Math.cos(a), .075, Math.sin(a)).normalize();
    const c = new THREE.Vector3(Math.cos(a) * .88, .04, Math.sin(a) * .88).addScaledVector(d, IRON_KRAKEN_OPTIC_RECESS);
    const ocular = geometry => geometry.clone().scale(IRON_KRAKEN_OPTIC_SCALE, 1, IRON_KRAKEN_OPTIC_SCALE);
    wreckDark.push(axis(ocular(g.eyeDark), d, c));
    wreckMetal.push(axis(ocular(g.eyeMetal), d, c));
    wreckOrange.push(axis(ocular(g.eyeOrange), d, c));
    staticLens.push(axis(ocular(g.eyeLens), d, c));
    staticIris.push(axis(ocular(g.eyeSignals), d, c));
  }
  g.hull = merge(ivory, 'pressure_sphere_and_root_flanges', shared);
  g.hullDark = merge(dark, 'lower_machinery_and_seams', shared);
  g.hullMetal = merge(metal, 'lower_socket_fasteners', shared);
  g.hullRed = merge(orange, 'root_actuator_warning_seals', shared);
  g.wreckEyeDark = merge(wreckDark, 'neutral_optical_barrels', shared);
  g.wreckEyeMetal = merge(wreckMetal, 'neutral_optical_hardware', shared);
  g.wreckEyeOrange = merge(wreckOrange, 'neutral_optical_seals', shared);
  g.lens = merge(staticLens, 'neutral_black_camera_lenses', shared);
  g.iris = merge(staticIris, 'neutral_camera_status_lamps', shared);
  return g;
}

/** Reveal-only external pump assembly allocated on first ink_ring opening. Max radius <= 0.615
 * so the whole unit slides cleanly inside the 0.636 bulkhead well, with a central r = 0.082
 * chimney bore clearing the stationary capSleeve/capSpindle as the pump rises. */
export function buildIronKrakenPumpGeometry({ shared }) {
  const dark = [], metal = [], orange = [], steel = [];
  // Stepped lower mounting plate + ribbed rotor drum with hollow upper spindle chimney.
  dark.push(lathe([
    [0, -.08], [.28, -.08], [.585, .17], [.585, .28], [.50, .30], [.295, .30],
    [.295, .74], [.225, .94], [.165, 1.01], [.082, 1.01], [.082, .74], [0, .74],
  ], 32));
  // Titanium base clamping flange and upper spindle-guide bearing collar.
  metal.push(lathe([
    [.505, .286], [.565, .286], [.565, .272], [.585, .272], [.585, .298], [.505, .298],
  ], 36));
  metal.push(lathe([
    [.082, .99], [.165, .99], [.165, 1.08], [.145, 1.11], [.082, 1.11], [.082, .99],
  ], 28));
  orange.push(ring(.292, .016, .97, 32, 4), ring(.156, .011, 1.055, 28, 4), ring(.560, .012, .305, 40, 4));
  // Ribbed rotor drum rings with bright machined titanium turbine land bands.
  for (let tier = 0; tier < 8; tier++) {
    const y = .34 + tier * .076, r = .295 - Math.max(0, y - .72) * .28;
    dark.push(ring(r, .020, y, 32, 4));
    if (tier % 2 === 0) metal.push(ring(r + .011, .009, y + .026, 32, 4));
  }
  for (const [r, y] of [[.555, .32], [.585, .54], [.535, .78], [.395, 1.02]]) {
    dark.push(ring(r, .020, y, 40, 4));
  }
  metal.push(ring(.592, .008, .54, 40, 4), ring(.402, .009, 1.02, 36, 4));

  for (let i = 0; i < 8; i++) {
    const a = i * TAU / 8, ca = Math.cos(a), sa = Math.sin(a);
    const dRad = new THREE.Vector3(ca, 0, sa), tRad = new THREE.Vector3(-sa, 0, ca);
    // Lower base gusset connecting central drum to each piston lower trunnion.
    dark.push(frameBox(.24, .09, .042, dRad, tRad, dRad.clone().multiplyScalar(.42).setY(.24)));
    // Upper collector spider arm tying central bearing collar straight to the upper piston seat.
    const topEnd = new THREE.Vector3(Math.cos(a + .28) * .30, 1.01, Math.sin(a + .28) * .30);
    const collarEdge = new THREE.Vector3(Math.cos(a + .28) * .15, 1.02, Math.sin(a + .28) * .15);
    metal.push(rod(collarEdge, topEnd, .024, 6));
    // Inclined main hydraulic actuator barrel, titanium piston rod, gland collar, and orange seal.
    const start = new THREE.Vector3(ca * .53, .29, sa * .53);
    const mid = start.clone().lerp(topEnd, .54), d = topEnd.clone().sub(start);
    dark.push(rod(start, mid, .078, 10));
    metal.push(rod(mid, topEnd, .036, 8));
    metal.push(axis(new THREE.CylinderGeometry(.088, .088, .036, 12), d, mid));
    orange.push(axis(ring(.086, .010, 0, 14, 4), d, mid));
    for (let j = 0; j < 3; j++) {
      dark.push(axis(ring(.087, .010, 0, 12, 4), d, start.clone().lerp(mid, (j + 1) / 4)));
    }
    // Lower & upper machined trunnion seating collars.
    metal.push(axis(new THREE.CylinderGeometry(.092, .092, .045, 10), d, start));
    dark.push(axis(new THREE.CylinderGeometry(.058, .058, .055, 10), d, topEnd));
    // Clockwork side gear with prominent machined titanium hub boss & center bolt.
    const gearCenter = new THREE.Vector3(ca * .545, .77, sa * .545);
    const normal = new THREE.Vector3(ca, .28, sa).normalize();
    dark.push(axis(new THREE.CylinderGeometry(.112, .112, .046, 20), normal, gearCenter));
    metal.push(axis(new THREE.CylinderGeometry(.064, .064, .054, 16), normal, gearCenter));
    metal.push(screw(gearCenter.clone().addScaledVector(normal, .032), normal, .026, 6));
    for (let tooth = 0; tooth < 12; tooth++) {
      const t = tooth * TAU / 12;
      const gear = new THREE.BoxGeometry(.028, .044, .024); gear.rotateY(-t);
      gear.translate(Math.cos(t) * .118, 0, Math.sin(t) * .118);
      gear.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, normal));
      gear.translate(gearCenter.x, gearCenter.y, gearCenter.z); dark.push(gear);
    }
    // Upper tangent manifold + vermilion pressure seals.
    const manifold = new THREE.Vector3(ca * .42, .99, sa * .42);
    const manDir = new THREE.Vector3(-sa, .30, ca).normalize();
    dark.push(axis(new THREE.CylinderGeometry(.054, .054, .21, 10), manDir, manifold));
    orange.push(axis(ring(.058, .009, 0, 12, 4), manDir, manifold));
    // Two clean routed hydraulic hoses per bay, anchored at both ends in titanium union ferrules.
    for (let k = 0; k < 2; k++) {
      const points = [];
      for (let j = 0; j < 7; j++) {
        const s = j / 6, t = a + (s - .5) * .68 + (k ? .14 : -.06);
        const r = .505 + .072 * Math.sin(s * Math.PI);
        points.push(new THREE.Vector3(Math.cos(t) * r, .325 + s * .64, Math.sin(t) * r));
      }
      const curve = new THREE.CatmullRomCurve3(points);
      const tube = new THREE.TubeGeometry(curve, 10, k === 0 ? .022 : .015, 5, false);
      (k === 1 ? metal : dark).push(tube);
      const d0 = curve.getTangent(0), d1 = curve.getTangent(1);
      metal.push(axis(new THREE.CylinderGeometry(.032, .032, .044, 8), d0, points[0]));
      metal.push(axis(new THREE.CylinderGeometry(.030, .030, .044, 8), d1, points[points.length - 1]));
    }
    // Vertical machined frame stanchion & tension tie-rod (replaces noisy overlapping X-bracing).
    const stA = a + TAU / 16;
    const sBot = new THREE.Vector3(Math.cos(stA) * .56, .31, Math.sin(stA) * .56);
    const sTop = new THREE.Vector3(Math.cos(stA) * .525, .80, Math.sin(stA) * .525);
    dark.push(rod(sBot, sTop, .024, 6));
    steel.push(rod(new THREE.Vector3(Math.cos(stA) * .56, .32, Math.sin(stA) * .56),
      new THREE.Vector3(Math.cos(stA) * .39, 1.02, Math.sin(stA) * .39), .012, 6));
    metal.push(screw(new THREE.Vector3(Math.cos(stA) * .572, .54, Math.sin(stA) * .572),
      new THREE.Vector3(Math.cos(stA), 0, Math.sin(stA)), .022, 6));
  }
  return {
    dark: merge(dark, 'reveal_pump_gears_cylinders_and_hoses', shared),
    metal: merge(metal, 'reveal_pump_rods_and_clamps', shared),
    orange: merge(orange, 'reveal_pump_pressure_seals', shared),
    steel: merge(steel, 'reveal_pump_tension_rods', shared),
  };
}
