// Authored sigils for the Crucible door's character select. Each starter build and each swarm
// stake gets its own mark so a roster of ten builds never reads as ten copies of one hull render.
// The mark describes the build's FUNCTION (the way it fights), not the hull it rides — seven of the
// ten starters share two hulls, so the hull render cannot be their face.
//
// Cut on the instrument hand's 24 grid (insignia.js) in its three weights, with solid tapered pointers
// for whatever moves or leads: the same contract as the arsenal marks. Same data too — SVG source, not
// an icon font; currentColor throughout; no fetch or render loop. They were drawn by eye on a 128-unit
// frame at one 2-unit stroke: a 0.6 px line at the 38 px the select wears them, some marks wide, some
// half the frame. Now every mark fills about the same 9.5-10 units of the frame.
import { insignia, LINE } from './insignia.js';

const { structure: S, form: F, hairline: H } = LINE;

/** A point at radius r and dial angle deg round the mark's centre (dial degrees: 0 is up, clockwise). */
const on = (r, deg) => [12 + r * Math.sin(deg * Math.PI / 180), 12 - r * Math.cos(deg * Math.PI / 180)];

const DRAW = {
  // Web Weaver — a loom under tension: warp lines converging on a caught shuttle.
  web_weaver: (p) => {
    p.poly([[5, 18.6], [19, 18.6], [16.4, 21.4], [7.6, 21.4]]);
    p.stroke('M7.4 18.6V4 M9.7 18.6V3.4 M12 18.6V3 M14.3 18.6V3.4 M16.6 18.6V4', H);
    p.stroke('M5.6 11.6H18.4 M6.6 15.2H17.4', F);
    p.at_(12, 7.2, (loom) => loom.leaf(90, -2.8, 2.8, 1.3, { waist: 0 }));
  },
  // Ricochet Runner — one line of travel banking off walls into a head.
  ricochet_runner: (p) => {
    p.stroke('M3.6 19.8L8.8 8.4L15.2 19.8L18.6 12.6', S);
    p.dartAt([20.6, 8.2], [0.47, -0.88], 3.2, 1.8);
    p.hollow(8.8, 8.4, 1.35, F);
  },
  // Baseline Energy — two capacitor plates with a steady field held between.
  energy_baseline: (p) => {
    p.poly([[5.2, 7.6], [8, 7.6], [8, 16.4], [5.2, 16.4]]);
    p.poly([[16, 7.6], [18.8, 7.6], [18.8, 16.4], [16, 16.4]]);
    p.stroke('M6.6 7.6V4.4 M17.4 7.6V4.4 M6.6 16.4V19.6 M17.4 16.4V19.6', F);
    p.stroke('M10.6 9.6H13.4 M10.6 12H13.4 M10.6 14.4H13.4', H);
  },
  // Veil Step — the shadow holds the start while the hull steps through the veil to the landing.
  veil_step: (p) => {
    p.at_(6.8, 14.4, (shadow) => shadow.ngon(4.2, 4, { weight: S }));
    p.stroke('M12.4 3.4V20.6', H, { 'stroke-dasharray': '1.1 1.3' });
    p.stroke('M10.4 12.6L14.2 10.6', H);
    p.at_(18, 8.4, (hull) => hull.ngon(3.3, 4));
  },
  // Boomerang Bomb Run — the banked lane out and back, one bomb let go under the turn.
  boomerang_bomb_run: (p) => {
    p.stroke('M8 21.6V9.4A4 4 0 0 1 16 9.4V18.2', S);
    p.dartAt([16, 21.6], [0, 1], 3.2, 1.9);
    p.dot(12, 16.6, 1.6);
    p.stroke('M12 14.9V13.6', F);
  },
  // Pinball Rush — the lane charged, the hull loosed at the bumper.
  pinball_rush: (p) => {
    p.stroke('M3.4 12H15.4', S);
    p.dartAt([18.4, 12], [1, 0], 3.4, 2.8);
    p.hollow(20.4, 12, 1.35, F);
    p.stroke('M5.4 9.2L3.8 7.2 M8.6 9.2L7 7.2 M5.4 14.8L3.8 16.8 M8.6 14.8L7 16.8', H);
  },
  // Baseline Kinetic — a slug seated in a rail channel, primed.
  kinetic_baseline: (p) => {
    p.stroke('M3.6 6.4H20.4 M3.6 17.6H20.4', S);
    p.stroke('M3.6 6.4V9.6 M20.4 6.4V9.6 M3.6 17.6V14.4 M20.4 17.6V14.4', S);
    p.dartAt([17.6, 12], [1, 0], 9.4, 2.5);
    p.stroke('M5.4 12H7.4', H);
  },
  // Physics Toolkit — a mass orbiting a well: two tracks, one bead, one fall line.
  physics_toolkit: (p) => {
    p.ring(9.8, H);
    p.ring(6, F);
    p.dot(12, 12, 1.6);
    p.dot(...on(9.8, 52), 1.5);
    p.stroke(p.path([on(9.8, 52), on(7.4, 52)]), S);
  },
  // Massline Rig — a winch drum paying line out to a hanging hook.
  massline_rig: (p) => {
    p.hollow(8.4, 10.4, 4.4, S);
    p.at_(8.4, 10.4, (drum) => drum.ring(2.6, F));
    p.at_(8.4, 10.4, (drum) => drum.dot(8.4, 10.4, 1.1));
    p.stroke('M12.8 10.4H19.6V15.2A2.6 2.6 0 0 1 14.4 15.2V13.4', S);
    p.stroke('M4.4 18.8H12.4', F);
  },
  // Storm Carom Forge — an anvil under a held arc bolt: the forge that banks storms.
  storm_carom_forge: (p) => {
    p.poly([[5.6, 15], [18.4, 15], [16.8, 17.2], [13.6, 17.2], [13.6, 20], [10.4, 20], [10.4, 17.2], [7.2, 17.2]]);
    p.bolt(12.6, 2.6, 10.4, 12.6, 3.1);
    p.stroke('M7.2 21.6H16.8', F);
  },
  // Bolt — a dart leant into one wide bank: speed, wide turns.
  hornet_fast_clumsy: (p) => {
    p.leaf(14, -3.4, 10, 3.1, { waist: 1.6 });
    p.arc(9.2, 112, 248, S);
  },
  // Hinge — two plates rotating on one pin: nimble, deliberate.
  hornet_nimble_slow: (p) => {
    p.poly([[3.6, 6.2], [10.4, 9.8], [10.4, 14.2], [3.6, 17.8]]);
    p.poly([[20.4, 6.2], [13.6, 9.8], [13.6, 14.2], [20.4, 17.8]]);
    p.hollow(12, 12, 1.7, S);
  },
  // Mirror Demonstrator — one course split round a mirror plane: symmetric, deliberate.
  mirror_demonstrator: (p) => {
    p.poly([[11.2, 2.8], [12.8, 2.8], [12.8, 21.2], [11.2, 21.2]]);
    p.stroke('M3.4 12H10', S);
    p.stroke('M14.6 8.6L19.4 5 M14.6 15.4L19.4 19', S);
    p.dartAt([20.8, 4], [0.81, -0.59], 2.8, 1.6);
    p.dartAt([20.8, 20], [0.81, 0.59], 2.8, 1.6);
  },
};

