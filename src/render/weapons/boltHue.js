// ONE bolt-hue rule for every projectile presenter, on two axes the player reads at a glance:
// who is shooting (warm = hostile teams 1 Vael, 3 bounty hunters; cool = player, allies (2) and
// neutral/no team) and which weapon family is firing (pulse / heavy / beam). Shape and trail
// stay per weapon; the pulse row is exactly the base faction hue, and heavy/beam shift within
// their warm/cool half so a hostile pulse, heavy and beam stay tellable apart by colour alone
// without ever reading as friendly fire (or vice versa).
export const BOLT_HUE_COOL = Object.freeze({ family: 'cool', core: '#d8f4ff', sheath: '#3a9bff', tail: '#0a3a66' });
export const BOLT_HUE_WARM = Object.freeze({ family: 'warm', core: '#ffc08a', sheath: '#ff4a1e', tail: '#7a1c08' });
const HOSTILE_BOLT_TEAMS = Object.freeze([1, 3]);
export function boltHueFamily(team) { return HOSTILE_BOLT_TEAMS.includes(team) ? 'warm' : 'cool'; }
export function boltHueFor(team) { return boltHueFamily(team) === 'warm' ? BOLT_HUE_WARM : BOLT_HUE_COOL; }

// Weapon-family hues, keyed by the existing faction family. Heavy reads amber (warm) / violet
// (cool); beam reads rose (warm) / mint (cool) — every row keeps its half's dominance.
export const BOLT_HUE_HEAVY_WARM = Object.freeze({ family: 'heavy-warm', weaponFamily: 'heavy', factionFamily: 'warm', core: '#ffe9a8', sheath: '#ff9a1e', tail: '#7a3c08' });
export const BOLT_HUE_HEAVY_COOL = Object.freeze({ family: 'heavy-cool', weaponFamily: 'heavy', factionFamily: 'cool', core: '#e8deff', sheath: '#7a4dff', tail: '#2a1470' });
export const BOLT_HUE_BEAM_WARM = Object.freeze({ family: 'beam-warm', weaponFamily: 'beam', factionFamily: 'warm', core: '#ffc2d4', sheath: '#ff1e5e', tail: '#70082a' });
export const BOLT_HUE_BEAM_COOL = Object.freeze({ family: 'beam-cool', weaponFamily: 'beam', factionFamily: 'cool', core: '#d9fff1', sheath: '#12c99a', tail: '#064d3d' });

export const BOLT_WEAPON_HUES = Object.freeze({
  pulse: Object.freeze({ cool: BOLT_HUE_COOL, warm: BOLT_HUE_WARM }),
  heavy: Object.freeze({ cool: BOLT_HUE_HEAVY_COOL, warm: BOLT_HUE_HEAVY_WARM }),
  beam: Object.freeze({ cool: BOLT_HUE_BEAM_COOL, warm: BOLT_HUE_BEAM_WARM }),
});

// Variant-level heavy set: thermal plasma, siege lance, concussion slug and the motorised
// ordnance. The railgun deliberately carries no weapon hue family — its forged hero forms keep
// the exact base faction hue — and neither do the kinetic/provenance families.
const HEAVY_HUE_VARIANTS = Object.freeze(new Set([
  'saucer-bolt', 'thermal-bolt', 'siege-lance', 'concussion-slug', 'missile', 'torpedo',
]));

/**
 * Weapon hue family for a recipe-like `{variant, family, flight}` source, or a variant/family
 * string. Returns 'pulse' | 'heavy' | 'beam', or null when the source carries no hue family
 * data (the recipe fallback in `boltHueForWeapon` then applies).
 */
export function boltWeaponHueFamily(source) {
  const isText = typeof source === 'string';
  const variant = isText ? source : (source && source.variant);
  const family = isText ? source : (source && source.family);
  const mode = !isText && source && source.flight ? source.flight.mode : null;
  if (variant === 'continuous-beam' || variant === 'incinerator-beam' || family === 'beam' || mode === 'beam') return 'beam';
  if (HEAVY_HUE_VARIANTS.has(variant) || family === 'missile' || family === 'concussion') return 'heavy';
  if (variant === 'pulse-bolt' || variant === 'pulse' || family === 'pulse') return 'pulse';
  return null;
}

/**
 * Hue for a weapon family fired by `team`. A missing hue family falls back to the base faction
 * hue from `boltHueFor` — the warm row for hostile teams, never a friendly-looking tint.
 */
export function boltHueForWeapon(weaponFamily, team) {
  const row = BOLT_WEAPON_HUES[weaponFamily];
  return row ? row[boltHueFamily(team)] : boltHueFor(team);
}
