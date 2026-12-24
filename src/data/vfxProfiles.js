// Canonical weapon & power identity table (FH1-WEAPON-IDENTITY / FB-071).
// ONE owner of what every weapon and power IS: delivery, picture ({ family, variant }),
// impact grammar, audio voice, icon id, gun-curve family, rock-kick metadata, and state beats.
// Render (src/render/vfxProfiles.js, src/render/weapons/recipes.js, src/render/vfx/kit/powerFx.js),
// audio (src/audio/audioSystem.js, src/audio/hitVoice.js), combat (src/combat/rockCueLine.js,
// src/data/gunFamilies.js), and UI icons (src/ui/icons/itemThumbnails.js) all read this table so
// eye, ear, icon, and rock cue never disagree.

import { WEAPONS } from './weapons.js';

// One-based projectile keys in combat draw packets. Keep this wire order stable.
export const WEAPON_DRAW_VARIANTS = Object.freeze([
  'pulse-bolt', 'thermal-bolt', 'autocannon', 'flak', 'railgun',
  'siege-lance', 'disruptor', 'concussion-slug', 'missile', 'torpedo',
  'continuous-beam', 'incinerator-beam', 'vector-mine', 'filament', 'field-ring',
  'filament-latch', 'well-collar', 'wedge', 'sticky-charge', 'primer-arc',
  'cooker-seam', 'driver-slug', 'ricochet-disc', 'return-glaive', 'singularity-mortar',
  'debris-orbit', 'flame-fan', 'bank-stream', 'tumbler-bolt',
  'saucer-ray', 'saucer-bolt',
]);
const weaponDrawKeys = new Map(WEAPON_DRAW_VARIANTS.map((variant, index) => [variant, index + 1]));

// Reserve a wire value outside the authored variants. A custom round with
// no usable family still draws its hot end, without pretending to be a shell.
export const PLAIN_BOLT_KEY = 255;

export function weaponDrawKey(id, data) {
  const variant = classifyWeaponFamily(id, data).variant;
  if (variant === 'autocannon' && id && !WEAPON_BY_ID.has(id)
    && !data?.damageType && !data?.dmgType) return PLAIN_BOLT_KEY;
  return weaponDrawKeys.get(variant) ?? PLAIN_BOLT_KEY;
}

export function isWeaponDrawKey(key) {
  return key === PLAIN_BOLT_KEY || (Number.isInteger(key) && key > 0 && key <= WEAPON_DRAW_VARIANTS.length);
}

export const FLIGHT_MODE = Object.freeze({
  ENERGY_CARD: 'energy-card', MESH: 'mesh', BEAM: 'beam', NONE: 'none',
});

// The worker decides whether to publish a hull. The same variant chooses its renderer.
export function weaponFlightMode(variant) {
  switch (variant) {
    case 'missile': case 'torpedo': return FLIGHT_MODE.MESH;
    case 'saucer-ray': case 'continuous-beam': case 'incinerator-beam': case 'cooker-seam': return FLIGHT_MODE.BEAM;
    case 'vector-mine': case 'well-collar': return FLIGHT_MODE.NONE;
    default: return FLIGHT_MODE.ENERGY_CARD;
  }
}

function usesEnergyCard(id, data) {
  return weaponFlightMode(classifyWeaponFamily(id, data).variant) === FLIGHT_MODE.ENERGY_CARD;
}

const projectileMeshSkipVerdicts = new WeakMap();

export function projectileSkipsVisualFactoryMesh(entityOrWeaponId, weaponData = null) {
  if (entityOrWeaponId && typeof entityOrWeaponId === 'object') {
    if (entityOrWeaponId.type && entityOrWeaponId.type !== 'projectile') return false;
    const data = entityOrWeaponId.data || weaponData || null;
    // The verdict is spawn-static: key the memo on the mutable-scope record so a
    // repointed data recomputes while per-feed calls on the same body reuse it.
    const key = data || entityOrWeaponId;
    if (key && typeof key === 'object') {
      const hit = projectileMeshSkipVerdicts.get(key);
      if (hit !== undefined) return hit;
      const verdict = usesEnergyCard(data?.weaponId, data);
      projectileMeshSkipVerdicts.set(key, verdict);
      return verdict;
    }
    return usesEnergyCard(data?.weaponId, data);
  }
  return usesEnergyCard(entityOrWeaponId, weaponData);
}

// ── Effect recipes ─────────────────────────────────────────────────────────────────────────────
// What an effect IS physically, for weapons and powers alike. A recipe is compiled once, here, from
// its family defaults, any secondary layers, then its own values. The result is frozen plain data:
// presenters look it up and draw it. Numbers carry their unit in the name (S seconds, WU world
// units, WUS world units per second, HP damage points, Rad radians).
//
//   family      primary physical family, one key of EFFECT_FAMILIES
//   layers      ordered secondary families; each fills only what the families before it left unset
//   verb        what it does to the receiver
//   variant     the picture it belongs to (a weapon draw variant, or a power picture)
//   force       force-language dialect for swept source and contact surfaces (forceLanguage/catalog)
//   source      socket or field part the effect starts from
//   path        which way its matter travels
//   receiver    what counts as a contact: 'accepted-impulse' (a fields:contacts row) for a field
//   stages      lifecycle times the presenter runs
//   inputs      live simulation values that drive the drawing, and their limits
//   primitives  pooled surface kinds by role
//   shape, motion, material, light   the drawing itself
//   importance  base admission weight of the contact's material response (0..1)
//   reduced     { motion: speed kept under reduced motion, flash: brightness kept under reduced flash }
//   muzzle      { gasSpeedWUS, boreSmoke } bore gas a solid slug pushes out, or null. boreSmoke marks
//               a heavy bore, the only kind that smokes; a small gun fires too often for it
//   contact     confirmed hit, or null for an effect that never lands one:
//     receiver  surface that takes the strokes ('hull'; a shield is a field and sheds no metal)
//     strokes   ordered pooled streaks; path 'approach' | 'tangent' | 'spall'
//     graze     { speedScale } when a shallow hit skips off plate, or null
//     heavy     the power kit draws its heavy wallop
//     body      the contact also draws its own authored body (see _onProjectileHit's mode switch)
//     damage    how damage sets spark count and reach
//
// Example, Pull (POWER_IDENTITIES.pull.recipe), drawn by render/vfx/kit/powerPull.js:
//
//   composeEffect('gravity', {
//     variant: 'pull-well', source: 'throat', path: 'inward', receiver: 'accepted-impulse',
//     stages: { igniteS: 0.15, releaseS: 0.2 },
//     inputs: { radiusWU: { throatFraction: 0.235, throatMaxWU: 54 } },
//     primitives: { stream: 'ACCRETION', throat: 'LENS_THROAT' }, ...
//   })
//
// The source ignites with zero receivers. Each accepted contact row then adds its own stroke pair.
// To vary an effect, compose over a recipe: composeEffect(pull.recipe, { stages: { igniteS: 0.3 } }).
// Add a field only with the presenter that reads it. family, layers, verb and variant name the row.

