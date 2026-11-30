// A fitting with no drawing of its own wears its FAMILY's mark: one figure per kind of equipment, cut on
// the instrument hand's 24 grid (insignia.js) beside the authored arsenal marks it sits with.
//
// A family mark is the resting light: drawn open, in the hand's hairline weight and nothing else -- no
// structure stroke, no solid -- so beside an authored mark (a structure outline with solid pointers) it
// reads as "a kind of equipment", never as this item's own face. It was dashed instead, on a 128-unit
// frame: no dash was both a dash and legible at the 24-34 px of a fitting row (fine, dotted noise; coarse,
// a mosaic at 96), and the figures were boxes within boxes at six optical sizes. Now every figure fills
// about the same 9.5-10 units of the frame with three to six strokes.
// These are SVG source data, not an icon font. No fetch or render loop.
import { arsenalGlyph, arsenalIcon } from './arsenalGlyphs.js';
import { insignia, LINE } from './insignia.js';

/** The frame a family mark is drawn on: the hand's 24-unit grid, its centre at 12,12. */
export const EQUIPMENT_FRAME = 24;
/** The one weight a family mark is cut in. */
export const EQUIPMENT_LINE = LINE.hairline;

// Weights only choose a stroke while it is drawn; cut() then sets every stroke of a family mark to the hairline.
const { form: F, hairline: H } = LINE;

