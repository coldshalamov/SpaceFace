// The printed poster on each Pilot card: a gig poster in one ink.
//
// Two presses print them, and a card is printed on one only:
//   * the painted sheets (assets/ui/generated/card-posters, 480 px squares; tools/art/house-prints/README.md);
//   * the press below, which lays the same four inks the same way round a shape, in code, from a card's
//     subject. A new card's poster is a subject of a dozen lines here, not another painted sheet.
// A card hangs its own print. The one exception is two cards with one name (Adventure's Long Reel and
// Swarm's): they are one card to the player and share. A card that reached neither press landed without
// its picture: test/card-posters-hang.test.mjs fails on it, and until that is fixed it hangs its
// branch's print rather than an empty frame.

import { runtimeAssetUrl } from '../core/runtimeAssetUrl.js';
import { hash32 } from '../core/rng.js';

const ROOT = 'assets/ui/generated/card-posters/';

export const PRINTS = new Set([
  'tumbler', 'gunner_plus_shot', 'gunner_bounce', 'gunner_pierce', 'gunner_flame', 'gunner_rapid_fire', 'gunner_steady_hands',
  'gunner_hollow_point', 'gunner_drum', 'gunner_spin_up', 'gunner_execution', 'chain_reactor',
  'bruiser_knockback', 'bruiser_stagger', 'bruiser_cue_sight', 'bruiser_billiards', 'bruiser_pass_it_on', 'bruiser_wall_splat',
  'bruiser_newtons_cradle', 'bruiser_heavy_slugs', 'evolution_wrecking_ball', 'evolution_pile_driver', 'evolution_freight_train', 'evolution_orbital_saw',
  'rigger_long_reel_rank', 'rigger_quick_latch', 'rigger_hummingbird', 'rigger_crane', 'rigger_cheese_wire', 'conjurer_pull_rank', 'conjurer_shove_rank', 'conjurer_strong_mind', 'conjurer_wide_mind_rank',
  'conjurer_cold_grip', 'conjurer_quick_cast', 'conjurer_wide_bore', 'conjurer_implode', 'conjurer_heavy_shove', 'conjurer_vortex',
  'conjurer_shove_wave', 'conjurer_echo', 'conjurer_combo', 'conjurer_plow_scoop', 'conjurer_plow_sluice', 'conjurer_avalanche',
  'juggernaut_plating', 'juggernaut_shield', 'juggernaut_ram_plate', 'juggernaut_ballast', 'juggernaut_thick_skin', 'juggernaut_snowplough',
  'juggernaut_run_up', 'juggernaut_shoulder_check', 'juggernaut_last_stand', 'juggernaut_dozer_blade', 'juggernaut_juggernaut', 'evolution_meteor_shower',
  'ghost_cloak', 'ghost_cold_drift', 'ghost_ambush', 'ghost_deep_shroud', 'ghost_vanish', 'ghost_phantom',
  'legendary_domino', 'legendary_graviton_heart', 'legendary_volatile_hulls', 'legendary_bumper_walls', 'legendary_second_sun', 'legendary_chain_feeder',
  'legendary_echo', 'evolution_black_hole',
  'gunner_gold_thread', 'gunner_ricochet',
  'conjurer_telekinesis',
  'trader_long_memory', 'trader_market_sense', 'trader_soft_hands', 'trader_quick_turn',
  'trader_broker_margin', 'trader_bulk_ledger', 'trader_golden_route',
  'prospector_deep_bite', 'prospector_ore_magnet', 'prospector_quick_rover', 'prospector_clean_cut',
  'prospector_deep_assay', 'prospector_seam_sense', 'prospector_motherlode',
  'builder_foundations', 'builder_tight_packing', 'builder_yard_hand', 'builder_field_kit',
  'builder_hardened_pads', 'builder_drone_wing', 'builder_foreman',
]);

// Adventure's card and Swarm's ranked one share a name, so they share a picture.
const SAME_PRINT = Object.freeze({
  rigger_long_reel: 'rigger_long_reel_rank', conjurer_wide_mind: 'conjurer_wide_mind_rank',
});

/** What a card hangs while it has no picture of its own: its branch's print. No dealt card should need one (the test). */
export const BRANCH_PRINT = Object.freeze({
  gunner: 'gunner_rapid_fire', bruiser: 'bruiser_knockback', rigger: 'rigger_quick_latch', conjurer: 'conjurer_strong_mind',
  juggernaut: 'juggernaut_plating', ghost: 'ghost_cloak', trader: 'ph_trade', prospector: 'ph_mine', builder: 'ph_build',
});