function mergeEffect(base, over) {
  const out = { ...base };
  for (const [key, value] of Object.entries(over)) {
    const prior = out[key];
    out[key] = value && prior && typeof value === 'object' && typeof prior === 'object'
      && !Array.isArray(value) && !Array.isArray(prior) ? mergeEffect(prior, value) : value;
  }
  return out;
}

function freezeEffect(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) freezeEffect(child);
  }
  return value;
}

// Metal shed along the round's travel line.
const SPALL = freezeEffect({
  path: 'spall', count: 4, reducedCount: 2, yWU: 0.35,
  lifeS: 0.42, lifeJitterS: 0.1, reducedLifeS: 0.28,
  widthWU: 0.07, lengthWU: 0.55, opacity: 0.85,
  fanRad: 0.30, speedWUS: 26, speedJitterWUS: 30, colors: ['#fff2d4', '#cfd6dd'],
});

// The light slug: a cut along its flight, a bar of plate kicked back off the surface, two shards.
// Direction, damage and recoil each have a shape, so the hit reads without colour or sparks.
const SLUG_STROKES = freezeEffect([
  { path: 'approach', count: 1, reducedCount: 1, yWU: 0.2, seatWU: 0.42,
    lifeS: 0.35, widthWU: 0.30, lengthWU: 4.2, opacity: 0.96, speedWUS: 0, color: '#fff3d2' },
  { path: 'tangent', count: 1, reducedCount: 1, yWU: 0.22, seatWU: 0.42,
    lifeS: 0.26, widthWU: 0.16, lengthWU: 2.6, opacity: 0.72, speedWUS: 7, color: '#cfd6dd' },
  { ...SPALL, count: 2, reducedCount: 0 },
]);

const EFFECT_DEFAULTS = freezeEffect({
  importance: 0.42,
  reduced: { motion: 0, flash: 0.42 },
  muzzle: null,
  contact: {
    receiver: 'hull', strokes: [], graze: null, heavy: false, body: false,
    damage: { fallbackHP: 18, sparks: 2, hpPerSpark: 8, reach: 0.8, hpPerReach: 150, reachMax: 1.8 },
  },
});

export const EFFECT_FAMILIES = freezeEffect({
  kinetic: { verb: 'strike', force: 'kinetic', reduced: { flash: 0.6 }, muzzle: { gasSpeedWUS: 11 },
    contact: { strokes: [SPALL], graze: { speedScale: 1 } } },
  fracture: { verb: 'burst', force: 'kinetic' },
  combustion: { verb: 'burn', force: 'propulsion' },
  propulsion: { verb: 'drive', force: 'propulsion' },
  coherent: { verb: 'cut', force: 'coherent' },
  induction: { verb: 'arc', force: 'induction' },
  gravity: { verb: 'draw', force: 'metric' },
  constraint: { verb: 'hold', force: 'metric' },
  massline: { verb: 'tether', force: 'coherent' },
  chemistry: { verb: 'corrode', force: 'reactive' },
  shield: { verb: 'deflect' },
  time: { verb: 'shift' },
  industrial: { verb: 'work' },
  environment: { verb: 'weather' },
  information: { verb: 'signal' },
});

/**
 * Compile one frozen recipe. `base` is a family id, or a compiled recipe to vary.
 * Setup only: presenters read the result and never compose per cast, hit or frame.
 */
export function composeEffect(base, overrides = {}) {
  if (typeof base !== 'string') return freezeEffect(mergeEffect(base, overrides));
  const families = [base, ...(overrides.layers || [])];
  let recipe = EFFECT_DEFAULTS;
  for (let i = families.length - 1; i >= 0; i--) {
    if (!Object.hasOwn(EFFECT_FAMILIES, families[i])) throw new Error(`unknown effect family: ${families[i]}`);
    recipe = mergeEffect(recipe, EFFECT_FAMILIES[families[i]]);
  }
  return freezeEffect(mergeEffect(recipe, { layers: [], ...overrides, family: base }));
}

const BODY = { body: true };
const QUIET_SLUG = { muzzle: null, contact: { strokes: [] } };
const WEAPON_EFFECTS = new Map(Object.entries({
  'pulse-bolt': ['coherent'],
  'saucer-ray': ['coherent', { contact: BODY }],
  'saucer-bolt': ['coherent', { layers: ['combustion'], contact: BODY }],
  'thermal-bolt': ['combustion'],
  autocannon: ['kinetic', { contact: { strokes: SLUG_STROKES } }],
  flak: ['fracture', { layers: ['kinetic'], contact: BODY }],
  railgun: ['kinetic', { muzzle: { gasSpeedWUS: 16, boreSmoke: true }, contact: { ...BODY, graze: { speedScale: 1.25 } } }],
  'siege-lance': ['coherent', { layers: ['kinetic'], muzzle: { gasSpeedWUS: 16, boreSmoke: true },
    contact: { ...BODY, graze: { speedScale: 1.25 } } }],
  disruptor: ['induction'],
  'concussion-slug': ['kinetic', { muzzle: { gasSpeedWUS: 11, boreSmoke: true }, contact: { ...BODY, heavy: true, graze: null } }],
  missile: ['propulsion', { layers: ['combustion'], contact: BODY }],
  torpedo: ['propulsion', { layers: ['combustion'], contact: BODY }],
  'continuous-beam': ['coherent', { contact: BODY }],
  'incinerator-beam': ['coherent', { layers: ['combustion'], contact: BODY }],
  'vector-mine': ['constraint', { layers: ['propulsion'], contact: BODY }],
  filament: ['massline'],
  'field-ring': ['gravity'],
  'filament-latch': ['constraint', { layers: ['massline'] }],
  'well-collar': ['gravity'],
  wedge: ['kinetic', QUIET_SLUG],
  'sticky-charge': ['chemistry', { layers: ['combustion'] }],
  'primer-arc': ['induction'],
  'cooker-seam': ['combustion'],
  'driver-slug': ['kinetic', QUIET_SLUG],
  'ricochet-disc': ['kinetic', { muzzle: null, contact: { strokes: [], graze: null } }],
  'return-glaive': ['coherent'],
  'singularity-mortar': ['gravity', { layers: ['combustion'] }],
  'debris-orbit': ['gravity'],
  'flame-fan': ['combustion'],
  'bank-stream': ['coherent'],
  'tumbler-bolt': ['gravity'],
}).map(([variant, [family, spec]]) => [variant, composeEffect(family, { ...spec, variant })]));