const DRAW = {
  // cannon: a barrel in profile, breech to muzzle, its mouth flared
  cannon: (p) => {
    p.line([[3.6, 6.6], [8.2, 6.6], [8.2, 17.4], [3.6, 17.4]], F, true);
    p.stroke('M8.2 9H16.2 M8.2 15H16.2', F);
    p.stroke('M16.2 9L20.4 6.2 M16.2 15L20.4 17.8', F);
    p.stroke('M9.6 12H21.6', H);
  },
  // rail: two rails and the slug between them
  rail: (p) => {
    p.stroke('M8.4 3V21 M15.6 3V21', F);
    p.leaf(0, -4.8, 5.4, 1.9, { solid: false, weight: F });
    p.stroke('M8.4 5.2H15.6 M8.4 18.8H15.6', H);
  },
  // laser: an aperture fed from behind, one ray out to its burst
  laser: (p) => {
    p.hollow(7.4, 12, 2.7, F);
    p.stroke('M10.1 12H20.4', F);
    p.stroke('M2.6 6.4L5.6 10.2 M2.6 17.6L5.6 13.8', H);
    p.stroke('M20.4 12H22.6 M19.4 10.2L21 8.6 M19.4 13.8L21 15.4', H);
  },
  // beam: a lens and the light it brings to one point
  beam: (p) => {
    p.disc(7.2, 12, 1.7, 7.4, 0, F);
    p.stroke('M2.6 7.2L20.6 12 M2.6 12H20.6 M2.6 16.8L20.6 12', F);
    p.hollow(20.6, 12, 1.2, H);
  },
  // arc: a bolt bridging two electrodes
  arc: (p) => {
    p.stroke('M7.4 3.4H16.6 M7.4 20.6H16.6', F);
    p.stroke('M14.6 3.4L9.2 12.2H14.6L9.2 20.6', F);
  },
  // missile: a rocket, its fins and a tail of fire
  missile: (p) => {
    p.line([[12, 2.6], [14.6, 8.4], [14.6, 17.4], [9.4, 17.4], [9.4, 8.4]], F, true);
    p.stroke('M9.4 12.6L5.6 18.4H9.4 M14.6 12.6L18.4 18.4H14.6', H);
    p.stroke('M12 18.4V21.6 M9.9 18.4V20.2 M14.1 18.4V20.2', H);
  },
  // mine: a case ring with eight horns
  mine: (p) => {
    p.ring(5.2, F);
    p.rays(8, 5.2, 10, { weight: F });
    p.ring(1.7, H);
  },
  // tether: a line down to a hook
  tether: (p) => {
    p.stroke('M9.2 3H14.8', F);
    p.stroke('M12 3V14.8A3.6 3.6 0 0 1 4.8 14.8V12', F);
    p.stroke('M4.8 12L7 13.9', H);
  },
  // web: spokes and the threads strung between them
  web: (p) => {
    p.rays(8, 0, 10, { weight: H });
    p.ngon(4.9, 8, { weight: F });
    p.ngon(8.5, 8, { weight: F });
  },
  // gravity: a well, the spiral anything falls round
  gravity: (p) => {
    p.spiral(9.8, 1.5, F, { rot: 200 });
    p.ring(1.4, F);
  },
  // repulsor: a body with its field thrown out both ways
  repulsor: (p) => {
    p.ngon(3.1, 6, { rot: 30, weight: F });
    p.stroke(p.arcD(6.4, 128, 232) + p.arcD(6.4, -52, 52), H);
    p.stroke(p.arcD(9.2, 136, 224) + p.arcD(9.2, -44, 44), F);
  },
  // ricochet: a wall, and the shot that leaves it the way a shot must
  ricochet: (p) => {
    p.stroke('M6.6 6.6L17.4 17.4 M5 8.2L15.8 19', F);
    p.stroke('M2.8 17.6L12 12L17.6 2.8', F);
    p.hollow(12, 12, 1.4, H);
  },
  // shield: a heater shield and its chief
  shield: (p) => {
    p.line([[12, 2.8], [20, 5.8], [20, 11.6], [12, 21.2], [4, 11.6], [4, 5.8]], F, true);
    p.stroke('M4 9.4H20', H);
  },
  // armor: a plate and the boss set in it
  armor: (p) => {
    p.ngon(9.8, 6, { weight: F });
    p.ngon(4.9, 6, { rot: 30, weight: H });
  },
  // engine: a bell and the fire that leaves it
  engine: (p) => {
    p.line([[6.8, 3.4], [17.2, 3.4], [15, 11.6], [9, 11.6]], F, true);
    p.stroke('M7.4 14.6L12 18.4L16.6 14.6 M9.2 19L12 21.8L14.8 19', H);
  },
  // reactor: a core and the orbit something rides round it (the bead sits on the orbit's near end)
  reactor: (p) => {
    const tilt = 30 * Math.PI / 180;
    p.ring(2.8, F);
    p.disc(12, 12, 9.8, 3.7, 30, H);
    p.hollow(12 + 9.8 * Math.cos(tilt), 12 + 9.8 * Math.sin(tilt), 1.25, H);
  },
  // cooler: a radiator's fins
  cooler: (p) => {
    p.stroke('M3.4 6.4H20.6 M3.4 17.6H20.6', F);
    p.stroke('M6.4 6.4V17.6 M9.6 6.4V17.6 M12.8 6.4V17.6 M16 6.4V17.6 M19.2 6.4V17.6', H);
  },
  // repair: a spanner, open jaw and closed
  repair: (p) => {
    p.stroke(p.arcD(3.3, 112, 338, [15.6, 8.4]), F);
    p.stroke('M13.3 10.7L7 17', F);
    p.hollow(5.7, 18.3, 1.8, F);
  },
  // ammo: three rounds standing on a base
  ammo: (p) => {
    for (const x of [6.4, 12, 17.6]) p.at_(x, 14.6, (round) => round.leaf(0, -5.6, 8.4, 1.8, { solid: false, weight: F, waist: -3.2 }));
    p.stroke('M3.4 21.2H20.6', F);
  },
  // drone: four rotors round a body
  drone: (p) => {
    p.case(2.3, 0.7, H);
    p.stroke('M10.4 10.4L7.3 7.3 M13.6 10.4L16.7 7.3 M10.4 13.6L7.3 16.7 M13.6 13.6L16.7 16.7', H);
    for (const [x, y] of [[5.6, 5.6], [18.4, 5.6], [5.6, 18.4], [18.4, 18.4]]) p.hollow(x, y, 2.5, F);
  },
  // cargo: a crate in the round
  cargo: (p) => {
    p.line([[3.4, 7], [12, 3.2], [20.6, 7], [20.6, 17], [12, 20.8], [3.4, 17]], F, true);
    p.stroke('M3.4 7L12 10.8L20.6 7 M12 10.8V20.8', H);
  },
  // mining: a pick
  mining: (p) => {
    p.stroke(p.arcD(8.6, 97, 173, [3.4, 3.4]), F);
    p.stroke('M9.4 9.4L20.6 20.6', F);
  },
  // sensor: a dish and what it hears
  sensor: (p) => {
    p.stroke(p.arcD(8.5, 200, 250, [13.5, 13.5]), F);
    p.stroke('M7.5 19.5L14.5 11.6', F);
    p.hollow(14.5, 11.6, 1.3, H);
    p.stroke(p.arcD(3.3, 250, 340, [14.5, 11.6]), H);
    p.stroke(p.arcD(5.4, 250, 340, [14.5, 11.6]), H);
  },
  // hull: a ship's plan
  hull: (p) => {
    p.line([[12, 2.6], [15.4, 9.6], [19.6, 19.6], [12, 16.6], [4.4, 19.6], [8.6, 9.6]], F, true);
    p.stroke('M12 6.4V15', H);
  },
  // module: a chip in its socket
  module: (p) => {
    p.line([[6.6, 6.6], [17.4, 6.6], [17.4, 17.4], [6.6, 17.4]], F, true);
    p.line([[10, 10], [14, 10], [14, 14], [10, 14]], H, true);
    p.stroke('M9 6.6V3.6 M12 6.6V3.6 M15 6.6V3.6 M9 17.4V20.4 M12 17.4V20.4 M15 17.4V20.4', H);
  },
  // swarm: a wedge of chevrons
  swarm: (p) => {
    for (const [x, y] of [[12, 6.4], [7, 11.6], [17, 11.6], [3.8, 17.4], [20.2, 17.4]]) p.stroke(p.path([[x - 2.3, y + 2.4], [x, y - 1.1], [x + 2.3, y + 2.4]]), F);
  },
  // gauntlet: the glove
  gauntlet: (p) => {
    p.line([[6.2, 20.6], [6.2, 11], [9.2, 6.8], [14.8, 6.8], [17.8, 11], [17.8, 20.6]], F, true);
    p.stroke('M6.2 14.2L3.2 12.6L5.4 9.8', H);
    p.stroke('M9.2 6.8V10.4 M12 6.8V10.4 M14.8 6.8V10.4', H);
    p.stroke('M6.2 17.6H17.8', H);
  },
  // block: four blocks
  block: (p) => {
    for (const [x, y] of [[6.6, 6.6], [17.4, 6.6], [6.6, 17.4], [17.4, 17.4]]) p.at_(x, y, (block) => block.case(3.7, 1, F));
  },
};