// The ink each branch is printed in, measured off the posters: the card's banner is the same flood of colour.
const INK = Object.freeze({
  tumbler: '#fa9810', gunner: '#fa9810', chain: '#fa9810', bruiser: '#f94c2e', rigger: '#1dcee9', conjurer: '#ad6ff8',
  juggernaut: '#7cd440', ghost: '#80a4da', legendary: '#fd6f03', ph: '#fd7202', evolution: '#f94c2e',
  trader: '#fd7202', prospector: '#fd7202', builder: '#fd7202',
  evolution_black_hole: '#fd7302', evolution_meteor_shower: '#7cd440', evolution_turncoat: '#1dcee9',
});

// ---------------------------------------------------------------------------------------------
// The press. One ink, one huge subject, no words.
//
// The four inks are the painted sheets': the flood, its deeper shade for the dots and every shadow
// that is not line, near-black navy for line and under-print, warm bone for the lit shape. The light
// stands upper left, so the under-print sits a hair low and right (ink off the register) and the far
// side of a shape is printed in the ink. A sheet is drawn from its card's id alone: the same bytes
// every time, and nothing to ship.
//
// A subject is a short list of calls. The card crops the square to a tall slit on a phone, so the joke
// stays inside x 120 to 360 and y 96 to 384; only the flood, the dots and the spray go past it.

const NAVY = '#0b1118';
const BONE = '#f5e3c0';
const POSTER_PX = 480;
const OUTLINE = 11;
/** Where the light comes from, as a unit vector from the upper left. */
const LIGHT = [0.62, 0.78];
/** How much of the flood is left in the two dot screens: the fine one over the whole sheet, the deep one in a corner. */
const FINE = [0.96, 0.87, 0.97];
const DEEP = [0.88, 0.72, 0.9];

const n1 = (v) => Math.round(v * 10) / 10;
const list = (points) => points.map(([x, y]) => `${n1(x)},${n1(y)}`).join(' ');

function seedOf(text) {
  return hash32(text);
}