/** The compiled physical recipe of a weapon draw variant, or null. Allocation-free. */
export function weaponEffect(variant) {
  return WEAPON_EFFECTS.get(variant) || null;
}

export const PROVENANCE_PICTURE = Object.freeze({
  snarl_catch: Object.freeze({ family: 'web', variant: 'filament' }),
  gravity_marker_ping: Object.freeze({ family: 'gravitic', variant: 'field-ring' }),
  momentum_sink_latch: Object.freeze({ family: 'latch', variant: 'filament-latch' }),
  gravity_well_pull: Object.freeze({ family: 'well', variant: 'well-collar' }),
  inertial_shunt_ping: Object.freeze({ family: 'ram', variant: 'wedge' }),
  sticky_detonator: Object.freeze({ family: 'sticky', variant: 'sticky-charge' }),
  conductive_primer: Object.freeze({ family: 'primer', variant: 'primer-arc' }),
  thermal_cooker: Object.freeze({ family: 'cooker', variant: 'cooker-seam' }),
  mass_driver_slug: Object.freeze({ family: 'driver', variant: 'driver-slug' }),
  // Swarm & signature weapons that must never fall through onto generic kinetic/plasma.
  disc_ricochet: Object.freeze({ family: 'disc', variant: 'ricochet-disc' }),
  glaive_return: Object.freeze({ family: 'glaive', variant: 'return-glaive' }),
  singularity_mortar: Object.freeze({ family: 'mortar', variant: 'singularity-mortar' }),
  debris_orbit_ring: Object.freeze({ family: 'orbit', variant: 'debris-orbit' }),
  flamethrower_heat: Object.freeze({ family: 'flame', variant: 'flame-fan' }),
  bank_stream: Object.freeze({ family: 'stream', variant: 'bank-stream' }),
  tumbler_gravity_bolt: Object.freeze({ family: 'tumbler', variant: 'tumbler-bolt' }),
});

const PROVENANCE_BY_WEAPON_ID = Object.freeze({
  wpn_snarl_s: 'snarl_catch',
  wpn_gravity_marker_s: 'gravity_marker_ping',
  wpn_momentum_sink_s: 'momentum_sink_latch',
  wpn_gravity_well_m: 'gravity_well_pull',
  wpn_inertial_shunt_s: 'inertial_shunt_ping',
  wpn_sticky_detonator: 'sticky_detonator',
  wpn_conductive_primer: 'conductive_primer',
  wpn_thermal_cooker: 'thermal_cooker',
  wpn_mass_driver: 'mass_driver_slug',
  wpn_disc_launcher_m: 'disc_ricochet',
  wpn_glaive_s: 'glaive_return',
  wpn_singularity_mortar_m: 'singularity_mortar',
  wpn_debris_orbit_s: 'debris_orbit_ring',
  wpn_flamethrower_s: 'flamethrower_heat',
  wpn_bank_stream_m: 'bank_stream',
  wpn_tumbler_m: 'tumbler_gravity_bolt',
});

/**
 * Distinct picture for a provenance verb. Returns null for shared DPS families
 * whose presentation is owned by the damage-type chain below.
 */
export function pictureForWeapon(weaponId, weaponData = null) {
  const id = String(weaponId || (weaponData && weaponData.id) || '').toLowerCase();
  const explicit = weaponData && weaponData.impulseProvenance;
  const provenance = String(explicit || PROVENANCE_BY_WEAPON_ID[id] || '');
  if (explicit && PROVENANCE_BY_WEAPON_ID[id] && explicit !== PROVENANCE_BY_WEAPON_ID[id]) {
    return PROVENANCE_PICTURE[explicit] || null;
  }
  return PROVENANCE_PICTURE[provenance] || null;
}

/**
 * The canonical family -> presentation table. One row per family the render layer knows how to
 * draw; audio maps the same family to one recipe.
 */
export const WEAPON_FAMILY_PRESENTATION = Object.freeze({
  beam: Object.freeze({ family: 'beam', variant: 'continuous-beam' }),
  missile: Object.freeze({ family: 'missile', variant: 'missile' }),
  torpedo: Object.freeze({ family: 'missile', variant: 'torpedo' }),
  emp: Object.freeze({ family: 'emp', variant: 'disruptor' }),
  rail: Object.freeze({ family: 'rail', variant: 'railgun' }),
  siegeRail: Object.freeze({ family: 'rail', variant: 'siege-lance' }),
  thermal: Object.freeze({ family: 'plasma', variant: 'thermal-bolt' }),
  pulse: Object.freeze({ family: 'plasma', variant: 'pulse-bolt' }),
  flak: Object.freeze({ family: 'kinetic', variant: 'flak' }),
  kinetic: Object.freeze({ family: 'kinetic', variant: 'autocannon' }),
  // SF-10 physics-first families: mechanically distinct from the DPS weapons AND from each
  // other — the concussion slam, the deployed mine, and the RCS disruptor's emp do not share.
  concussion: Object.freeze({ family: 'concussion', variant: 'concussion-slug' }),
  mine: Object.freeze({ family: 'mine', variant: 'vector-mine' }),
  // Provenance verbs ride their authored pictures — same objects PROVENANCE_PICTURE holds.
  web: PROVENANCE_PICTURE.snarl_catch,
  gravitic: PROVENANCE_PICTURE.gravity_marker_ping,
  latch: PROVENANCE_PICTURE.momentum_sink_latch,
  well: PROVENANCE_PICTURE.gravity_well_pull,
  ram: PROVENANCE_PICTURE.inertial_shunt_ping,
  sticky: PROVENANCE_PICTURE.sticky_detonator,
  primer: PROVENANCE_PICTURE.conductive_primer,
  cooker: PROVENANCE_PICTURE.thermal_cooker,
  driver: PROVENANCE_PICTURE.mass_driver_slug,
  disc: PROVENANCE_PICTURE.disc_ricochet,
  glaive: PROVENANCE_PICTURE.glaive_return,
  mortar: PROVENANCE_PICTURE.singularity_mortar,
  orbit: PROVENANCE_PICTURE.debris_orbit_ring,
  flame: PROVENANCE_PICTURE.flamethrower_heat,
  stream: PROVENANCE_PICTURE.bank_stream,
  tumbler: PROVENANCE_PICTURE.tumbler_gravity_bolt,
});

