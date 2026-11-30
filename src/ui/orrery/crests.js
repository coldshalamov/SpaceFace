// The fourteen faction crests, drawn in the instrument hand (insignia.js) on the 24 grid.
//
// A crest is worn small: 14 px in a comms trace, 22 px on the comms deck, 24–38 px in a contract row
// or on the factions orbit. So each is ONE shape a pilot can tell from its thirteen siblings at that
// size — an octagon, a pick, a lancet, a sealed ring — carrying the same device as the produced hero
// emblem in assets/ui/generated/crests/ (its manifest says what each is), the way a seal carries the
// device of the full achievement.
//
// Three sets came before this one and none survived its size: hand-typed thin lines (which read as a
// "prohibited" sign, wifi arcs and a hand), hex shields whose nested outlines made every power the
// same badge below 48 px, and the hero emblems themselves, which are white blobs below 40 px.
import { insignia, LINE } from './insignia.js';

const { structure: S, form: F, hairline: H } = LINE;
const f = (v) => { const r = Math.round(v * 100) / 100; return Object.is(r, -0) ? 0 : r; };

/** A filled band between two circles: the heavy ring a seal is drawn with. */
const band = (outer, inner) => {
  const circle = (r) => `M${f(12 - r)} 12a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0`;
  return circle(outer) + circle(inner);
};
/** A point on the ellipse of half-axes (rx, ry) centred at (x, y), turned `rot` degrees, at parametric angle t. */
const onOrbit = (x, y, rx, ry, rot, t) => {
  const a = rot * Math.PI / 180, c = Math.cos(t * Math.PI / 180), s = Math.sin(t * Math.PI / 180);
  return [x + rx * c * Math.cos(a) - ry * s * Math.sin(a), y + rx * c * Math.sin(a) + ry * s * Math.cos(a)];
};
/** A lancet: upright sides from the base up to `spring`, closed by two arcs that meet in a point at `apexY`. */
const lancet = (x0, x1, baseY, springY, apexY) => {
  const half = (x1 - x0) / 2, rise = springY - apexY;
  // each arc is centred on the spring line, d beyond the far side of the opening
  const d = (rise * rise - 3 * half * half) / (2 * half), r = 2 * half + d;
  return `M${f(x0)} ${f(baseY)}V${f(springY)}A${f(r)} ${f(r)} 0 0 1 12 ${f(apexY)}A${f(r)} ${f(r)} 0 0 1 ${f(x1)} ${f(springY)}V${f(baseY)}Z`;
};