/** A figure cut once: every stroke of a family mark is the hairline, whatever weight drew it. */
const cut = (draw) => {
  const pen = insignia(12, 12);
  draw(pen);
  return Object.freeze(pen.parts.map((part) => Object.freeze(part['stroke-width'] ? { ...part, 'stroke-width': EQUIPMENT_LINE } : part)));
};
export const EQUIPMENT_GLYPHS = Object.freeze(Object.fromEntries(Object.entries(DRAW).map(([kind, draw]) => [kind, cut(draw)])));

/** A semantic family, resolved from the actual catalog identity, never a display-text hash. */
export function equipmentKind(spec = {}) {
  if (typeof spec === 'string') spec = { defId: spec };
  const id = String(spec.defId || spec.id || '').toLowerCase();
  if (spec.kind === 'hull' || /^ship_|^hull:/.test(id)) return 'hull';
  if (spec.ruleset === 'swarm') return 'swarm';
  if (spec.ruleset === 'scored' || spec.ruleset === 'boss_circuit') return 'gauntlet';
  if (spec.ruleset === 'block') return 'block';
  for (const [pattern, kind] of [
    [/repair|weld|patch|medic/, 'repair'], [/ammo|charge|supply|ordnance/, 'ammo'],
    [/cool|thermal|radiator/, 'cooler'], [/engine|thruster|afterburn|drive|rcs/, 'engine'],
    [/sensor|radar|scanner|target|ecm|chaff|decoy/, 'sensor'],
    [/snarl|web|filament/, 'web'], [/tether|massline|whip|harpoon|grapple/, 'tether'],
    [/ricochet|bank_shot|bank_stream|carom/, 'ricochet'], [/rail|spinal/, 'rail'],
    [/repuls|concussion|momentum|shove/, 'repulsor'], [/gravity|singularity|well|sink/, 'gravity'],
    [/missile|rocket|torpedo/, 'missile'], [/mine|trap/, 'mine'], [/arc|ion|lightning|tesla/, 'arc'],
    [/beam|lance/, 'beam'], [/laser|pulse|plasma/, 'laser'], [/cannon|flak|gatling|slug|scatter/, 'cannon'],
    [/shield|screen|aegis/, 'shield'], [/armor|hullplate|bulkhead/, 'armor'],
    [/engine|thruster|afterburn|booster|drive/, 'engine'], [/reactor|capacitor|energy/, 'reactor'],
    [/cool|thermal|heat|radiator/, 'cooler'], [/drone|wingman|sentry/, 'drone'],
    [/cargo|hold|bay/, 'cargo'], [/mining|drill|extract|prospect/, 'mining'],
    [/sensor|radar|scanner|target|ecm|chaff|decoy/, 'sensor'],
  ]) if (pattern.test(id)) return kind;
  if (id === 'weapon') return 'cannon';
  if (id === 'engine') return 'engine';
  return ({ Weapons: 'cannon', Defense: 'shield', Motion: 'engine', Bay: 'cargo',
    Prospecting: 'mining', Hulls: 'hull', Service: 'repair' })[spec.category]
    || ({ shield: 'shield', engine: 'engine', thruster: 'engine', cargo: 'cargo', mining: 'mining', weapon: 'cannon' })[spec.slotType]
    || 'module';
}