/** A small seeded stream: the nicks and the spray fall the same way on every printing. */
function noise(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The ink, deeper: the dot screens, and every shadow that is not navy. `k` is how much of each channel is left. */
function shadeOf(ink, k) {
  const n = parseInt(ink.slice(1), 16);
  const channel = (shift, at) => Math.min(255, Math.round(((n >>> shift) & 255) * k[at]));
  return `rgb(${channel(16, 0)},${channel(8, 1)},${channel(0, 2)})`;
}

/** One sheet on the press. Every call prints at once, in the order it is made. */
function sheet(ink, seed) {
  const random = noise(seed);
  const shade = shadeOf(ink, DEEP);
  const defs = [];
  const body = [];
  let count = 0;
  const next = (tag) => `sf${tag}${count += 1}`;

  const trace = (points, close) => points
    .map(([x, y], i) => `${i ? 'L' : 'M'}${n1(x)} ${n1(y)}`).join('') + (close ? 'Z' : '');
  const bounds = (points) => points.reduce(
    (b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)],
    [Infinity, Infinity, -Infinity, -Infinity]);

  /** A shape as the press prints it: the under-print, then outline and fill, then its far side. */
  function shape(d, { fill = BONE, width = OUTLINE, under = true, far = fill === BONE ? 0.3 : 0, box = [0, 0, POSTER_PX, POSTER_PX] } = {}) {
    const lined = fill !== NAVY;
    if (lined && under) body.push(`<path d="${d}" fill="${NAVY}" transform="translate(7 7)"/>`);
    body.push(`<path d="${d}" fill="${fill}"${lined && width ? ` stroke="${NAVY}" stroke-width="${n1(width)}" stroke-linejoin="round"` : ''}/>`);
    if (!far) return;
    const [x0, y0, x1, y1] = box;
    const along = (p) => p[0] * LIGHT[0] + p[1] * LIGHT[1];
    const edge = along([x0, y0]) + (along([x1, y1]) - along([x0, y0])) * (1 - far);
    const [nx, ny] = LIGHT;
    const [tx, ty] = [-ny, nx];
    const reach = POSTER_PX * 2.5;
    const corner = (a, b) => [edge * nx + tx * a + nx * b, edge * ny + ty * a + ny * b];
    const clip = next('c');
    defs.push(`<clipPath id="${clip}"><path d="${d}"/></clipPath>`);
    body.push(`<polygon points="${list([corner(reach, 0), corner(-reach, 0), corner(-reach, reach), corner(reach, reach)])}" fill="${ink}" clip-path="url(#${clip})"/>`);
  }

  /**
   * The dot field behind the subject, as the later sheets print it: the whole sheet in a fine screen a
   * shade under the flood, then one corner in a coarser screen of the deeper shade, its edge sprayed ragged.
   */
  function field(corner) {
    const screen = (pitch, dot, colour, turn) => {
      const id = next('d');
      defs.push(`<pattern id="${id}" width="${pitch}" height="${pitch}" patternUnits="userSpaceOnUse" patternTransform="rotate(${turn})"><circle cx="${pitch / 2}" cy="${pitch / 2}" r="${dot}" fill="${colour}"/></pattern>`);
      return `url(#${id})`;
    };
    body.push(`<rect width="${POSTER_PX}" height="${POSTER_PX}" fill="${screen(10, 2.2, shadeOf(ink, FINE), 18)}"/>`);
    const [x, y] = { nw: [0, 0], ne: [POSTER_PX, 0], sw: [0, POSTER_PX], se: [POSTER_PX, POSTER_PX] }[corner];
    const [dx, dy] = [x ? -1 : 1, y ? -1 : 1];
    const [a, b, c] = [[x, y], [x + dx * 360, y], [x, y + dy * 360]];
    body.push(`<polygon points="${list([a, b, c])}" fill="${screen(13.5, 4, shade, -11)}"/>`);
    // Dry brush along the hypotenuse: short strokes that thin the field out instead of a ruled edge.
    for (let i = 0; i < 26; i += 1) {
      const t = 0.04 + random() * 0.92;
      const inset = random() * 26;
      const [px, py] = [b[0] + (c[0] - b[0]) * t - dx * inset, b[1] + (c[1] - b[1]) * t - dy * inset];
      const len = (10 + random() * 22) * (random() < 0.5 ? 1 : -1);
      line([[px + dx * len, py - dy * len], [px - dx * len, py + dy * len]], 3 + random() * 3, { colour: shade, outline: 0 });
    }
  }

  /** Spray off the can: a scatter of dots at the edges, kept clear of the subject. A tenth of them are bone, the spray of light. */
  function speckle({ clear = [240, 250, 185] } = {}) {
    for (let i = 0; i < 66; i += 1) {
      const x = random() * POSTER_PX;
      const y = random() * POSTER_PX;
      if (Math.hypot(x - clear[0], y - clear[1]) < clear[2]) continue;
      const roll = random();
      body.push(`<circle cx="${n1(x)}" cy="${n1(y)}" r="${n1(1 + random() * 2.4)}" fill="${roll < 0.6 ? shade : roll < 0.9 ? NAVY : BONE}"/>`);
    }
  }

  /** A flat-cut shape. `rough` nicks its edges the way a hand-cut stencil is nicked. */
  function poly(points, { rough = 1.2, ...rest } = {}) {
    const cut = rough ? points.map(([x, y]) => [x + (random() - 0.5) * 2 * rough, y + (random() - 0.5) * 2 * rough]) : points;
    shape(trace(cut, true), { box: bounds(points), ...rest });
  }

  /** A round shape, centred on x and y. */
  function disc(x, y, r, rest) {
    shape(`M${n1(x - r)} ${n1(y)}a${n1(r)} ${n1(r)} 0 1 0 ${n1(2 * r)} 0a${n1(r)} ${n1(r)} 0 1 0 ${n1(-2 * r)} 0Z`,
      { box: [x - r, y - r, x + r, y + r], ...rest });
  }

  /** A lump of rock or ore: a shape of `sides` faces, no two alike, the same for the same seed. */
  function lump(x, y, r, { sides = 7, spread = 0.2, ...rest } = {}) {
    poly(Array.from({ length: sides }, (_, i) => {
      const a = (Math.PI * 2 * i) / sides;
      const rr = r * (1 - spread + random() * spread * 2);
      return [x + Math.cos(a) * rr, y + Math.sin(a) * rr];
    }), rest);
  }

  /** A cut stone, the way a prospector draws one: a table on top, a point below, the facets in navy. */
  function gem(x, y, r, { turn = 0, ...rest } = {}) {
    const face = ([a, b]) => [x + (Math.cos(turn) * a - Math.sin(turn) * b) * r, y + (Math.sin(turn) * a + Math.cos(turn) * b) * r];
    const [l, r2, f] = [face([-0.85, -0.25]), face([0.85, -0.25]), face([0, 1])];
    const [ta, tb, ca, cb] = [face([-0.5, -0.7]), face([0.5, -0.7]), face([-0.22, -0.22]), face([0.22, -0.22])];
    poly([ta, tb, r2, f, l], { far: 0.45, ...rest });
    for (const [a, b] of [[l, r2], [ta, ca], [tb, cb], [ca, f], [cb, f]]) {
      line([a, b], Math.max(3, r * 0.16), { colour: NAVY, outline: 0 });
    }
  }

  /** A stroke with weight to it: a beam, a wire, a seam. `bridges` are where the stencil keeps its bridges. */
  function line(points, width, { colour = BONE, outline = OUTLINE, under = true, bridges = [] } = {}) {
    const d = trace(points, false);
    const paint = (at, w) => ` stroke="${at}" stroke-width="${n1(w)}" stroke-linecap="round" stroke-linejoin="round" fill="none"`;
    const lined = colour !== NAVY;
    // Only an outlined stroke is an object with an under-print; a bare one is a detail drawn on top.
    if (lined && outline && under) body.push(`<path d="${d}"${paint(NAVY, width + 2 * outline + 8)} transform="translate(6 6)"/>`);
    if (lined && outline) body.push(`<path d="${d}"${paint(NAVY, width + 2 * outline)}/>`);
    body.push(`<path d="${d}"${paint(colour, width)}/>`);
    const lengths = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1]));
    for (const at of bridges) {
      let left = lengths.reduce((a, b) => a + b, 0) * at;
      let i = 0;
      while (i < lengths.length - 1 && left > lengths[i]) left -= lengths[i++];
      const [a, b] = [points[i], points[i + 1]];
      const len = lengths[i] || 1;
      const [ux, uy] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
      const [px, py] = [a[0] + ux * left, a[1] + uy * left];
      const across = width / 2 + outline + 1;
      body.push(`<path d="M${n1(px - uy * across)} ${n1(py + ux * across)}L${n1(px + uy * across)} ${n1(py - ux * across)}" stroke="${ink}" stroke-width="7" fill="none"/>`);
    }
  }

  /** An open ring, the way a coin or a nozzle mouth reads. */
  function ring(x, y, r, width, colour = BONE) {
    body.push(`<circle cx="${n1(x)}" cy="${n1(y)}" r="${n1(r)}" fill="none" stroke="${colour}" stroke-width="${n1(width)}"/>`);
  }

  /** A starburst: the print's mark for a hit, a shine or a joint that pays. `uneven` shortens every other tip, the way a burst tears. */
  function star(x, y, r, { tips = 8, inner = 0.42, colour = BONE, turn = 0, uneven = 0 } = {}) {
    poly(Array.from({ length: 2 * tips }, (_, i) => {
      const a = turn + (Math.PI * i) / tips;
      const rr = i % 2 ? r * inner : r * (i % 4 === 2 ? 1 - uneven : 1);
      return [x + Math.cos(a) * rr, y + Math.sin(a) * rr];
    }), { fill: colour, width: 0, under: false, far: 0 });
  }

  /** Short strokes flying out between two angles: spray, speed, a shine. */
  function ticks(x, y, { from, to, count, r0, r1, width = 7, colour = BONE }) {
    for (let i = 0; i < count; i += 1) {
      const a = from + ((to - from) * i) / Math.max(1, count - 1);
      line([[x + Math.cos(a) * r0, y + Math.sin(a) * r0], [x + Math.cos(a) * r1, y + Math.sin(a) * r1]],
        width, { colour, outline: 5, under: false });
    }
  }

  /** Rivets, each a sunken head with its catch of light. */
  function rivets(points, r = 5.5) {
    for (const [x, y] of points) {
      disc(x, y, r, { fill: NAVY, under: false, far: 0 });
      disc(x - r * 0.25, y - r * 0.25, r * 0.4, { fill: BONE, width: 0, under: false, far: 0 });
    }
  }

  /** A gear: square teeth on a circle, the house's own shape. */
  function gear(x, y, r, { teeth = 9, depth = 0.22, ...rest } = {}) {
    const points = [];
    for (let i = 0; i < teeth; i += 1) {
      for (const [at, rr] of [[0, 1 - depth], [0.18, 1], [0.5, 1], [0.68, 1 - depth]]) {
        const a = (Math.PI * 2 * (i + at)) / teeth;
        points.push([x + Math.cos(a) * r * rr, y + Math.sin(a) * r * rr]);
      }
    }
    poly(points, rest);
  }

  /** A crate: the hold, in one object. */
  function crate(x, y, s, { angle = 0, ...rest } = {}) {
    const h = s / 2;
    const i = h - s * 0.13;
    const brace = Math.max(6, s * 0.07);
    const open = body.length;
    poly([[x - h, y - h], [x + h, y - h], [x + h, y + h], [x - h, y + h]], rest);
    line([[x - i, y - i], [x + i, y + i]], brace, { colour: NAVY, outline: 0 });
    line([[x + i, y - i], [x - i, y + i]], brace, { colour: NAVY, outline: 0 });
    body.splice(open, 0, `<g transform="rotate(${n1(angle)} ${n1(x)} ${n1(y)})">`);
    body.push('</g>');
  }

  /** Points turned round a centre, for anything that sits at an angle. */
  const turned = (points, deg, x, y) => {
    const [c, t] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
    return points.map(([px, py]) => [x + c * (px - x) - t * (py - y), y + t * (px - x) + c * (py - y)]);
  };

  return {
    ink, shade, navy: NAVY,
    field, speckle, poly, disc, lump, gem, line, ring, star, ticks, rivets, gear, crate, turned,
    svg: () => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${POSTER_PX} ${POSTER_PX}" width="${POSTER_PX}" height="${POSTER_PX}">`
      + `<defs>${defs.join('')}</defs><rect width="${POSTER_PX}" height="${POSTER_PX}" fill="${ink}"/>${body.join('')}</svg>`,
  };
}