// Emergent field-tool primitives (src/data/emergentPrimitives.js): classify on what the mount
// IS — standing-field emitters ride the gravitic family, a control spike the disruptor's, and
// the seismic gong falls through to the kinetic-shove branch below like every concussion gun.
const PRIMITIVE_PRESENTATION = Object.freeze({
  sticky: PROVENANCE_PICTURE.sticky_detonator,
  primer: PROVENANCE_PICTURE.conductive_primer,
  thermal: PROVENANCE_PICTURE.thermal_cooker,
  mass: PROVENANCE_PICTURE.mass_driver_slug,
  grav: PROVENANCE_PICTURE.gravity_marker_ping,
  polarity: PROVENANCE_PICTURE.gravity_marker_ping,
  viscosity: PROVENANCE_PICTURE.gravity_marker_ping,
  quantum: PROVENANCE_PICTURE.gravity_marker_ping,
  prism: PROVENANCE_PICTURE.gravity_marker_ping,
  hijack: WEAPON_FAMILY_PRESENTATION.emp,
});

// Kinetic projectile guns at or above this impulse read as shove weapons (concussion family),
// not bullet streams — the concussion cannons (520/920) and the seismic gong (220).
const CONCUSSION_IMPULSE_MIN = 200;

const DISC_RAY = Object.freeze({ family: 'beam', variant: 'saucer-ray' });
const DISC_BOLT = Object.freeze({ family: 'plasma', variant: 'saucer-bolt' });
const INCINERATOR_PICTURE = Object.freeze({ family: 'beam', variant: 'incinerator-beam' });

// INST-34: sustained beam capital-register momentum threshold (shared with audioSystem.js).
export const HEAVY_BEAM_IMPULSE_MIN = 24;

// Canonical voice tables — variant overrides first, then family voice.
export const WEAPON_VARIANT_VOICE = Object.freeze({
  'pulse-bolt': 'sfx_wpn_pulse_laser',
  flak: 'sfx_wpn_flak',
  'incinerator-beam': 'sfx_wpn_heavy_beam',
});

export const WEAPON_FAMILY_VOICE = Object.freeze({
  beam: 'sfx_wpn_beam_laser',
  missile: 'sfx_wpn_missile',
  emp: 'sfx_wpn_disruptor',
  rail: 'sfx_wpn_railgun',
  plasma: 'sfx_wpn_plasma',
  kinetic: 'sfx_wpn_autocannon',
  concussion: 'sfx_wpn_concussion',
  mine: 'sfx_wpn_charge',
  web: 'sfx_wpn_disruptor',
  gravitic: 'sfx_wpn_gravitic',
  latch: 'sfx_wpn_gravitic',
  well: 'sfx_wpn_gravitic',
  ram: 'sfx_wpn_gravitic',
  sticky: 'sfx_wpn_charge',
  primer: 'sfx_wpn_disruptor',
  cooker: 'sfx_wpn_beam_laser',
  driver: 'sfx_wpn_railgun',
  disc: 'sfx_wpn_disc',
  glaive: 'sfx_wpn_glaive',
  mortar: 'sfx_wpn_mortar',
  orbit: 'sfx_wpn_debris_orbit',
  flame: 'sfx_wpn_flamethrower',
  stream: 'sfx_wpn_bank_stream',
  tumbler: 'sfx_wpn_tumbler',
});

const WEAPON_BY_ID = new Map(WEAPONS.map((w) => [w.id, w]));

/**
 * THE weapon classifier — the one place a mount becomes a presentation family.
 *
 * Branch order (first hit wins):
 *  1. impulseProvenance — the receipt tag the def already carries (PROVENANCE_PICTURE).
 *  2. emergentPrimitive — field tools classify on what the mount IS, before a hitscan or
 *     damage-type field can drag them onto a beam or a generic bolt.
 *  3. continuous / hitscan emitters -> beam.
 *  4. deploy tracking -> mine.
 *  5. homing / missile ids -> missile (torpedo keeps its own variant).
 *  6. emp / ion payloads -> emp.
 *  7. spinal barrels and rail/lance/driver ids -> rail (siege keeps its own variant).
 *  8. kinetic guns at concussion-class impulse -> concussion (the gong lands here too).
 *  9. interceptor mounts / flak ids -> kinetic family, flak variant.
 * 10. thermal / plasma -> plasma family, thermal-bolt variant.
 * 11. energy -> plasma family, pulse-bolt variant.
 * 12. every other mount -> kinetic family, autocannon variant.
 *
 * Returns one of the frozen WEAPON_FAMILY_PRESENTATION / PROVENANCE_PICTURE entries — pooled,
 * never allocated per call.
 */
export function classifyWeaponFamily(weaponId, weaponData = null, fallbackData = null) {
  const fallback = fallbackData || (weaponId ? WEAPON_BY_ID.get(weaponId) : null) || null;
  const data = weaponData || fallback;
  const id = String(weaponId || (data && data.id) || (fallback && fallback.id) || '').toLowerCase();
  const tracking = String((data && data.tracking) ?? (fallback && fallback.tracking) ?? '').toLowerCase();
  const damageType = String(
    (data && (data.damageType ?? data.dmgType))
      ?? (fallback && (fallback.damageType ?? fallback.dmgType))
      ?? '',
  ).toLowerCase();
  const continuous = (data && data.continuous) ?? (fallback && fallback.continuous);
  const projSpeed = (data && data.projSpeed) ?? (fallback && fallback.projSpeed);
  const mount = (data && data.mount) ?? (fallback && fallback.mount);
  const impulsePerHit = (data && data.impulsePerHit) ?? (fallback && fallback.impulsePerHit) ?? 0;
  const intercepts = (data && data.intercepts) ?? (fallback && fallback.intercepts);
  if (id === 'wpn_saucer_death_ray') return DISC_RAY;
  if (id === 'wpn_saucer_annihilator') return DISC_BOLT;
  const pictured = pictureForWeapon(id, data);
  if (pictured) return pictured;
  const primitive = (data && data.emergentPrimitive) ?? (fallback && fallback.emergentPrimitive);
  if (primitive && PRIMITIVE_PRESENTATION[primitive]) return PRIMITIVE_PRESENTATION[primitive];

  if (id === 'wpn_incinerator_m') return INCINERATOR_PICTURE;
  if (continuous || projSpeed === Infinity || tracking === 'hitscan') {
    return WEAPON_FAMILY_PRESENTATION.beam;
  }
  // A deployed frame is neither projectile nor beam — its own family.
  if (tracking === 'deploy' || id.includes('vector_mine')) {
    return WEAPON_FAMILY_PRESENTATION.mine;
  }
  if (tracking === 'homing' || id.includes('missile') || id.includes('torpedo') || id.includes('rack')) {
    return id.includes('torpedo') ? WEAPON_FAMILY_PRESENTATION.torpedo : WEAPON_FAMILY_PRESENTATION.missile;
  }
  if (damageType === 'emp' || damageType === 'ion' || id.includes('emp') || id.includes('disruptor')) {
    return WEAPON_FAMILY_PRESENTATION.emp;
  }
  if (mount === 'spinal' || id.includes('railgun') || id.includes('lance') || id.includes('driver')) {
    return id.includes('siege') ? WEAPON_FAMILY_PRESENTATION.siegeRail : WEAPON_FAMILY_PRESENTATION.rail;
  }
  // The concussion slug is kinetic mechanically but must NOT read as an autocannon tracer —
  // classify the shove guns by their authored momentum (cannons and the seismic gong), keeping
  // the id substring for catalog rows that never declared an impulse.
  if (id.includes('concussion') || id.includes('seismic')
    || (damageType === 'kinetic' && impulsePerHit >= CONCUSSION_IMPULSE_MIN)) {
    return WEAPON_FAMILY_PRESENTATION.concussion;
  }
  if (intercepts === true || id.includes('flak')) return WEAPON_FAMILY_PRESENTATION.flak;
  if (damageType === 'thermal' || damageType === 'plasma' || id.includes('plasma')) {
    return WEAPON_FAMILY_PRESENTATION.thermal;
  }
  if (damageType === 'energy' || id.includes('pulse_laser')) {
    return WEAPON_FAMILY_PRESENTATION.pulse;
  }
  return WEAPON_FAMILY_PRESENTATION.kinetic;
}