/**
 * Where this item's mark comes from: `authored` (a drawing for exactly this id) or `family` (the
 * generic mark for its kind of equipment). A family mark is a fallback, never an identity.
 */
export function equipmentGlyphSource(spec = {}) {
  return arsenalGlyph(spec) ? 'authored' : 'family';
}

/** Decorative by design: the surrounding control always supplies the item name and fit. */
export function equipmentSvg(spec = {}, doc = globalThis.document) {
  if (!doc || typeof doc.createElementNS !== 'function') return null;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = doc.createElementNS(ns, 'svg');
  const kind = equipmentKind(spec);
  const exact = arsenalGlyph(spec);
  for (const [key, value] of Object.entries({ viewBox: '0 0 24 24', class: 'orr-equipment-glyph',
    fill: 'none', stroke: 'currentColor', 'stroke-width': exact ? '1.25' : String(EQUIPMENT_LINE), 'stroke-linejoin': exact ? 'round' : 'miter',
    'stroke-linecap': exact ? 'round' : 'butt', 'aria-hidden': 'true', focusable: 'false', 'data-glyph': kind,
    'data-glyph-source': exact ? 'authored' : 'family' })) svg.setAttribute(key, value);
  if (exact) svg.setAttribute('data-arsenal', typeof spec === 'string' ? spec : spec.defId || spec.id);
  for (const { tag, ...attrs } of exact || EQUIPMENT_GLYPHS[kind]) {
    const node = doc.createElementNS(ns, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    svg.appendChild(node);
  }
  return svg;
}

/**
 * The same fallback as a markup string, for the screens that build HTML (the shipworks rows): the item's
 * own authored mark when there is one, otherwise its FAMILY's mark -- open, in the hairline, class `is-family`,
 * `data-glyph-source="family"` -- so a row with no authored drawing still has a mark, and never one that
 * passes for an authored identity.
 */
export function equipmentIcon(spec = {}, size = 24) {
  const own = arsenalIcon(typeof spec === 'string' ? spec : spec.defId || spec.id, size);
  if (own) return own;
  const kind = equipmentKind(spec);
  const paths = EQUIPMENT_GLYPHS[kind] || EQUIPMENT_GLYPHS.module;
  const dimension = Number.isFinite(Number(size)) ? Math.max(8, Math.min(128, Number(size))) : 24;
  const body = paths.map(({ tag, ...attrs }) => `<${tag} ${Object.entries(attrs).map(([k, v]) => `${k}="${v}"`).join(' ')}/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" class="dp-icon arsenal-icon is-family" viewBox="0 0 ${EQUIPMENT_FRAME} ${EQUIPMENT_FRAME}" width="${dimension}" height="${dimension}" fill="none" stroke="currentColor" stroke-width="${EQUIPMENT_LINE}" stroke-linecap="butt" stroke-linejoin="miter" aria-hidden="true" focusable="false" data-glyph-source="family" data-glyph="${kind}">${body}</svg>`;
}
