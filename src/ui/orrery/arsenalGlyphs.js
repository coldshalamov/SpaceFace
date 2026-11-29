// The arsenal's marks, and the rules for which item wears which.
//
// The drawings are arsenalMarks.js, cut in the instrument hand (insignia.js): generated from a
// centre so every ring is concentric, three line weights, and a solid tapered pointer wherever
// something points, moves or pierces. Each depicts the item's physical verb; size and unique
// variants keep their family's drawing and add a rank mark. Shared by outfit rows, Swarm's armory
// and the flight sockets. No fonts, filters or animation.
import { arsenalIdentity } from '../../data/arsenalIdentity.js';
import { MARK_KEYS, markParts } from './arsenalMarks.js';
import { LINE } from './insignia.js';

const { form: F } = LINE;
/** A stroke at the form weight: the rank marks a variant adds to its family's drawing. */
const P = (d) => ({ tag: 'path', d, 'stroke-width': F });
// Every mark is a getter: nothing is cut until something asks for it (arsenalMarks.js markParts).
const raw = {};
for (const key of MARK_KEYS) Object.defineProperty(raw, key, { enumerable: true, get: () => markParts(key) });
// Variants are readable family derivatives, never unrelated equipment or a text initial.
const variants = {
  'pulse-heavy': ['pulse', 'M3 3H8 M3 6H6'], 'pulse-mirror': ['pulse', 'M17 1.4 22.6 7'],
  'slug-heavy': ['slug', 'M3.4 7V17 M20.6 7V17'], 'slug-ironsong': ['slug', 'M15 3 19 5 23 3 M15 21 19 19 23 21'],
  'concussion-heavy': ['concussion', 'M3 5H10 M3 19H10'],
  'beam-veil': ['beam', 'M10 3 21 6 M10 21 21 18'], 'beam-heavy': ['beam', 'M2 5H8V19H2'],
  'beam-lighthouse': ['beam', 'M9 3 21 3 M9 21 21 21 M19 1V5 M19 19V23'],
  'missile-nest': ['missile', 'M4 7 6 3 8 7 M19 7 21 3 23 7'],
  'bumper-heavy': ['bumper', 'M2 19 4 22 M22 19 20 22'],
  'fire-lance-heavy': ['fire-lance', 'M8.4 7.6H15.6'],
  'grip-heavy': ['grip', 'M1 17 4 21 M23 17 20 21'],
};
for (const [id, [base, extra]] of Object.entries(variants)) {
  let parts = null;
  Object.defineProperty(raw, id, { enumerable: true, get: () => parts || (parts = [...markParts(base), P(extra)]) });
}

const equipment = {
  callin_smart_bomb: 'smart-bomb', callin_orbital_lance: 'orbital-lance',
  mod_mining_laser_s: 'mining', mod_mining_beam_m: 'mining', mod_mining_pulverizer_l: 'mining', mod_mining_industrial_l: 'mining',
  mod_repulsion_trap_s: 'trap', mod_tractor_beam_s: 'tractor', mod_tractor_beam_m: 'tractor', unique_tideline_tractor: 'tractor',
  mod_elastic_whip_m: 'whip', mod_snap_whip_s: 'whip', unique_broken_ring_whip: 'whip', mod_frame_coupler_m: 'coupler',
  mod_monofilament_sweep_m: 'filament', mod_serrated_sweep_s: 'filament', unique_no_cut_filament: 'filament', mod_transverse_snare_m: 'transverse',
  mod_twin_bridle_m: 'bridle', mod_line_head_multi_latch: 'bridle', unique_toll_saint_bridle: 'bridle', mod_mass_flail_rig_m: 'flail',
  mod_swing_drive_s: 'swing', mod_swing_drive_m: 'swing', mod_veil_step: 'blink',
  mod_cloak_mk1: 'cloak', mod_cloak_mk2: 'cloak', unique_quietcloak: 'cloak',
  mod_charge_rack: 'charge', mod_charge_vector_rack: 'vector-mine',
  mod_chaff_dispenser_m: 'chaff', unique_smokesong_chaff: 'chaff', mod_decoy_buoy_s: 'decoy',
  mod_ecm_jammer_l: 'jammer', mod_pds_servo_s: 'flak', mod_drone_bay_l: 'drone', mod_ram_plate: 'shunt',
  mod_afterburner_m: 'boost', mod_splitburner_m: 'boost', mod_loot_magnet_s: 'magnet', mod_deep_scoop_array_m: 'skim',
  mod_survey_suite: 'scan', unique_deepsurvey_suite: 'scan', mod_drill_amp: 'mining',
  mod_winch_hd: 'massline', mod_massline_spool_m: 'massline', mod_massline_spool_l: 'massline', mod_sanction_spool: 'massline',
  mod_twin_mount: 'split', mod_triad_mount: 'fan', mod_piercing_core: 'pierce', mod_forked_core: 'fork',
  mod_bank_shot: 'bank', mod_smart_bank: 'bank', mod_ion_payload: 'emp', mod_incendiary_payload: 'plasma',
  mod_gravity_tag: 'marker', mod_relay_arc: 'chain', mod_bank_relay: 'chain', mod_tether_capacitor: 'capacitor',
  mod_conductive_path: 'primer', mod_cryo_payload: 'cryo', mod_cryo_gyros: 'gyros', mod_herald_fan: 'fan', mod_storm_carom: 'chain',
};