// ── Canonical per-weapon identity authoring ────────────────────────────────────────────────────
// Authored gun-curve family (design/overhaul/03_COMBAT.md §3.1 + D6 flame), icon plate id
// ('thumb:<file>' -> assets/ui/thumbs/<file>.webp, 'armory:<file>' -> assets/ui/generated/armory/<file>.webp),
// tone key, delivery verb, signature impact grammar, and state beats.
// Every Rearm & Swarm draft weapon gets a distinct icon plate — no two Rearm cards share art.
const WEAPON_AUTHORED = Object.freeze({
  // Debris clinging to the ship earns impact credit but has no mount or ammo.
  wpn_hull_accretion: {
    gunFamily: 'trick', delivery: 'contact', icon: 'thumb:ore_iron', iconTone: 'copper',
    stateBeats: ['accrete', 'ram', 'shed'],
  },
  // ── Hose
  wpn_bank_stream_m: {
    gunFamily: 'hose', delivery: 'ricochet', impactGrammar: 'stream',
    icon: 'thumb:bomb_scrambler', iconTone: 'gold',
    stateBeats: ['fire', 'ricochet', 'cut'],
  },
  wpn_flak_turret_s: {
    gunFamily: 'hose', delivery: 'projectile',
    icon: 'thumb:fortify_turret', iconTone: 'copper',
    stateBeats: ['track', 'burst', 'screen'],
  },
  wpn_saucer_death_ray: {
    gunFamily: 'hose', delivery: 'beam',
    icon: 'thumb:wpn_beam_laser', iconTone: 'exotic',
    stateBeats: ['spool', 'cut', 'release'],
  },

  // ── Pew
  wpn_pulse_laser_s: {
    gunFamily: 'pew', delivery: 'projectile',
    icon: 'thumb:wpn_pulse_laser', iconTone: 'ice',
    stateBeats: ['fire', 'flight', 'sting'],
  },
  unique_mirrorjaw_pulse: {
    gunFamily: 'pew', delivery: 'projectile',
    icon: 'thumb:wpn_pulse_laser', iconTone: 'gold',
    stateBeats: ['fire', 'flight', 'sting'],
  },
  wpn_pulse_laser_m: {
    gunFamily: 'pew', delivery: 'projectile',
    icon: 'thumb:wpn_pulse_laser', iconTone: 'ice',
    stateBeats: ['fire', 'flight', 'sting'],
  },
  wpn_autocannon_s: {
    gunFamily: 'pew', delivery: 'projectile',
    icon: 'thumb:munitions', iconTone: 'copper',
    stateBeats: ['cycle', 'slug', 'impact'],
  },
  wpn_autocannon_m: {
    gunFamily: 'pew', delivery: 'projectile',
    icon: 'armory:cannon', iconTone: 'copper',
    stateBeats: ['cycle', 'slug', 'impact'],
  },
  unique_ironsong_ac: {
    gunFamily: 'pew', delivery: 'projectile',
    icon: 'armory:cannon', iconTone: 'gold',
    stateBeats: ['cycle', 'slug', 'impact'],
  },

  // ── Burn
  wpn_beam_laser_m: {
    gunFamily: 'burn', delivery: 'beam',
    icon: 'thumb:wpn_beam_laser', iconTone: 'ice',
    stateBeats: ['align', 'beam', 'cool'],
  },
  unique_veil_cutter: {
    gunFamily: 'burn', delivery: 'beam',
    icon: 'thumb:wpn_beam_laser', iconTone: 'gold',
    stateBeats: ['align', 'beam', 'cool'],
  },
  wpn_thermal_cooker: {
    gunFamily: 'burn', delivery: 'beam',
    icon: 'thumb:fuel_cells', iconTone: 'thermal',
    stateBeats: ['latch', 'cook', 'ignite'],
  },
  wpn_plasma_cannon_m: {
    gunFamily: 'burn', delivery: 'projectile',
    icon: 'armory:plasma', iconTone: 'thermal',
    stateBeats: ['fire', 'braid', 'splash'],
  },
  wpn_plasma_cone_s: {
    gunFamily: 'burn', delivery: 'cone',
    icon: 'thumb:wpn_thermal', iconTone: 'thermal',
    stateBeats: ['vent', 'fan', 'scorch'],
  },
  wpn_incinerator_m: {
    gunFamily: 'burn', delivery: 'beam',
    icon: 'armory:cooler', iconTone: 'thermal',
    stateBeats: ['align', 'twin_cut', 'vent'],
  },
  wpn_heavy_beam_l: {
    gunFamily: 'burn', delivery: 'beam',
    icon: 'thumb:wpn_beam_laser', iconTone: 'ice',
    stateBeats: ['spool', 'beam', 'cool'],
  },
  unique_lighthouse_heavy_beam: {
    gunFamily: 'burn', delivery: 'beam',
    icon: 'thumb:wpn_beam_laser', iconTone: 'gold',
    stateBeats: ['spool', 'beam', 'cool'],
  },

  // ── Flame
  wpn_flamethrower_s: {
    gunFamily: 'flame', delivery: 'cone', impactGrammar: 'flame',
    icon: 'thumb:bomb_thermite', iconTone: 'thermal',
    stateBeats: ['ignite', 'sweep', 'burn'],
  },

  // ── Needle
  wpn_railgun_m: {
    gunFamily: 'needle', delivery: 'projectile',
    icon: 'thumb:wpn_railgun', iconTone: 'copper',
    stateBeats: ['charge', 'punch', 'vent'],
  },
  wpn_siege_lance_l: {
    gunFamily: 'needle', delivery: 'projectile',
    icon: 'armory:linear', iconTone: 'copper',
    stateBeats: ['charge', 'pierce', 'vent'],
  },

  // ── Thump
  wpn_concussion_cannon_s: {
    gunFamily: 'thump', delivery: 'projectile',
    icon: 'thumb:bomb_concussion', iconTone: 'copper',
    stateBeats: ['thump', 'slug', 'slam'],
  },
  wpn_concussion_cannon_m: {
    gunFamily: 'thump', delivery: 'projectile',
    icon: 'thumb:bomb_concussion', iconTone: 'copper',
    stateBeats: ['thump', 'slug', 'slam'],
  },
  wpn_mass_driver: {
    gunFamily: 'thump', delivery: 'projectile',
    icon: 'armory:linear', iconTone: 'copper',
    stateBeats: ['drive', 'slug', 'shove'],
  },
  tool_seismic_gong: {
    gunFamily: 'thump', delivery: 'projectile',
    icon: 'thumb:base_teleporter', iconTone: 'copper',
    stateBeats: ['strike', 'ring', 'slam'],
  },

  // ── Boom
  wpn_missile_rack_m: {
    gunFamily: 'boom', delivery: 'homing',
    icon: 'armory:missile', iconTone: 'thermal',
    stateBeats: ['eject', 'track', 'detonate'],
  },
  unique_nestbreaker_rack: {
    gunFamily: 'boom', delivery: 'homing',
    icon: 'armory:missile', iconTone: 'gold',
    stateBeats: ['eject', 'track', 'detonate'],
  },
  wpn_torpedo_l: {
    gunFamily: 'boom', delivery: 'homing',
    icon: 'thumb:wpn_torpedo', iconTone: 'thermal',
    stateBeats: ['eject', 'ignite', 'detonate'],
  },
  wpn_singularity_mortar_m: {
    gunFamily: 'boom', delivery: 'mortar', impactGrammar: 'mortar',
    icon: 'thumb:bomb_singularity', iconTone: 'exotic',
    stateBeats: ['lob', 'knot', 'pop'],
  },
  wpn_sticky_detonator: {
    gunFamily: 'boom', delivery: 'projectile',
    icon: 'thumb:bomb_frag', iconTone: 'hand',
    stateBeats: ['throw', 'adhere', 'detonate'],
  },
  wpn_vector_mine_m: {
    gunFamily: 'boom', delivery: 'deploy',
    icon: 'armory:mine', iconTone: 'copper',
    stateBeats: ['deploy', 'arm', 'shove'],
  },
  wpn_micro_barrage_m: {
    gunFamily: 'boom', delivery: 'homing',
    icon: 'armory:supply', iconTone: 'thermal',
    stateBeats: ['salvo', 'swarm', 'burst'],
  },
  wpn_saucer_annihilator: {
    gunFamily: 'boom', delivery: 'projectile',
    icon: 'armory:plasma', iconTone: 'exotic',
    stateBeats: ['fire', 'flight', 'blast'],
  },

  // ── Trick
  wpn_snarl_s: {
    gunFamily: 'trick', delivery: 'projectile',
    icon: 'thumb:mod_line_head', iconTone: 'cool',
    stateBeats: ['cast', 'snag', 'reel'],
  },
  wpn_gravity_marker_s: {
    gunFamily: 'trick', delivery: 'projectile',
    icon: 'armory:gravity', iconTone: 'exotic',
    stateBeats: ['ping', 'mark', 'amplify'],
  },
  wpn_tumbler_m: {
    gunFamily: 'trick', delivery: 'projectile', impactGrammar: 'tumbler',
    icon: 'thumb:fortify_pylon', iconTone: 'exotic',
    stateBeats: ['fire', 'torque', 'tumble'],
  },
  wpn_momentum_sink_s: {
    gunFamily: 'trick', delivery: 'projectile',
    icon: 'armory:winch', iconTone: 'hand',
    stateBeats: ['ping', 'latch', 'sling'],
  },
  wpn_inertial_shunt_s: {
    gunFamily: 'trick', delivery: 'projectile',
    icon: 'armory:armor', iconTone: 'mineral',
    stateBeats: ['brace', 'ram', 'transfer'],
  },
  wpn_gravity_well_m: {
    gunFamily: 'trick', delivery: 'deploy',
    icon: 'thumb:fortify_gravity_beacon', iconTone: 'exotic',
    stateBeats: ['deploy', 'pull', 'collapse'],
  },
  wpn_rcs_disruptor_m: {
    gunFamily: 'trick', delivery: 'projectile',
    icon: 'armory:engine', iconTone: 'hand',
    stateBeats: ['fire', 'jam', 'spin'],
  },
  wpn_emp_disruptor_m: {
    gunFamily: 'trick', delivery: 'projectile',
    icon: 'armory:emp', iconTone: 'ice',
    stateBeats: ['fire', 'fork', 'disable'],
  },
  wpn_glaive_s: {
    gunFamily: 'trick', delivery: 'return', impactGrammar: 'blade',
    icon: 'thumb:fortify_reflector', iconTone: 'ice',
    stateBeats: ['fling', 'apex', 'return'],
  },
  wpn_disc_launcher_m: {
    gunFamily: 'trick', delivery: 'ricochet', impactGrammar: 'blade',
    icon: 'thumb:wpn_disc', iconTone: 'mineral',
    stateBeats: ['launch', 'ricochet', 'bite'],
  },
  wpn_debris_orbit_s: {
    gunFamily: 'trick', delivery: 'orbit', impactGrammar: 'debris',
    icon: 'thumb:fortify_gravity_beacon', iconTone: 'mineral',
    stateBeats: ['claim', 'orbit', 'fling'],
  },
  wpn_conductive_primer: {
    gunFamily: 'trick', delivery: 'projectile',
    icon: 'thumb:fortify_tesla', iconTone: 'ice',
    stateBeats: ['prime', 'bridge', 'chain'],
  },
  wpn_arc_caster: {
    gunFamily: 'trick', delivery: 'projectile',
    icon: 'thumb:wpn_arc', iconTone: 'ice',
    stateBeats: ['arc', 'jump', 'ground'],
  },
  tool_grav_anchor: {
    gunFamily: 'trick', delivery: 'projectile',
    icon: 'thumb:bomb_anchor', iconTone: 'exotic',
    stateBeats: ['drop', 'anchor', 'hold'],
  },
  tool_polarity_inverter: {
    gunFamily: 'trick', delivery: 'projectile',
    icon: 'thumb:bomb_emp', iconTone: 'ice',
    stateBeats: ['tag', 'invert', 'repel'],
  },
  tool_viscosity_field: {
    gunFamily: 'trick', delivery: 'beam',
    icon: 'thumb:bomb_goo', iconTone: 'bio',
    stateBeats: ['coat', 'drag', 'stall'],
  },
  tool_hardlight_prism: {
    gunFamily: 'trick', delivery: 'beam',
    icon: 'thumb:gem_prism', iconTone: 'ice',
    stateBeats: ['project', 'refract', 'shield'],
  },
  tool_thruster_hijacker: {
    gunFamily: 'trick', delivery: 'projectile',
    icon: 'armory:avionics', iconTone: 'hand',
    stateBeats: ['spike', 'override', 'burn'],
  },
  tool_quantum_sympathy: {
    gunFamily: 'trick', delivery: 'projectile',
    icon: 'thumb:quantum_core', iconTone: 'cool',
    stateBeats: ['link', 'share', 'sever'],
  },
});

