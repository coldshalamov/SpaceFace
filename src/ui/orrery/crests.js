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
import { escapeHtml } from '../views/identity.js';

const { structure: S, form: F, hairline: H } = LINE;
const f = (v) => { const r = Math.round(v * 100) / 100; return Object.is(r, -0) ? 0 : r; };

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
    // Pick head, steel haft and a split ore seam.
    p.fill('M2 15Q5 3 18 2L21 4Q14 5 11 8L7 12L5 17Z');
    p.fill('M10 11L12 9L22 18L19 21Z M3 19L6 18L8 15L12 21H4Z');
  },
  // Crimson Reach: a boarding claw dropped through a ring it has cracked.
  reach: (p) => {
    for (const [a0, a1] of [[-78,-35],[35,78],[108,154],[206,252]]) p.arc(9.6, a0, a1, S);
    p.hollow(12, 5, 2.3, S);
    p.fill('M10.7 7H13.3V15L16 13L14.6 12L19.5 10L18 16L17 15L12 20L7 15L6 16L4.5 10L9.4 12L8 13L10.7 15Z');
  },
  // The Quiet: a sealed eye with a knife slit.
  quiet: (p) => {
    p.fill('M1.5 12Q12 -3 22.5 12Q12 27 1.5 12Z M5.5 12Q12 3 18.5 12Q12 21 5.5 12Z', { 'fill-rule': 'evenodd' });
    p.leaf(0, 4.1, -4.1, 1.8, { waist: 0 });
    p.stroke('M8 2.7H16 M8 21.3H16', H);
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
    p.fill('M2 11Q3 5 10 3L8 8L13 2Q21 4 22 11L16 9L12 12L7 9Z');
    p.fill('M10.8 13H13.2L14 16L20 19L15 18L16 22L12 18L8 22L9 18L4 19L10 16Z');
    p.stroke('M3 13L7 11.8L9 13 M21 13L17 11.8L15 13', H);
  },
  // The Fulfillment: a sealed consignment, each plane split by a stencil cut.
  fulfillment: (p) => {
    p.fill('M12 2L22 7L12 12L2 7Z');
    p.fill('M2 9L11 14V22L2 17Z M13 14L22 9V17L13 22Z');
  },
  // The Archive: the codex opened at its gutter.
  archive: (p) => {
    p.fill('M2 6Q7 6 11 10V18Q7 14 2 14Z M22 6Q17 6 13 10V18Q17 14 22 14Z', { 'fill-rule': 'evenodd' });
    p.fill('M12 1L15 4L12 7L9 4Z M2 16Q8 16 12 20Q16 16 22 16V18Q17 18 12 23Q7 18 2 18Z');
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
  return `<svg xmlns="http://www.w3.org/2000/svg" class="${escapeHtml(className)}" viewBox="0 0 24 24" width="${dimension}" height="${dimension}" fill="none" stroke="currentColor" stroke-width="${F}" stroke-linecap="butt" stroke-linejoin="miter" aria-hidden="true" focusable="false" data-faction="${escapeHtml(key)}">${shown.map(({ tag, ...attrs }) => `<${tag} ${Object.entries(attrs).map(([name, value]) => `${name}="${escapeHtml(value)}"`).join(' ')}/>`).join('')}</svg>`;
}