// ---------------------------------------------------------------------------------------------
// The subjects: what each pressed card shows. One thing, big, that needs no name under it.

export const SUBJECTS = Object.freeze({
  // Turncoat. The pilot's striped hawser cinches a fighter across its wings.
  // Its muzzle flash points back up the formation at its two wingmen.
  evolution_turncoat: (s) => {
    s.field('nw');
    s.speckle({ clear: [212, 265, 180] });
    const black = { fill: s.navy };
    for (const [x, y, r] of [[357, 62, 0.85], [395, 193, 0.82]]) {
      const at = p => p.map(([a, b]) => [x + a * r, y + b * r]);
      s.poly(at([[-42, 44], [-36, -24], [-24, -31], [-17, -16], [15, -48], [25, -31], [59, -31], [54, -19], [15, 14], [-5, 10]]), black);
      s.line(at([[-28, 23], [8, -22]]), 8 * r, { outline: 0 });
      s.line(at([[4, -40], [29, -71]]), 5 * r, { outline: 0 });
    }
    // Work in ship coordinates, nose up, then roll the entire silhouette.
    const hull = p => s.turned(p, 32, 0, 0).map(([x, y]) => [201 + x, 294 + y]);
    const plate = (p, style) => s.poly(hull(p), style);
    const stripe = (p, width, colour = s.navy) => s.line(hull(p), width, { outline: 0, colour });
    const loop = Array.from({ length: 33 }, (_, i) => {
      const a = i * Math.PI / 16;
      return [151 * Math.cos(a), 34 + 25 * Math.sin(a) - 12 * Math.cos(a)];
    });
    s.line(hull(loop), 12, { outline: 7 });
    for (const sign of [-1, 1]) {
      const side = p => p.map(([x, y]) => [sign * x, y]);
      plate(side([[14, -69], [83, -18], [88, -29], [103, -28], [111, 6], [130, 13], [143, 79], [70, 54], [56, 86], [8, 59]]));
      plate(side([[40, -20], [121, 45], [44, 26]]), black);
      plate(side([[30, -7], [46, -27], [69, -9], [77, 92], [29, 85]]), { width: 7 });
      stripe(side([[41, 1], [44, 24]]), 8);
      stripe(side([[77, -7], [118, 24]]), 5);
      stripe(side([[54, -9], [57, 18]]), 5);
      stripe(side([[45, 77], [65, 78]]), 7);
      plate(side([[43, 96], [68, 98], [63, 194]]), { width: 0, under: false, far: 0 });
    }
    plate([[0, -130], [24, -66], [35, 44], [20, 79], [-22, 79], [-38, 37], [-27, -48]]);
    plate([[0, -70], [18, -29], [13, -4], [-13, -4], [-19, -23]], black);
    stripe([[-9, -26], [-3, -43]], 5, s.ink);
    stripe([[-14, -43], [-7, -82]], 4);
    stripe([[6, -74], [14, -47]], 5);
    s.rivets(hull([[-18, 11], [16, 11], [-13, 62], [9, 62]]), 5);
    s.line(hull([[-58, 290], [0, 58], ...loop.slice(8, 17)]), 14, { outline: 7, bridges: [0.38, 0.45, 0.52] });
    s.line(hull(loop.slice(0, 10)), 14, { outline: 7, bridges: [0.22, 0.41, 0.6] });
    s.disc(...hull([[0, 58]])[0], 18, { width: 8, fill: s.ink });
    s.line([[301, 130], [318, 102]], 8, { outline: 4, under: false });
    s.line([[321, 170], [350, 173]], 7, { outline: 4, under: false });
    s.star(264, 166, 63, { tips: 9, inner: 0.34, turn: -0.8, uneven: 0.21, colour: s.navy });
    s.star(264, 166, 45, { tips: 9, inner: 0.3, turn: -0.8, uneven: 0.21 });
    s.ticks(264, 166, { from: -2.93, to: -1.8, count: 4, r0: 59, r1: 81, width: 5 });
  },
  rigger_lasso: (s) => {
    s.field('ne');
    s.speckle();
    // A steel hawser cutting a loop around the wrecking ball. A second pass
    // over the bottom of the ball makes the line cross in front.
    const loop = Array.from({ length: 33 }, (_, i) => {
      const a = 1.2 + i * Math.PI / 16;
      return [238 + 181 * Math.cos(a) + 64 * Math.sin(a), 231 - 129 * Math.sin(a)];
    });
    s.line([[503, 48], ...loop], 13, { outline: 8, bridges: [0.17, 0.21, 0.35, 0.39, 0.73] });
    s.line([[314, 100], [255, 193]], 21, { bridges: [0.34, 0.7] });
    s.disc(240, 185, 33);
    s.gear(224, 253, 114, { teeth: 10, depth: 0.17 });
    s.disc(224, 253, 76, { fill: s.navy });
    s.line([[183, 245], [190, 224]], 15, { outline: 0 });
    s.line([[240, 224], [246, 201]], 15, { outline: 0 });
    s.line([[188, 280], [212, 288], [242, 281], [263, 260], [270, 243]], 14, { outline: 0 });
    s.line(loop.slice(14, 24), 13, { outline: 8, bridges: [0.5, 0.67] });
    s.poly([[303, 97], [324, 137], [368, 117], [345, 79]]);
    s.line([[352, 88], [487, 33]], 13, { outline: 8 });
    s.star(113, 170, 47, { tips: 4, inner: 0.19 });
    s.ticks(218, 236, { from: 2.55, to: 3.05, count: 4, r0: 177, r1: 199 });
  },
  rigger_magnet_load: (s) => {
    s.field('ne');
    s.speckle();
    // A lump low and left: three hull plates over a dark core. Broken Wasps come down a curve
    // from the upper right, nose to the lump, ticks behind each. Nothing pulls them.
    s.disc(200, 302, 78, { fill: s.navy });
    s.poly([[135, 335], [162, 248], [232, 232], [268, 288], [252, 362], [178, 378]]);
    s.poly([[172, 242], [252, 268], [258, 345], [196, 368], [155, 312]]);
    s.poly([[148, 298], [216, 280], [244, 332], [192, 372], [152, 348]]);
    s.rivets([[182, 282], [224, 322], [172, 338]], 7);
    const wasp = (x, y, size) => {
      const at = p => s.turned(p.map(([a, b]) => [a * size / 2, b * size / 2]), -45, 0, 0).map(([a, b]) => [x + a, y + b]);
      s.poly(at([[-1, 0], [-0.15, -0.8], [0.5, -0.35], [0.95, -0.05], [0.55, 0.3], [0.2, 0.5], [-0.05, 0.15]]));
      s.ticks(x + size * 0.55, y - size * 0.55, { from: -1.1, to: -0.45, count: 2, r0: size * 0.25, r1: size * 0.55, width: 6 });
    };
    wasp(336, 136, 32);
    wasp(308, 180, 48);
    wasp(275, 225, 66);
  },
  conjurer_pin_rank: (s) => {
    s.field('sw');
    s.speckle();
    // A rivet driven through a target. Three forks leave its point.
    s.disc(202, 302, 94, { fill: s.navy });
    s.ring(202, 302, 75, 11);
    s.ring(202, 302, 45, 19, s.ink);
    for (const fork of [
      [[193, 295], [98, 239], [127, 233], [71, 168]],
      [[208, 305], [322, 269], [308, 298], [401, 251]],
      [[207, 313], [263, 369], [269, 341], [332, 411]],
    ]) {
      s.line(fork, 11, { outline: 6 });
      s.star(...fork[3], 38, { tips: 6, inner: 0.28, turn: 0.16 });
    }
    s.star(202, 302, 67, { tips: 9, inner: 0.29, uneven: 0.5 });
    s.poly([[189, 315], [235, 159], [306, 196]]);
    s.poly([[210, 102], [247, 69], [365, 126], [357, 178], [312, 216], [199, 160]]);
    s.line([[212, 104], [323, 159], [354, 133]], 11, { colour: s.navy });
    s.line([[323, 160], [312, 207]], 10, { colour: s.navy });
    s.rivets([[232, 141], [287, 168]], 9);
    s.ticks(262, 168, { from: -2.88, to: -2.11, count: 4, r0: 93, r1: 138 });
  },
  conjurer_bomb_rank: (s) => {
    s.field('nw');
    s.speckle();
    s.star(241, 259, 232, { tips: 14, inner: 0.52, uneven: 0.36, turn: 0.09, colour: s.navy });
    s.star(241, 259, 194, { tips: 14, inner: 0.42, uneven: 0.36, turn: 0.09, colour: s.ink });
    for (const [x, y, r] of [[115, 161, 38], [366, 321, 40], [222, 267, 101]]) {
      const at = (a, b) => [x + a * r, y + b * r];
      s.line([at(0.37, -1), at(0.44, -1.35), at(0.95, -1.4), at(1.09, -1.77)], r * 0.12, { outline: 6 });
      s.poly([at(-0.13, -0.88), at(0.03, -1.28), at(0.71, -1.02), at(0.56, -0.62)], { width: 7 });
      s.disc(x, y, r, { width: 8 });
      s.disc(x, y, r * 0.75, { fill: s.navy });
      s.line([at(-0.35, -0.19), at(0.24, 0.36)], r * 0.18, { outline: 0 });
      s.line([at(-0.29, 0.35), at(0.27, -0.27)], r * 0.18, { outline: 0 });
      s.star(...at(1.09, -1.77), r * 0.66, { tips: 8, inner: 0.4, uneven: 0.28, colour: s.navy });
      s.star(...at(1.09, -1.77), r * 0.46, { tips: 8, inner: 0.38, uneven: 0.28 });
    }
  },
  // The hold points at the money: a crate with its tag on, a sign's arrow out of it, and a stack of coins where it points.
  trader_best_buyer: (s) => {
    s.field('ne');
    s.speckle({ clear: [250, 250, 205] });
    s.star(336, 168, 96, { tips: 7, inner: 0.5, colour: s.navy, turn: 0.3, uneven: 0.3 });
    s.crate(146, 336, 150, { angle: -6 });
    const tag = s.turned([[0, 0], [38, -22], [78, 0], [78, 78], [0, 78]], 18, 0, 0).map(([x, y]) => [x + 226, y + 344]);
    s.line([[206, 392], [tag[0][0] + 17, tag[0][1] + 19]], 5, { colour: s.navy, outline: 0 });
    s.poly(tag);
    s.disc(tag[0][0] + 17, tag[0][1] + 19, 7, { fill: s.navy, under: false, far: 0 });
    s.line([[208, 282], [266, 224]], 60, { bridges: [0.5] });
    s.poly([[322, 280], [338, 152], [206, 170]]);
    s.ticks(336, 168, { from: -2.9, to: -0.3, count: 5, r0: 70, r1: 104, width: 9 });
    for (const [drop, r] of [[46, 45], [23, 46], [0, 47]]) s.disc(336, 168 + drop, r);
    s.ring(336, 168, 32, 9, s.navy);
    s.star(336, 168, 18, { tips: 4, inner: 0.4, colour: s.navy });
  },
  // A beam that keeps the good bits: the cut ore rides it, and the slag drops off on the way.
  prospector_steady_beam: (s) => {
    s.field('nw');
    s.speckle({ clear: [250, 280, 205] });
    const a = [108, 376];
    const b = [404, 176];
    s.ticks(b[0], b[1], { from: -1.39, to: 0.21, count: 7, r0: 82, r1: 126, width: 9 });
    for (const [x, y, r] of [[258, 398, 27], [330, 350, 22], [392, 316, 17]]) {
      s.line([[x + 4, y - 56], [x, y - r - 14]], 8, { colour: s.navy, outline: 0 });
      s.lump(x, y, r, { sides: 6, spread: 0.3, fill: s.navy });
    }
    // The beam widens as it goes. Its underside is printed in the ink, as any lit shape's is.
    s.poly([[-13, 383], [56, 486], [133, 434], [63, 331]], { fill: s.navy });
    s.poly([[123, 398], [447, 239], [361, 113], [93, 355]]);
    s.poly([a, b, [447, 239], [123, 398]], { fill: s.ink, width: 0, under: false, far: 0 });
    s.disc(98, 383, 58, { fill: s.navy });
    s.ring(98, 383, 37, 11);
    s.rivets([[26, 402], [74, 470], [118, 424]], 7);
    for (const [at, r, turn] of [[0.3, 27, 0.2], [0.48, 31, -0.3], [0.66, 36, 0.25], [0.86, 42, -0.15]]) {
      s.gem(a[0] + (b[0] - a[0]) * at, a[1] + (b[1] - a[1]) * at, r, { turn });
    }
  },
  // Built flush: the machine's tongue sits in the rock's notch, and the ore shows at the joint.
  builder_tight_seams: (s) => {
    s.field('ne');
    s.speckle({ clear: [258, 260, 215] });
    s.poly([
      [244, 92], [344, 86], [412, 120], [452, 188], [436, 266], [456, 334], [404, 404], [318, 430], [244, 410],
      [244, 318], [330, 342], [330, 178], [244, 202],
    ], { fill: s.navy, rough: 3 });
    for (const crack of [[[354, 118], [382, 160], [370, 200]], [[338, 404], [374, 368], [412, 358]], [[422, 236], [402, 204], [408, 172]]]) {
      s.line(crack, 6, { colour: s.shade, outline: 0 });
    }
    // The plate and its tongue in one piece. Its far side is shaded by hand: the press's own shading
    // would take the tongue too, and the tongue must stay lit inside the rock.
    s.poly([[68, 112], [244, 112], [244, 210], [324, 186], [324, 336], [244, 312], [244, 410], [68, 410]], { far: 0 });
    s.poly([[140, 410], [244, 312], [244, 410]], { fill: s.ink, width: 0, under: false, far: 0 });
    s.poly([[244, 263], [324, 263], [324, 336], [244, 312]], { fill: s.ink, width: 0, under: false, far: 0 });
    s.rivets([[90, 134], [90, 388], [220, 134], [220, 388]]);
    s.gear(150, 232, 58, { fill: s.ink });
    s.disc(150, 232, 17, { fill: s.navy, under: false, far: 0 });
    s.gear(214, 322, 30, { fill: s.ink, teeth: 8 });
    s.disc(214, 322, 11, { fill: s.navy, under: false, far: 0 });
    s.line([[244, 104], [238, 150], [248, 194]], 9, { outline: 0 });
    s.line([[244, 322], [238, 362], [246, 402]], 9, { outline: 0 });
    s.gem(244, 150, 19, { turn: 0.2 });
    s.gem(243, 364, 18, { turn: -0.2 });
    s.star(290, 262, 56, { fill: s.ink });
  },
});