function resolveCatalogVoice(def, picture) {
  if (picture === DISC_RAY) return 'sfx_wpn_saucer_ray';
  if (picture === DISC_BOLT) return 'sfx_wpn_saucer_bolt';
  if (picture.family === 'beam' && (def.impulsePerHit || 0) >= HEAVY_BEAM_IMPULSE_MIN) {
    return 'sfx_wpn_heavy_beam';
  }
  return WEAPON_VARIANT_VOICE[picture.variant]
    || WEAPON_FAMILY_VOICE[picture.family]
    || 'sfx_wpn_unclassified';
}

function buildWeaponIdentities() {
  const table = {};
  for (const def of WEAPONS) {
    const picture = classifyWeaponFamily(def.id, def);
    const authored = WEAPON_AUTHORED[def.id] || null;
    const envImp = Number(def.environmentImpulsePerHit) > 0 ? Number(def.environmentImpulsePerHit) : 0;
    const kickDv = Number(def.rockKickDv) > 0 ? Number(def.rockKickDv) : 0;
    const rockKick = (envImp > 0 || kickDv > 0)
      ? Object.freeze({
        id: def.id,
        environmentImpulsePerHit: envImp,
        rockKickDv: kickDv,
        range: Number(def.range) > 0 ? Number(def.range) : Infinity,
      })
      : null;
    const delivery = authored?.delivery
      || (def.continuous ? 'beam' : def.tracking === 'deploy' ? 'deploy' : def.tracking === 'homing' ? 'homing' : 'projectile');
    table[def.id] = Object.freeze({
      id: def.id,
      delivery,
      gunFamily: authored?.gunFamily || 'trick',
      picture,
      recipe: weaponEffect(picture.variant),
      impactGrammar: authored?.impactGrammar || null,
      voice: resolveCatalogVoice(def, picture),
      icon: authored?.icon || null,
      iconTone: authored?.iconTone || 'bone',
      rockKick,
      stateBeats: Object.freeze(authored?.stateBeats ? [...authored.stateBeats] : ['fire', 'flight', 'impact']),
    });
  }
  return Object.freeze(table);
}

