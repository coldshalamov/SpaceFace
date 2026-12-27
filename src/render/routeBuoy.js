import { Mesh } from 'three';
import { Surface } from './machinedSurface.js';
import { gunSteelMaterial } from './fittedGuns.js';
import { getGeometry } from './visualResources.js';

const IRON = 0x546875, EDGE = 0x9bb5b9, COAL = 0x15212e, SHOE = 0x2e414e;
const ENAMEL = 0xe5dcc3, WARNING = 0xf68b26, TILE = 0x1b4761;

// Consecutive shoulders of one turned part. Clockwise in XZ so the
// top cap faces +Y and the collar shades into the recess below it.
function turned(out, profile, n = 10) {
  let prev;
  for (const [y, r, colour] of profile) {
    const ring = Array.from({ length:n }, (_, i) => {
      const a = (i + .5) * Math.PI * 2 / n;
      return [r*Math.cos(a), y, -r*Math.sin(a)];
    });
    if (prev) out.sleeve(prev, ring, colour, .67);
    else out.face([...ring].reverse(), colour, .48);
    prev = ring;
  }
  out.face(prev, profile.at(-1)[2]);
}

// A folded plate extruded along the local tangent. Input polygon runs
// counter-clockwise in (radial distance,height).
function plate(out, angle, shape, half, paint, edge = IRON) {
  const c = Math.cos(angle), s = Math.sin(angle);
  const skin = z => shape.map(([x,y]) => [x*c-z*s, y, x*s+z*c]);
  const back = skin(-half), front = skin(half);
  for (let i=0; i<shape.length; ++i) {
    const j = (i+1) % shape.length;
    out.face([back[i], back[j], front[j], front[i]], edge, 1, [.58,.86,1,.7]);
  }
  out.face(front, paint);
  out.face(back.reverse(), paint, .86);
}

function spar() {
  const out = new Surface();
  turned(out, [
    [-.64,.11,COAL], [-.35,.13,IRON], [-.31,.155,EDGE], [-.18,.155,WARNING],
    [-.16,.12,SHOE], [.24,.12,IRON], [.29,.14,EDGE], [.45,.14,ENAMEL],
    [.47,.1,COAL], [.56,.1,SHOE], [.62,.257,IRON], [.685,.257,WARNING], [.71,.19,COAL],
  ]);
  // A retaining ring splits the two amber windows. The cool running
  // lens from BeaconLampLayer sits on the smaller socket at y=1.073.
  turned(out, [[.803,.216,COAL],[.831,.216,SHOE]]);
  turned(out, [[.953,.246,COAL],[.989,.246,EDGE],[1.025,.12,SHOE]]);
  for (let i=0; i<4; ++i) {
    plate(out, i*Math.PI/2 + .3, [[.19,.66],[.243,.66],[.241,.978],[.19,.978]], .022, EDGE, SHOE);
  }
  return out.geometry(true);
}

function ballast() {
  const out = new Surface();
  turned(out, [
    [-.88,.18,COAL], [-.82,.35,SHOE], [-.79,.394,EDGE], [-.72,.394,WARNING],
    [-.7,.365,COAL], [-.64,.365,IRON], [-.59,.27,ENAMEL], [-.55,.158,SHOE],
  ], 8);
  for (let i=0; i<4; ++i) {
    plate(out, i*Math.PI/2, [[.106,-.61],[.34,-.626],[.148,-.384],[.106,-.38]], .033, SHOE, IRON);
  }
  return out.geometry(true);
}

function vanes() {
  const out = new Surface();
  // Radio blades sit on diagonal brackets, with a clear gap back to
  // the mast and a high-visibility band on each exposed leading edge.
  for (let i=0; i<3; ++i) {
    const a = i*Math.PI*2/3;
    plate(out, a, [[.08,-.225],[.286,-.06],[.286,.036],[.08,-.122]], .041, IRON, EDGE);
    plate(out, a, [[.08,.187],[.29,.12],[.29,.18],[.08,.248]], .028, SHOE, IRON);
    plate(out, a, [[.24,-.2],[.478,-.31],[.495,.227],[.355,.34],[.24,.31]], .032, TILE, EDGE);
    plate(out, a, [[.4,-.11],[.487,-.141],[.49,-.045],[.4,-.014]], .034, ENAMEL);
    plate(out, a, [[.414,.294],[.494,.223],[.494,.282],[.417,.345]], .036, WARNING, WARNING);
  }
  return out.geometry(true);
}

export function buildBuoyHousing(group) {
  function part(key, build) {
    const mesh = new Mesh(getGeometry('beacon:' + key, build), gunSteelMaterial);
    mesh.name = 'RouteBuoy_' + key;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  }
  const mast = part('mast', spar);
  part('base', ballast);
  part('vanes', vanes);
  return mast;
}

// The existing per-buoy signal controls both bands, including loss of
// power. Keep the blink anchor at y=.86 in the original local frame.
export function buoyOptic() {
  const out = new Surface(), glass = 0xffffff;
  for (const [low, high] of [[-.159,-.051],[-.035,.104]]) {
    turned(out, [[low,.16,glass],[low+.022,.205,glass],[high-.025,.205,glass],[high,.17,glass]]);
  }
  return out.geometry(true);
}