const pressed = new Map();

/** A pressed card's sheet as the press prints it: the same bytes for the same id, every time. Null if the press has no such card. */
export function pilotCardPressSvg(id) {
  const subject = SUBJECTS[id];
  if (!subject) return null;
  const s = sheet(pilotCardInk({ id }), seedOf(id));
  subject(s);
  return s.svg();
}

/** A pressed poster as the page hangs it: an SVG data URL, printed once and then kept. Null if the press has no such card. */
export function pilotCardPressUrl(id) {
  let url = pressed.get(id);
  if (!url) {
    const svg = pilotCardPressSvg(id);
    if (!svg) return null;
    url = `data:image/svg+xml,${encodeURIComponent(svg)}`;
    pressed.set(id, url);
  }
  return url;
}

/**
 * The print a card face hangs, by name. A painted sheet wins when a card has one: a card is printed
 * on one press only (the test), so painting a pressed card means deleting its subject. A card with
 * neither takes a same-named twin's, and then its branch's.
 */
export function pilotCardPosterId(face) {
  if (!face) return null;
  if (PRINTS.has(face.id) || SUBJECTS[face.id]) return face.id;
  return SAME_PRINT[face.id] || BRANCH_PRINT[face.branches?.[0]?.id] || null;
}

/** Where the page loads a card's print from: a painted sheet's file, else the press's URL. Null when the card has none. */
export function pilotCardPosterUrl(face) {
  const id = pilotCardPosterId(face);
  if (!id) return null;
  if (PRINTS.has(id)) return runtimeAssetUrl(`${ROOT}${id}.webp`, import.meta.url);
  return pilotCardPressUrl(id) || runtimeAssetUrl(`${ROOT}${id}.webp`, import.meta.url);
}

export function pilotCardInk(face) {
  const id = pilotCardPosterId(face);
  return id && (INK[id] || INK[id.split('_')[0]]) || null;
}