/**
 * Canonical per-weapon identity table: every shipped weapon in src/data/weapons.js maps to one
 * frozen record holding delivery, gunFamily, picture, physical recipe, impactGrammar, voice, icon,
 * rockKick, and stateBeats.
 */
export const WEAPON_IDENTITIES = buildWeaponIdentities();

const PULL_EFFECT = composeEffect('gravity', {
  variant: 'pull-well', source: 'throat', path: 'inward', receiver: 'accepted-impulse',
  stages: { igniteS: 0.15, releaseS: 0.2 },
  inputs: { radiusWU: { throatFraction: 0.235, throatMaxWU: 54 } },
  primitives: { stream: 'ACCRETION', throat: 'LENS_THROAT' },
  shape: { reaches: [1, 0.74, 0.89, 0.54], twist: 4.85, mouthFraction: 0.34, bankFraction: 0.17, bankMaxWU: 28 },
  motion: { spinRadS: 0.52, throatRest: 0.54 },
  material: { edge: [0.19, 1.64, 2.22], hot: [2.16, 1.79, 3.1], cool: [0.59, 0.49, 0.85] },
  light: { color: '#d9c8ff', intensity: 36, castYWU: 26, holdYWU: 22 },
  contact: null,
});

/**
 * Canonical per-power identity table: every player power (Pull, Shove, Pin, Bomb, Plow, Line,
 * Gyre, Cloak) maps to one frozen record holding delivery, picture, voice recipes, icon id,
 * rock interaction metadata, aliases, and state beats.
 */
