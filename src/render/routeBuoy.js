import { Mesh } from 'three';
import { Surface } from './machinedSurface.js';
import { getGeometry } from './visualResources.js';

const IRON = 0x546875, EDGE = 0x9bb5b9, COAL = 0x15212e, SHOE = 0x2e414e;
const ENAMEL = 0xd4c6a6, WARNING = 0xe37822, TILE = 0x204963;

// Consecutive shoulders of one turned part. Clockwise in XZ so the
// top cap faces +Y and the collar shades into the recess below it.
function turned(out, profile, n = 10, openBase = false) {
  let prev;
  for (const [y, r, colour] of profile) {
    const ring = Array.from({ length:n }, (_, i) => {
      const a = (i + .5) * Math.PI * 2 / n;
      return [r*Math.cos(a), y, -r*Math.sin(a)];
    });
    if (prev) out.sleeve(prev, ring, colour, .67);
    else if (!openBase) out.face([...ring].reverse(), colour, .48);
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
  const patina = shape.map(([,y], i) => .76 + y*.18 + .17*Math.cos(i*1.8 + angle));
  out.face(front, paint, 1, patina);
  out.face(back.reverse(), paint, .91, patina.reverse());
}

function spar(out) {
  turned(out, [
    [-.64,.11,COAL], [-.35,.13,IRON], [-.31,.155,EDGE], [-.18,.155,WARNING],
    [-.16,.12,SHOE], [.18,.12,IRON], [.205,.126,COAL], [.226,.126,EDGE],
    [.24,.12,SHOE], [.29,.14,EDGE], [.45,.14,ENAMEL],
    [.47,.1,COAL], [.56,.1,SHOE], [.62,.257,IRON], [.685,.257,WARNING], [.71,.19,COAL],
  ], 10, true); // Seated inside the ballast.
  // A retaining ring splits the two amber windows. The cool running
  // lens from BeaconLampLayer sits on the smaller socket at y=1.073.
  turned(out, [[.803,.216,COAL],[.831,.216,SHOE]]);
  turned(out, [[.953,.246,COAL],[.989,.246,EDGE],[1.025,.12,SHOE]]);
  for (let i=0; i<4; ++i) {
    plate(out, i*Math.PI/2 + .3, [[.19,.66],[.243,.66],[.241,.978],[.19,.978]], .022, EDGE, SHOE);
  }
}

function ballast(out) {
  turned(out, [
    [-.88,.18,COAL], [-.82,.35,SHOE], [-.79,.394,EDGE], [-.72,.394,WARNING],
    [-.7,.365,COAL], [-.64,.365,IRON], [-.59,.27,ENAMEL], [-.55,.158,SHOE],
  ], 8);
  for (let i=0; i<4; ++i) {
    plate(out, i*Math.PI/2, [[.106,-.61],[.34,-.626],[.148,-.384],[.106,-.38]], .033, SHOE, IRON);
  }
}

// Flush inserts on both faces of the vane. Keep the seams large enough
// to read on approach, with bare alloy where the access plate slides.
function inserts(out, angle, index) {
  const c = Math.cos(angle), s = Math.sin(angle);
  function panel(shape, tint, height, gains) {
    const face = side => shape.map(([x,y]) => [x*c-side*height*s, y, x*s+side*height*c]);
    out.face(face(1), tint, 1, gains);
    out.face(face(-1).reverse(), tint, .91, gains?.reverse());
  }
  panel([[.267,.014],[.46,-.004],[.46,.21],[.36,.3],[.267,.272]], SHOE,.0345,[.19,.28,.52,.86,.43]);
  panel([[.281,.029],[.446,.016],[.446,.196],[.36,.27],[.281,.251]], IRON,.037,[.46,.29,.59,.74,.66]);
  for (let i=0;i<3;++i) {
    const y = .056 + i*.05;
    panel([[.307,y],[.42,y-.015],[.42,y+.011],[.307,y+.023]],COAL,.039,[.34,.49,.98,.81]);
  }
  // Stencilled identification band wraps the vane. Paint is flush,
  // with the dark diagonal left unpainted at the outer edge.
  panel([[.4,-.11],[.48,-.138],[.486,-.045],[.4,-.014]],ENAMEL,.034,[.56,.84,1,.82]);
  panel([[.439,-.125],[.454,-.13],[.472,-.04],[.456,-.034]],COAL,.036,[.4,.6,.9,.8]);
  panel([[.269,-.164],[.386,-.22],[.301,-.158],[.275,-.157]],EDGE,.034,[.33,.79,.32,.63]);
  const y = .184 + index*.019;
  panel([[.249,y],[.264,y],[.264,y+.073],[.255,y+.059]],WARNING,.035);
  panel([[.45,-.248],[.466,-.258],[.466,-.193],[.45,-.184]],SHOE,.035);
}

function vanes(out) {
  // Radio blades sit on diagonal brackets, with a clear gap back to
  // the mast and a high-visibility band on each exposed leading edge.
  for (let i=0; i<3; ++i) {
    const a = i*Math.PI*2/3;
    plate(out, a, [[.08,-.225],[.286,-.06],[.286,.036],[.08,-.122]], .041, IRON, EDGE);
    plate(out, a, [[.08,.187],[.29,.12],[.29,.18],[.08,.248]], .028, SHOE, IRON);
    plate(out, a, [[.24,-.2],[.478,-.31],[.495,.227],[.355,.34],[.24,.31]], .032, TILE, EDGE);
    plate(out, a, [[.414,.294],[.494,.223],[.494,.282],[.417,.345]], .036, WARNING, WARNING);
    inserts(out, a, i);
  }
}

function housing() {
  const out = new Surface();
  spar(out);
  ballast(out);
  vanes(out);
  // The spindle and fin roots sit in the lee of the signal housing.
  // Bake only their occlusion, never the direction of the local star.
  for (let i = 0; i < out.positions.length; i += 3) {
    const y = out.positions[i + 1], r = Math.hypot(out.positions[i], out.positions[i + 2]);
    const neck = y > .45 && y < .61 ? .62 : 1;
    const recess = Math.min(1, Math.max(0, (.27 - r) * 7));
    const contact = Math.min(1, Math.max(0, (.38 - Math.abs(y + .04)) * 6));
    const occlusion = neck * (1 - .56 * recess * contact);
    out.colors[i] *= occlusion;
    out.colors[i + 1] *= occlusion;
    out.colors[i + 2] *= occlusion;
  }
  return out.geometry(true);
}

export function buildBuoyHousing(group, steel) {
  const body = new Mesh(getGeometry('beacon:body', housing), steel);
  body.name = 'RouteBuoy_mast';
  body.receiveShadow = true;
  group.add(body);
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