const DRAW = {
  // Solar Concord Navy: an eight-point star over its sun, inside the chevron-cut octagon.
  scn: (p) => {
    p.ngon(10.2, 8, { rot: 22.5, weight: S });
    p.repeat(4, (a) => p.leaf(a, -7.7, 7.7, 1.7, { waist: 0 }));
    p.repeat(4, (a) => p.leaf(a, -4.7, 4.7, 1.45, { waist: 0 }), { rot: 45 });
    p.dot(12, 12, 1.7);
  },
  // Meridian Trade Syndicate: the balance that weighs a toll, on the meridian post of a globe.
  mts: (p) => {
    p.ring(9.6, S);
    p.line([[12, 6.2], [12, 19]], S);
    p.line([[6.4, 7.6], [17.6, 7.6]], S);
    p.dot(12, 7.6, 1.15);
    for (const x of [6.4, 17.6]) {
      p.line([[x, 7.6], [x, 10.4]], F);
      p.stroke(p.arcD(2.15, 90, 270, [x, 10.4]), F);
      p.stroke(`M${f(x - 2.15)} 10.4h${f(4.3)}`, H);
    }
    p.line([[8.6, 19], [15.4, 19]], S);
    p.stroke('M10.5 13.8h1.5 M10.5 16.2h1.5', H);
  },
  // Drift Miners Collective: the miner's pick, set on the diagonal every prospector knows it by.
  dmc: (p) => {
    // the head is a shallow arc, `span` either side of its crown, whose ends run on to points that
    // curl back toward the haft; the haft leaves the crown at right angles, through the arc's centre
    const crown = 6.9, r = 12.6, span = 32, point = 2.9, rad = Math.PI / 180;
    const c = crown + r * Math.SQRT1_2, on = (phi) => [c + r * Math.cos(phi * rad), c + r * Math.sin(phi * rad)];
    // the way the curve runs on past each end, away from the arc
    const onward = (phi, away) => away < 0 ? [Math.sin(phi * rad), -Math.cos(phi * rad)] : [-Math.sin(phi * rad), Math.cos(phi * rad)];
    p.stroke(`M${on(225 - span).map(f).join(' ')}A${r} ${r} 0 0 1 ${on(225 + span).map(f).join(' ')}`, S);
    for (const [phi, away] of [[225 - span, -1], [225 + span, 1]]) {
      const [ux, uy] = onward(phi, away), [x, y] = on(phi);
      p.dartAt([x + ux * point, y + uy * point], [ux, uy], point, 1.25);
    }
    p.line([[crown, crown], [crown + 13.2, crown + 13.2]], S);
  },
  // Crimson Reach: a boarding claw dropped through a ring it has cracked.
  reach: (p) => {
    for (const [a0, a1] of [[-64, 22], [38, 116], [134, 194], [214, 270]]) p.arc(9.6, a0, a1, S);
    p.hollow(12, 4.6, 1.4, F);
    p.line([[12, 6], [12, 13]], S);
    // two flukes: each an arc from the shaft's foot, curling out and up to a solid tip
    for (const side of [-1, 1]) {
      const a = 22 * Math.PI / 180, [cx, cy] = [12 + side * 3.4, 13];
      p.stroke(side < 0 ? p.arcD(3.4, 90, 22, [cx, cy]) : p.arcD(3.4, 270, 338, [cx, cy]), S);
      p.dartAt(p.on(cx, cy, 3.4, side < 0 ? 22 : 338), [side * Math.cos(a), -Math.sin(a)], 2.6, 1.5);
    }
  },
  // The Quiet: a sealed ring, and the slit of a closed eye.
  quiet: (p) => {
    p.fill(band(9.6, 6.4), { 'fill-rule': 'evenodd' });
    p.leaf(0, 4.7, -4.7, 1.2, { waist: 0 });
  },
  // The Vael: five thorn-blades curling out of one seed.
  vael: (p) => {
    p.dot(12, 12, 1.5);
    p.repeat(5, (a) => p.lash(p.at(1.3, a), p.at(4.4, a + 3), p.at(8, a + 24), p.at(10.6, a + 50), 1.3, 0.04));
  },
  // Free Frontier: a compass rose whose ring is broken open where its long needle leaves it.
  free: (p) => {
    p.arc(9.6, 74, 6, S);
    p.leaf(40, -7.6, 11.4, 1.75, { waist: 2.8 });
    p.leaf(90, -8.2, 8.2, 1.5, { waist: 0 });
    p.leaf(180, -8.2, 8.2, 1.5, { waist: 0 });
    p.dot(12, 12, 1.25);
  },
  // Ascendant Choir: a shrine's lancet window, a halo of rays over its apex.
  choir: (p) => {
    p.stroke(lancet(6.6, 17.4, 21.4, 12.8, 5.6), S);
    p.line([[12, 21.4], [12, 9.8]], F);
    p.stroke('M6.6 16.8Q7.5 13.2 9.3 12.4Q11.1 13.2 12 16.8 M12 16.8Q12.9 13.2 14.7 12.4Q16.5 13.2 17.4 16.8', F);
    p.fan(3, 76, 0, (a) => p.line([p.at(8.7, a), p.at(10.9, a)], F));
  },
  // Helix Directorate: the double strand of a contract's code, under seal.
  helix: (p) => {
    p.ring(9.6, S);
    p.stroke('M8.9 4.6C8.9 8.7 15.1 8.9 15.1 12S8.9 15.3 8.9 19.4', F);
    p.stroke('M15.1 4.6C15.1 8.7 8.9 8.9 8.9 12S15.1 15.3 15.1 19.4', F);
    p.stroke('M9.9 6.6h4.2 M9.9 17.4h4.2', H);
  },
  // The Understory: what fruits out of a dead hull, and the threads it grows from.
  understory: (p) => {
    p.fill('M5.2 12.6a6.8 6.8 0 0 1 13.6 0Z');
    p.line([[10.5, 13.3], [10.5, 16.9]], F); p.line([[13.5, 13.3], [13.5, 16.9]], F);
    p.line([[12, 16.9], [12, 21.3]], F);
    p.line([[12, 17.7], [7.4, 21.1]], F); p.line([[12, 17.7], [16.6, 21.1]], F);
    p.stroke('M9.5 19.5l-1.9-.2 M14.5 19.5l1.9-.2', H);
  },
  // The Fulfillment: the square a route is boxed to, and the tick that says it arrived.
  fulfillment: (p) => {
    p.ngon(8.9, 4, { rot: 45, weight: S });
    p.stroke('M8.2 12.3l2.7 2.8 4.9-6.4', S);
  },
  // The Archive: the codex opened at its gutter.
  archive: (p) => {
    p.stroke('M12 19.6L4.6 17V5.8L12 8.4L19.4 5.8V17Z', S);
    p.line([[12, 8.4], [12, 19.6]], F);
    p.stroke('M6.7 9.4l3.2 1 M6.7 12.2l3.2 1 M14.1 10.4l3.2-1 M14.1 13.2l3.2-1', H);
  },
  // The Pitborn: a gear ring welded out of four scrap plates, and the crowbar that holds its middle.
  pitborn: (p) => {
    p.repeat(4, (a) => p.arc(8.2, a + 6, a + 84, S));
    // eight teeth, solid, two to a plate
    p.repeat(8, (a) => p.poly([p.on(12, 12, 8.2, a - 10.5), p.on(12, 12, 8.2, a + 10.5), p.on(12, 12, 10.6, a + 5.4), p.on(12, 12, 10.6, a - 5.4)]), { rot: 24 });
    p.line([[12, 20.6], [12, 7.6]], S);
    p.stroke(p.arcD(1.8, 90, -90, [10.2, 7.6]), S);
  },
  // The Verge-Layers: the gate ring in section, nacre layer over nacre layer, curling in at the centre.
  verge_layers: (p) => {
    p.ring(9.6, S);
    p.ring(7, H);
    p.spiral(4.6, 1.5, F, { rot: 200, clockwise: false });
  },
};