/** One mark per swarm stake id (src/data/swarmStakes.js): a service ladder of chevrons. */
const STAKE_DRAW = {
  // Exhibition — one chevron at rest on a plinth: the display bout.
  exhibition: (p) => {
    p.stroke(p.path([[7.2, 10], [12, 5.2], [16.8, 10]]), S);
    p.stroke('M12 10V16.4', F);
    p.stroke('M8.8 16.4H15.2 M6.8 20.4H17.2', S);
  },
  // Contender — two chevrons: the tuned baseline.
  contender: (p) => {
    p.stroke(p.path([[7.2, 8.6], [12, 3.8], [16.8, 8.6]]), S);
    p.stroke(p.path([[7.2, 14.2], [12, 9.4], [16.8, 14.2]]), S);
    p.stroke('M8.8 19.6H15.2 M6.8 22H17.2', S);
  },
  // Veteran — three chevrons and a notched tally bar.
  veteran: (p) => {
    p.stroke(p.path([[7.4, 7.2], [12, 2.6], [16.6, 7.2]]), S);
    p.stroke(p.path([[7.4, 12.2], [12, 7.6], [16.6, 12.2]]), S);
    p.stroke(p.path([[7.4, 17.2], [12, 12.6], [16.6, 17.2]]), S);
    p.stroke('M5.6 21.6H18.4', S);
    p.stroke('M8.6 21.6V19.9 M12 21.6V19.9 M15.4 21.6V19.9', F);
  },
  // Ironbound — a riveted frame: nothing gives, nothing is given back.
  ironbound: (p) => {
    p.case(9, 3.2, S);
    p.stroke('M3 12H21', F);
    for (const [x, y] of [[6.2, 6.2], [17.8, 6.2], [6.2, 17.8], [17.8, 17.8]]) p.dot(x, y, 1);
  },
};

/** Every mark cut once at load: a table of parts, as the arsenal and the crests keep theirs. */
const cutAll = (table) => Object.freeze(Object.fromEntries(Object.entries(table).map(([key, draw]) => {
  const pen = insignia(12, 12);
  draw(pen);
  return [key, Object.freeze(pen.parts.map((part) => Object.freeze(part)))];
})));

export const BUILD_SIGILS = Object.freeze(cutAll(DRAW));

export const STAKE_MARKS = Object.freeze(cutAll(STAKE_DRAW));

/**
 * Decorative by design, like equipmentSvg: the surrounding control supplies the name and terms.
 * Returns null without a capable document so headless callers keep their plain path.
 */
export function sigilSvg(marks, key, doc = globalThis.document, className = 'orr-sigil') {
  const mark = key && marks[key];
  if (!mark || !doc || typeof doc.createElementNS !== 'function') return null;
  const ns = 'http://www.w3.org/2000/svg';
  const svgNode = doc.createElementNS(ns, 'svg');
  for (const [attr, value] of Object.entries({ viewBox: '0 0 24 24', class: className,
    fill: 'none', stroke: 'currentColor', 'stroke-width': F, 'stroke-linejoin': 'miter',
    'stroke-linecap': 'butt', 'aria-hidden': 'true', focusable: 'false', 'data-sigil': key })) {
    svgNode.setAttribute(attr, value);
  }
  for (const { tag, ...attrs } of mark) {
    const node = doc.createElementNS(ns, tag);
    for (const [attr, value] of Object.entries(attrs)) node.setAttribute(attr, String(value));
    svgNode.appendChild(node);
  }
  return svgNode;
}