export const ARSENAL_TOOL_IDS = Object.freeze(Object.keys(equipment));
export const ARSENAL_GLYPHS = Object.freeze(raw);
const equipmentTrim = Object.freeze({
  mod_mining_industrial_l: 'M2 3V9 M5 2V7 M8 2V5',
  mod_drill_amp: 'M2 2 6 6 M1 8 5 8',
  mod_smart_bank: 'M16 17H22V23 M19 20H22',
  mod_bank_relay: 'M3 3H8V8',
  mod_storm_carom: 'M6 2 3 6H7L4 10',
  mod_herald_fan: 'M2 15 6 19 M22 15 18 19',
  mod_sanction_spool: 'M2 2 6 4 10 2 M3 6H9',
  mod_deep_scoop_array_m: 'M2 2 5 2 M19 2H22',
});

// A module that MODIFIES a weapon's shots shares that weapon's family drawing; the small corner plus
// marks it as the upgrade and not the gun, so a payload and the weapon it names are never one symbol.
const MODIFIER_MARK = 'M21.4 2V6 M19.4 4H23.4';
const MODIFIER_IDS = new Set(['mod_bank_shot', 'mod_ion_payload', 'mod_incendiary_payload', 'mod_gravity_tag', 'mod_conductive_path']);

export function arsenalGlyph(id) {
  const key = typeof id === 'string' ? id : id?.defId || id?.id;
  const identity = arsenalIdentity(key);
  if (identity) return raw[identity.glyph] || null;
  const kind = equipment[key];
  if (!kind) return null;
  // Size and unique trim remain simple enough to read on a 24px socket.
  const trim = key.startsWith('unique_') ? 'M2 2 5 4 8 2 M16 22 19 20 22 22'
    : /_l$/.test(key) ? 'M2 2H8 M2 5H6 M16 22H22 M18 19H22'
      : /_m$|mk2$/.test(key) ? 'M2 2H7 M17 22H22' : '';
  const extra = equipmentTrim[key] || '';
  const modifier = MODIFIER_IDS.has(key) ? MODIFIER_MARK : '';
  return trim || extra || modifier ? [...raw[kind], P([trim, extra, modifier].filter(Boolean).join(' '))] : raw[kind];
}

/**
 * Where a mark comes from. `authored`: an authored drawing for this exact id (identity table or the
 * equipment map). `none`: nothing authored — a surface may fall back to a generic FAMILY mark
 * (equipmentGlyphs.js) but must say so, never present it as the item's own drawing.
 */
export function arsenalGlyphSource(id) {
  return arsenalGlyph(id) ? 'authored' : 'none';
}

/** The family a mark belongs to: tier/unique variants resolve to their base drawing's key. */
export function arsenalGlyphFamily(id) {
  const key = arsenalGlyphKey(id);
  return variants[key] ? variants[key][0] : key;
}

/** The authored glyph key an id resolves to ('' for none) — what a contract test pins. */
export function arsenalGlyphKey(id) {
  const key = typeof id === 'string' ? id : id?.defId || id?.id;
  const identity = arsenalIdentity(key);
  if (identity) return identity.glyph;
  return equipment[key] || '';
}

const escape = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

/**
 * A mark's inline SVG. Every part carries its own line weight (insignia.js LINE); the root's is the
 * form weight, the default. Square caps and mitred joins are the engraver's cut — a mark in this
 * hand ends where it says it does, and a pointer tapers to a true point.
 *
 * `flight` is the socket view: on the flight Cluster every catalogued bomb is the Bomb key's
 * payload, so it wears that key's fused charge (the blinking lamp the visor skin animates). The
 * drawing itself is the same one the armory shows — one verb, one mark.
 */
export function arsenalIcon(id, size = 24, label = '', flight = false) {
  const key = typeof id === 'string' ? id : id?.defId || id?.id;
  if (typeof key !== 'string') return '';
  // An unknown ID must remain unknown.
  const worn = flight && key.startsWith('bomb_') && arsenalIdentity(key)?.id === key ? 'power_charge' : key;
  const paths = arsenalGlyph(worn);
  if (!paths) return '';
  const dimension = Number.isFinite(Number(size)) ? Math.max(8, Math.min(128, Number(size))) : 24;
  return `<svg xmlns="http://www.w3.org/2000/svg" class="dp-icon arsenal-icon" viewBox="0 0 24 24" width="${dimension}" height="${dimension}" fill="none" stroke="currentColor" stroke-width="${F}" stroke-linecap="butt" stroke-linejoin="miter" ${label ? `role="img" aria-label="${escape(label)}"` : 'aria-hidden="true" focusable="false"'} data-arsenal="${escape(key)}">${paths.map(({ tag, ...attrs }) => `<${tag} ${Object.entries(attrs).map(([name, value]) => `${name}="${escape(value)}"`).join(' ')}/>`).join('')}</svg>`;
}