export const CREST_KEYS = Object.freeze(Object.keys(DRAW));

/** The crest key for a faction id as any screen writes it (`faction_scn`, `crest-verge-layers`, `dmc`), or ''. */
export function crestKey(id) {
  const bare = String(id == null ? '' : id).trim().toLowerCase();
  if (!bare) return '';
  // the id as written, then with a known prefix stripped (`faction_` from the data, `crest-` from the
  // deckplate's old mark names), each also with its separators unified: crest-verge-layers is the one
  // id that was ever spelled both ways
  const stems = [bare, bare.replace(/^crest[-_]/, ''), bare.replace(/^faction[-_]/, '')];
  for (const stem of stems) {
    for (const candidate of [stem, stem.replace(/-/g, '_')]) {
      if (Object.prototype.hasOwnProperty.call(DRAW, candidate)) return candidate;
    }
  }
  return '';
}

const cut = new Map();
/** A crest's parts, cut on first use and kept (arsenalMarks.js markParts). */
export function crestParts(key) {
  let parts = cut.get(key);
  if (!parts) {
    const draw = DRAW[key];
    if (!draw) return null;
    const pen = insignia(12, 12);
    draw(pen);
    parts = pen.parts;
    cut.set(key, parts);
  }
  return parts;
}

const escape = (value) => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

/**
 * A crest's inline SVG, in `currentColor`. Below 20 px the hairlines go: at 14 px they were half a
 * pixel and only greyed the shape they sat in. An unknown id renders nothing — a wrong crest on a
 * power is worse than none, so the caller chooses its fallback.
 */
export function crestSvg(id, size = 24, className = 'sx-ico sx-ico--crest') {
  const key = crestKey(id);
  const parts = key && crestParts(key);
  if (!parts) return '';
  const px = Number(size);
  const dimension = Number.isFinite(px) ? Math.max(8, Math.min(256, px)) : 24;
  const shown = dimension < 20 ? parts.filter((part) => !(Number(part['stroke-width']) <= LINE.hairline)) : parts;
  return `<svg xmlns="http://www.w3.org/2000/svg" class="${escape(className)}" viewBox="0 0 24 24" width="${dimension}" height="${dimension}" fill="none" stroke="currentColor" stroke-width="${F}" stroke-linecap="butt" stroke-linejoin="miter" aria-hidden="true" focusable="false" data-faction="${escape(key)}">${shown.map(({ tag, ...attrs }) => `<${tag} ${Object.entries(attrs).map(([name, value]) => `${name}="${escape(value)}"`).join(' ')}/>`).join('')}</svg>`;
}