export const POWER_IDENTITIES = Object.freeze({
  pull: Object.freeze({
    id: 'pull',
    aliases: Object.freeze(['well']),
    delivery: 'field',
    recipe: PULL_EFFECT,
    // What the shared field-contact stroke reads (powerVisualShared.showFieldContacts).
    picture: Object.freeze({ family: 'well', variant: PULL_EFFECT.variant, physical: PULL_EFFECT.family,
      source: PULL_EFFECT.source, receiver: PULL_EFFECT.receiver,
      hot: PULL_EFFECT.material.hot, cool: PULL_EFFECT.material.cool, reducedGain: PULL_EFFECT.reduced.flash }),
    voice: Object.freeze({ cast: 'sfx_field_deploy_well', loop: 'sfx_field_loop_well', finish: null }),
    icon: 'thumb:fortify_gravity_beacon',
    iconTone: 'exotic',
    rockKick: Object.freeze({ mode: 'inward_well' }),
    stateBeats: Object.freeze(['cast', 'intake', 'drain']),
  }),
  shove: Object.freeze({
    id: 'shove',
    aliases: Object.freeze(['repulsor']),
    delivery: 'field',
    picture: Object.freeze({ family: 'repulsor', variant: 'shove-wave', physical: 'kinetic',
      source: 'pressure-front', receiver: 'accepted-impulse', hot: Object.freeze([3, 1.9, 0.8]),
      cool: Object.freeze([0.7, 0.38, 0.1]), reducedGain: EFFECT_DEFAULTS.reduced.flash }),
    voice: Object.freeze({ cast: 'sfx_field_deploy_repulsor', loop: 'sfx_field_loop_repulsor', finish: null }),
    icon: 'thumb:fortify_pylon',
    iconTone: 'hand',
    rockKick: Object.freeze({ mode: 'outward_shove' }),
    stateBeats: Object.freeze(['charge', 'crest', 'coast']),
  }),
  pin: Object.freeze({
    id: 'pin',
    aliases: Object.freeze(['seed', 'massseed']),
    delivery: 'projectile',
    picture: Object.freeze({ family: 'seed', variant: 'pin-bolt', physical: 'constraint',
      source: 'stake', receiver: 'hull-socket', lockStepS: 0.055, unloadS: 0.2,
      color: '#9ff7ff' }),
    voice: Object.freeze({ cast: 'sfx_power_pin_bolt', loop: null, finish: 'sfx_power_pin_clank' }),
    icon: 'thumb:bomb_anchor',
    iconTone: 'ice',
    rockKick: Object.freeze({ mode: 'anchor_lock' }),
    stateBeats: Object.freeze(['fire', 'anchor', 'unlock']),
  }),
  bomb: Object.freeze({
    id: 'bomb',
    aliases: Object.freeze(['ordnance']),
    delivery: 'deploy',
    picture: Object.freeze({ family: 'bomb', variant: 'bomb-payload', physical: 'combustion', source: 'payload', receiver: 'detonation-site',
      charge: Object.freeze({ color: '#ff5a3c', periodS: 0.5, radius: 40, quietLevel: 0.32 }) }),
    voice: Object.freeze({ cast: 'sfx_power_bomb_signature', loop: 'sfx_bomb_blink_tick', finish: 'sfx_bomb_frag_burst' }),
    icon: 'thumb:bomb_frag',
    iconTone: 'thermal',
    rockKick: Object.freeze({ mode: 'radial_blast' }),
    stateBeats: Object.freeze(['drop', 'arm', 'detonate']),
  }),
  plow: Object.freeze({
    id: 'plow',
    aliases: Object.freeze(['rig', 'cone']),
    delivery: 'cone',
    picture: Object.freeze({ family: 'cone', variant: 'plow-trough', physical: 'constraint',
      source: 'bow', receiver: 'held-surface', color: '#8fd8ff', rimColor: '#ffb35c',
      segments: 4, reseedTicks: 6, rimStrength: 0.3, launchPulseS: 0.15, trailS: 3 }),
    voice: Object.freeze({ cast: 'sfx_field_deploy_cone', loop: 'sfx_field_loop_cone', finish: null }),
    icon: 'armory:armor',
    iconTone: 'ice',
    rockKick: Object.freeze({ mode: 'forward_launch' }),
    stateBeats: Object.freeze(['open', 'capture', 'launch']),
  }),
  line: Object.freeze({
    id: 'line',
    aliases: Object.freeze(['tether', 'massline']),
    delivery: 'tether',
    picture: Object.freeze({ family: 'tether', variant: 'mass-line', physical: 'massline',
      source: 'hitch', receiver: 'latch', slack: 0x39d0ff, overload: 0xff3030,
      thread: Object.freeze({ r: 0.49, g: 0.89, b: 1.0 }) }),
    voice: Object.freeze({ cast: 'sfx_massline_throw', loop: 'sfx_tether_strain_creak', finish: 'sfx_massline_release' }),
    icon: 'thumb:mod_line_head',
    iconTone: 'hand',
    rockKick: Object.freeze({ mode: 'tether_whip' }),
    stateBeats: Object.freeze(['throw', 'latch', 'whip', 'release']),
  }),
  telekinesis: Object.freeze({
    id: 'telekinesis',
    aliases: Object.freeze(['tk']),
    delivery: 'selection',
    picture: Object.freeze({ family: 'constraint', variant: 'vector-grip', physical: 'constraint',
      source: 'selection', receiver: 'caught-body',
      leading: Object.freeze([0.32, 1, 0.96]), trailing: Object.freeze([1, 0.44, 0.78]) }),
    voice: Object.freeze({ cast: 'sfx_tether_twang', loop: null, finish: null }),
    icon: 'thumb:fortify_gravity_beacon',
    iconTone: 'exotic',
    rockKick: null,
    stateBeats: Object.freeze(['select', 'grip', 'direct', 'throw']),
  }),
  gyre: Object.freeze({
    id: 'gyre',
    aliases: Object.freeze(['orbit_ring']),
    delivery: 'orbit',
    picture: Object.freeze({ family: 'gyre', variant: 'orbit-gyre', physical: 'constraint',
      source: 'nose', receiver: 'snared-core', strainTeeth: 12 }),
    voice: Object.freeze({ cast: 'sfx_field_loop_gyre', loop: 'sfx_field_loop_gyre_ball', finish: null }),
    icon: 'armory:gravity',
    iconTone: 'exotic',
    rockKick: Object.freeze({ mode: 'orbit_sling' }),
    stateBeats: Object.freeze(['gather', 'orbit', 'fling']),
  }),
  cloak: Object.freeze({
    id: 'cloak',
    aliases: Object.freeze(['veil']),
    delivery: 'self',
    picture: Object.freeze({ family: 'cloak', variant: 'quiet-veil', physical: 'time',
      source: 'hull', receiver: 'observer',
      engage: Object.freeze({ verb: 'disrupt', primitive: 'induction', color: 0x7996bd, life: 0.85 }),
      drop: Object.freeze({ verb: 'cut', primitive: 'connection', color: 0xaac8ef, life: 0.65 }),
      fade: Object.freeze({ verb: 'disrupt', primitive: 'induction', color: 0x6a7f9a, life: 1.6, continuous: false }) }),
    voice: Object.freeze({ cast: 'sfx_massline_cloak_on', loop: null, finish: 'sfx_massline_cloak_off' }),
    icon: 'thumb:mod_cloak',
    iconTone: 'cool',
    rockKick: null,
    stateBeats: Object.freeze(['veil', 'hold', 'break']),
  }),
});

const POWER_BY_KEY = (() => {
  const m = new Map();
  for (const row of Object.values(POWER_IDENTITIES)) {
    m.set(row.id, row);
    for (const alias of row.aliases) m.set(alias, row);
  }
  return m;
})();

/** Allocation-free lookup of a shipped weapon's canonical identity row, or null. */
export function weaponIdentity(weaponId) {
  if (typeof weaponId !== 'string' || !weaponId) return null;
  return WEAPON_IDENTITIES[weaponId] || WEAPON_IDENTITIES[weaponId.toLowerCase()] || null;
}

/** Allocation-free lookup of a power's canonical identity row (accepts canonical id or alias). */
export function powerIdentity(powerId) {
  if (typeof powerId !== 'string' || !powerId) return null;
  return POWER_BY_KEY.get(powerId.toLowerCase()) || null;
}

/** Canonical audio voice id for a catalog weapon, or null when uncatalogued. */
export function weaponVoiceFor(weaponId) {
  const row = weaponIdentity(weaponId);
  return row ? row.voice : null;
}

/** Canonical icon id ('thumb:...' | 'armory:...') for a catalog weapon, or null. */
export function weaponIconFor(weaponId) {
  const row = weaponIdentity(weaponId);
  return row ? row.icon : null;
}

/** Canonical signature impact grammar key for a weapon, or null. */
export function weaponImpactGrammarFor(weaponId) {
  const row = weaponIdentity(weaponId);
  return row ? row.impactGrammar : null;
}

/** Canonical rock-kick metadata for a weapon, or null when the weapon does not kick rocks. */
export function weaponRockKickFor(weaponId) {
  const row = weaponIdentity(weaponId);
  return row ? row.rockKick : null;
}
