import { SHIPPED_WEAPONS } from '../../data/weapons.js';
import { PROJECTILE_TRAIL_VARIANTS, VARIANT_MUZZLE_COLORS } from '../vfxProfiles.js';
import { WEAPON_IDENTITIES, weaponDrawKey, PLAIN_BOLT_KEY, weaponFlightMode, WEAPON_DRAW_VARIANTS } from '../../data/vfxProfiles.js';
export { FLIGHT_MODE, projectileSkipsVisualFactoryMesh, weaponDrawKey } from '../../data/vfxProfiles.js';
import { boltHueForWeapon, boltWeaponHueFamily } from './boltHue.js';

export {
  BOLT_HUE_COOL, BOLT_HUE_WARM, BOLT_WEAPON_HUES, boltHueFamily, boltHueFor,
  boltHueForWeapon, boltWeaponHueFamily,
} from './boltHue.js';

/**
 * Carried-energy / carried-matter wake cross-sections, authored per family.
 *
 * These are SHAPE records, not tints. Each profile owns a different lateral density curve,
 * a different internal structure and a different silhouette, so the families stay apart in a
 * grayscale, bloom-off frame. One recoloured tracer serving the whole arsenal is the failure
 * this table exists to prevent. The renderer for them lives in `ribbonPool.js`; the enum lives
 * here so the recipe table stays free of a Three.js dependency.
 */
export const RIBBON_PROFILE = Object.freeze({
  CORD: 0, // machined impulse - hard-edged ionisation cord with world-pinned shock beads
  BRAID: 1, // transported plasma - two counter-wound convection lobes that cross
  FORK: 2, // induced current - twin conductors with real open air between them
  SHEET: 3, // staged motor - twin vapour banks around a dark exhaust channel
  FILAMENT: 4, // coherent energy - collimated afterimage, ceramic edge, no combustion detail
});

/**
 * Authored default when a caller does not name a profile. Width alone cannot separate a plasma
 * braid from a motor vapour sheet, so an explicit `ribbonProfile` is the authoritative channel;
 * this fallback only guarantees that the ballistic cord, the induction fork and the coherent
 * filament never collapse into one shape on the live route.
 */
export function ribbonProfileForWidth(width) {
  const w = Number(width) || 0;
  if (w <= 0.22) return RIBBON_PROFILE.CORD;
  if (w <= 0.45) return RIBBON_PROFILE.FORK;
  if (w <= 0.62) return RIBBON_PROFILE.FILAMENT;
  return RIBBON_PROFILE.BRAID;
}

export const BOLT_VARIANT = Object.freeze({
  PULSE: 0,
  PLASMA: 1,
  KINETIC: 2,
  RAIL: 3,
  EMP: 4,
  CONCUSSION: 5,
  FLAK: 6,
  SIEGE: 7,
  MOTOR: 8,
  HEAVY_MOTOR: 9,
  DISC: 10, GLAIVE: 11, TUMBLER: 12, CHARGE: 13, MORTAR: 14,
});

export const WEAPON_SOCKET_NAME = 'SOCKET_Weapon_Front';

/** Starter pulse muzzle light. Sky plates stay under this and under the engine core. */
export const STARTER_PULSE_MUZZLE_LIGHT_PEAK = 3.1;

// Every impact starts with a visible shield contact and a sparking hull
// scorch. Name only the exceptions in the individual weapon definitions.
function weaponRecipe(spec) {
  const trail = PROJECTILE_TRAIL_VARIANTS[spec.variant];
  spec.trail = trail;
  spec.muzzle = Object.freeze({ surface: true, ...spec.muzzle, ...VARIANT_MUZZLE_COLORS[spec.variant] });
  spec.flight.mode = weaponFlightMode(spec.variant);
  spec.flight.ribbon = !!(trail?.ribbonWidth > 0 && trail.ribbonLinger > 0);
  spec.flight.ribbonWidth = trail?.ribbonWidth ?? 0;
  spec.flight.ribbonLinger = trail?.ribbonLinger ?? 0;
  Object.freeze(spec.flight);
  if (!Object.isFrozen(spec.shield)) spec.shield = Object.freeze({ contact: true, surface: true, ...spec.shield });
  if (!Object.isFrozen(spec.hull)) {
    const { scorch = true, scorchLife, surface = true, sparks = true, sparkScale } = spec.hull;
    spec.hull = Object.freeze({ scorch, scorchLife, surface, sparks, sparkScale });
  }
  return Object.freeze(spec);
}

const PULSE = weaponRecipe({
  family: 'plasma', variant: 'pulse-bolt',
  muzzle: {
    life: 0.11, width: 1.55, height: 2.6, bore: true, boreLife: 0.32,
    haze: 0.42, lightPeak: STARTER_PULSE_MUZZLE_LIGHT_PEAK, lightDistance: 16,
  },
  flight: {
    boltVariant: BOLT_VARIANT.PULSE,
    dashLength: 6.5, width: 2.6, intensity: 2.15, pixelFloor: 9,
    ribbonProfile: RIBBON_PROFILE.FILAMENT,
  },
  shield: { life: 0.16, haze: 0.55 },
  hull: { scorchLife: 4.2, sparkScale: 0.85 },
});

const THERMAL = weaponRecipe({
  family: 'plasma', variant: 'thermal-bolt',
  muzzle: {
    life: 0.16, width: 2.2, height: 2.4, bore: true, boreLife: 0.4,
    haze: 0.85, lightPeak: 3.6, lightDistance: 18,
    coreColor: '#fff1c8', accentColor: '#ff6a28', lightColor: '#ff8040',
  },
  flight: {
    boltVariant: BOLT_VARIANT.PLASMA,
    dashLength: 7.2, width: 2.6, intensity: 2.6, pixelFloor: 14,
    ribbonProfile: RIBBON_PROFILE.BRAID,
  },
  shield: { life: 0.28, haze: 0.8 },
  hull: { scorchLife: 5.5, sparkScale: 1.35 },
});

const AUTOCANNON = weaponRecipe({
  family: 'kinetic', variant: 'autocannon',
  muzzle: {
    life: 0.08, width: 1.2, height: 1.8, bore: true, boreLife: 0.14,
    haze: 0.12,
    casings: true,
    lightPeak: 2.4, lightDistance: 12,
    coreColor: '#ffffff', accentColor: '#ffcc88', lightColor: '#ffaa66',
  },
  flight: {
    boltVariant: BOLT_VARIANT.KINETIC,
    dashLength: 9.5, width: 0.95, intensity: 2.6, pixelFloor: 11,
    ribbonProfile: RIBBON_PROFILE.CORD,
  },
  shield: { life: 0.12, haze: 0.2 },
  hull: { scorchLife: 5.0, sparkScale: 1.15 },
});

const FLAK = weaponRecipe({
  family: 'kinetic', variant: 'flak',
  muzzle: {
    life: 0.07, width: 1.0, height: 1.6, bore: true, boreLife: 0.12,
    haze: 0.1, lightPeak: 1.8, lightDistance: 10,
    coreColor: '#fff4d2', accentColor: '#ff8a3c', lightColor: '#ffaa66',
  },
  flight: {
    boltVariant: BOLT_VARIANT.FLAK,
    dashLength: 5.2, width: 0.62, intensity: 2.0, pixelFloor: 8,
    ribbonProfile: RIBBON_PROFILE.CORD,
  },
  shield: { contact: false, surface: false, life: 0.2, haze: 0.4 },
  hull: { scorch: false, scorchLife: 0, surface: false, sparkScale: 1.6 },
});

const RAIL = weaponRecipe({
  family: 'rail', variant: 'railgun',
  muzzle: {
    life: 0.09, width: 1.1, height: 4.6, bore: true, boreLife: 0.22,
    haze: 0.2, lightPeak: 4.6, lightDistance: 22,
    coreColor: '#f4fbff', accentColor: '#9edcff', lightColor: '#d8f0ff',
  },
  flight: {
    boltVariant: BOLT_VARIANT.RAIL,
    dashLength: 24, width: 0.7, intensity: 1.85, pixelFloor: 8,
    ribbonProfile: RIBBON_PROFILE.CORD,
  },
  shield: { life: 0.12, haze: 0.3 },
  hull: { scorchLife: 3.6, sparkScale: 0.7 },
});

const SIEGE = weaponRecipe({
  family: 'rail', variant: 'siege-lance',
  muzzle: {
    ...RAIL.muzzle,
    width: 1.6, height: 6.2,
    lightPeak: 6.0, lightDistance: 26,
    coreColor: '#9ec9ec', accentColor: '#dd9250', lightColor: '#d5a071',
  },
  flight: {
    ...RAIL.flight,
    boltVariant: BOLT_VARIANT.SIEGE,
    dashLength: 18, width: 4.1, pixelFloor: 15, intensity: 1.65,
    ribbonProfile: RIBBON_PROFILE.FILAMENT,
  },
  shield: RAIL.shield,
  hull: { ...RAIL.hull, scorchLife: 6.0, sparkScale: 1.1 },
});

const EMP = weaponRecipe({
  family: 'emp', variant: 'disruptor',
  muzzle: {
    life: 0.14, width: 1.8, height: 2.2, bore: true, boreLife: 0.24,
    haze: 0.3, lightPeak: 3.4, lightDistance: 14,
    coreColor: '#f2ffff', accentColor: '#668cff', lightColor: '#88aaff',
  },
  flight: {
    boltVariant: BOLT_VARIANT.EMP,
    dashLength: 8.4, width: 2.6, intensity: 1.65, pixelFloor: 15,
    ribbonProfile: RIBBON_PROFILE.FORK,
  },
  shield: { life: 0.22, haze: 0.45 },
  hull: { scorch: false, scorchLife: 0, sparkScale: 1.0 },
});

const CONCUSSION = weaponRecipe({
  family: 'concussion', variant: 'concussion-slug',
  muzzle: {
    life: 0.14, width: 1.8, height: 1.6, bore: true, boreLife: 0.18,
    haze: 0.22, lightPeak: 3.6, lightDistance: 18,
    coreColor: '#fff0d0', accentColor: '#c98a4a', lightColor: '#ffb35c',
  },
  flight: {
    boltVariant: BOLT_VARIANT.CONCUSSION,
    dashLength: 4.8, width: 2.2, intensity: 1.35, pixelFloor: 14,
    ribbonProfile: RIBBON_PROFILE.CORD,
  },
  shield: { life: 0.2, haze: 0.5 },
  hull: { scorchLife: 6.0, sparkScale: 1.5 },
});

const MISSILE = weaponRecipe({
  family: 'missile', variant: 'missile',
  muzzle: {
    life: 0.16, width: 2.0, height: 2.2, bore: false, boreLife: 0,
    haze: 0.35, lightPeak: 3.4, lightDistance: 14,
    coreColor: '#fff0d0', accentColor: '#ff8844', lightColor: '#ffb35c',
  },
  flight: {
    boltVariant: BOLT_VARIANT.MOTOR, motor: true,
    dashLength: 8, width: 2.1, intensity: 1.55, pixelFloor: 8,
    ribbonProfile: RIBBON_PROFILE.SHEET,
  },
  shield: { life: 0.28, haze: 0.7 },
  hull: { scorchLife: 6.5, sparkScale: 1.8 },
});

const TORPEDO = weaponRecipe({
  ...MISSILE, variant: 'torpedo',
  muzzle: {
    ...MISSILE.muzzle,
    width: 2.4, height: 2.6,
    lightPeak: 4.8, lightDistance: 18,
  },
  flight: {
    ...MISSILE.flight,
    boltVariant: BOLT_VARIANT.HEAVY_MOTOR,
    dashLength: 13, width: 3.2, pixelFloor: 12,
  },
  hull: { ...MISSILE.hull, scorchLife: 8.0, sparkScale: 2.2 },
});

const BEAM = weaponRecipe({
  family: 'beam', variant: 'continuous-beam',
  muzzle: {
    life: 0.08, width: 1.3, height: 2.0, bore: true, boreLife: 0.18,
    haze: 0.25, lightPeak: 2.2, lightDistance: 12,
    coreColor: '#d8f0ff', accentColor: '#66ccff', lightColor: '#88ddff',
  },
  flight: {
    boltVariant: BOLT_VARIANT.PULSE,
    dashLength: 0, width: 0, intensity: 0, pixelFloor: 8,
    ribbonProfile: RIBBON_PROFILE.FILAMENT,
  },
  shield: { surface: false, life: 0.08, haze: 0.35 },
  hull: { scorchLife: 2.4, surface: false, sparks: false, sparkScale: 0.4 },
});

const DISC_RAY = weaponRecipe({
  ...BEAM, variant: 'saucer-ray',
  muzzle: {
    ...BEAM.muzzle,
    width: 2.8, height: 0.65,
    lightPeak: 3.5, lightDistance: 22, haze: 0,
  },
  flight: {
    ...BEAM.flight,
    pixelFloor: 12,
  },
  hull: { ...BEAM.hull, sparks: true, sparkScale: 0.8 },
});

// Each shot pulls two separated conductors behind a spinning edge.
const DISC_BOLT = weaponRecipe({
  ...THERMAL, variant: 'saucer-bolt',
  muzzle: {
    ...THERMAL.muzzle,
    width: 3.6, height: 1.1,
    lightPeak: 4, lightDistance: 24,
    bore: false,
    haze: 0,
  },
  flight: {
    ...THERMAL.flight,
    boltVariant: BOLT_VARIANT.DISC,
    dashLength: 6.4, width: 5.2, intensity: 3, pixelFloor: 26,
    ribbonProfile: RIBBON_PROFILE.FORK,
  },
});

const INCINERATOR = weaponRecipe({
  ...BEAM, variant: 'incinerator-beam',
  muzzle: {
    ...BEAM.muzzle,
    width: 1.5,
    lightPeak: 3.6, lightDistance: 16,
  },
  flight: { ...BEAM.flight },
  hull: { ...BEAM.hull, scorchLife: 5.5, sparks: true, sparkScale: 1.4 },
});

const MINE = weaponRecipe({
  family: 'mine', variant: 'vector-mine',
  muzzle: {
    life: .16, width: 1.6, height: 1.2, bore: false, boreLife: 0,
    haze: 0, lightPeak: 0, lightDistance: 8,
    coreColor: '#cfe8ff', accentColor: '#5aa0ff', lightColor: '#88bbff',
  },
  flight: {
    boltVariant: BOLT_VARIANT.KINETIC,
    dashLength: 0, width: 0, intensity: 0, pixelFloor: 0,
    ribbonProfile: RIBBON_PROFILE.SHEET,
  },
  shield: { contact: false, life: 0.28, haze: 0.9 },
  hull: { scorch: false, scorchLife: 0, sparkScale: 1.4 },
});

// Provenance pictures. Each tuple (flight, muzzle, contact) is a different silhouette from the
// DPS guns and from the other rows here. A missing entry falls through to the autocannon.
const FILAMENT = weaponRecipe({
  family: 'web', variant: 'filament',
  muzzle: {
    life: 0.16, width: 0.48, height: 3.6, bore: true, boreLife: 0.2,
    haze: 0.08, lightPeak: 1.4, lightDistance: 9,
  },
  flight: {
    boltVariant: BOLT_VARIANT.KINETIC,
    dashLength: 14.2, width: 0.38, intensity: 1.4, pixelFloor: 8,
    ribbonProfile: RIBBON_PROFILE.FILAMENT,
  },
  shield: { surface: false, life: 0.2, haze: 0.15 },
  hull: { scorchLife: 1.15, surface: false, sparks: false, sparkScale: 0.3 },
});

const FIELD_RING = weaponRecipe({
  family: 'gravitic', variant: 'field-ring',
  muzzle: {
    life: 0.2, width: 2.85, height: 0.62, bore: false, boreLife: 0.1,
    haze: 0.2, lightPeak: 1.8, lightDistance: 11,
  },
  flight: {
    boltVariant: BOLT_VARIANT.EMP,
    dashLength: 9.4, width: 4.6, intensity: 1.2, pixelFloor: 10,
    ribbonProfile: RIBBON_PROFILE.FORK,
  },
  shield: { life: 0.22, haze: 0.4 },
  hull: { scorchLife: 0.82, surface: false, sparks: false, sparkScale: 0.2 },
});

const FILAMENT_LATCH = weaponRecipe({
  family: 'latch', variant: 'filament-latch',
  muzzle: {
    life: 0.18, width: 1.08, height: 1.32, bore: true, boreLife: 0.16,
    haze: 0.16, lightPeak: 2.1, lightDistance: 10,
  },
  flight: {
    boltVariant: BOLT_VARIANT.CONCUSSION,
    dashLength: 6.15, width: 1.48, intensity: 1.5, pixelFloor: 9,
    ribbonProfile: RIBBON_PROFILE.SHEET,
  },
  shield: { life: 0.18, haze: 0.25 },
  hull: { scorchLife: 2.05, sparks: false, sparkScale: 0.4 },
});

const WELL_COLLAR = weaponRecipe({
  family: 'well', variant: 'well-collar',
  muzzle: {
    life: 0.4, width: 0.4, height: 0.2, bore: false, boreLife: 0,
    haze: 0, lightPeak: 0.6, lightDistance: 8,
  },
  flight: {
    boltVariant: BOLT_VARIANT.KINETIC,
    dashLength: 0, width: 0, intensity: 0, pixelFloor: 0,
    ribbonProfile: RIBBON_PROFILE.SHEET,
  },
  shield: { surface: false, life: 0.4, haze: 0.2 },
  hull: { scorch: false, scorchLife: 1.1, surface: false, sparks: false, sparkScale: 0 },
});

const WEDGE = weaponRecipe({
  family: 'ram', variant: 'wedge',
  muzzle: {
    life: 0.1, width: 2.2, height: 0.78, bore: true, boreLife: 0.12,
    haze: 0.1, lightPeak: 2.2, lightDistance: 12,
  },
  flight: {
    boltVariant: BOLT_VARIANT.KINETIC,
    dashLength: 6.8, width: 3.35, intensity: 2.2, pixelFloor: 11,
    ribbonProfile: RIBBON_PROFILE.CORD,
  },
  shield: { life: 0.1, haze: 0.18 },
  hull: { scorchLife: 1.55, sparkScale: 0.7 },
});

const STICKY_CHARGE = weaponRecipe({
  family: 'sticky', variant: 'sticky-charge',
  muzzle: {
    life: 0.22, width: 1.72, height: 1.42, bore: true, boreLife: 0.2,
    haze: 0.3, lightPeak: 2.6, lightDistance: 12,
  },
  flight: {
    boltVariant: BOLT_VARIANT.CHARGE,
    dashLength: 5.35, width: 2.05, intensity: 1.7, pixelFloor: 10,
    ribbonProfile: RIBBON_PROFILE.SHEET,
  },
  shield: { life: 0.24, haze: 0.35 },
  hull: { scorchLife: 3.55, sparkScale: 0.6 },
});

const PRIMER_ARC = weaponRecipe({
  family: 'primer', variant: 'primer-arc',
  muzzle: {
    life: 0.12, width: 0.88, height: 2.9, bore: true, boreLife: 0.18,
    haze: 0.22, lightPeak: 2.4, lightDistance: 13,
  },
  flight: {
    boltVariant: BOLT_VARIANT.EMP,
    dashLength: 11.4, width: 1.12, intensity: 1.8, pixelFloor: 12,
    ribbonProfile: RIBBON_PROFILE.FORK,
  },
  shield: { surface: false, life: 0.14, haze: 0.3 },
  hull: { scorchLife: 0.48, surface: false, sparks: false, sparkScale: 0.25 },
});

const COOKER_SEAM = weaponRecipe({
  family: 'cooker', variant: 'cooker-seam',
  muzzle: {
    life: 0.2, width: 1.92, height: 0.55, bore: true, boreLife: 0.3,
    haze: 0.4, lightPeak: 2.8, lightDistance: 14,
  },
  flight: {
    boltVariant: BOLT_VARIANT.PLASMA,
    dashLength: 2.2, width: 1.65, intensity: 1.9, pixelFloor: 8,
    ribbonProfile: RIBBON_PROFILE.FILAMENT,
  },
  shield: { life: 0.2, haze: 0.25 },
  hull: { scorchLife: 3.25, sparks: false, sparkScale: 0.35 },
});

const DRIVER_SLUG = weaponRecipe({
  family: 'driver', variant: 'driver-slug',
  muzzle: {
    life: 0.09, width: 0.66, height: 1.12, bore: true, boreLife: 0.14,
    haze: 0.08,
    casings: true,
    lightPeak: 2.0, lightDistance: 11,
  },
  flight: {
    boltVariant: BOLT_VARIANT.RAIL,
    dashLength: 10.8, width: 1.72, intensity: 2.4, pixelFloor: 12,
    ribbonProfile: RIBBON_PROFILE.CORD,
  },
  shield: { life: 0.11, haze: 0.16 },
  hull: { scorchLife: 4.75, sparkScale: 1.1 },
});

const RICOCHET_DISC = weaponRecipe({
  family: 'disc', variant: 'ricochet-disc',
  muzzle: {
    life: 0.1, width: 1.45, height: 0.9, bore: true, boreLife: 0.14,
    haze: 0.14, lightPeak: 2.2, lightDistance: 12,
  },
  flight: {
    boltVariant: BOLT_VARIANT.DISC,
    dashLength: 5.9, width: 2.2, intensity: 2.1, pixelFloor: 12,
    ribbonProfile: RIBBON_PROFILE.FILAMENT,
  },
  shield: { life: 0.15, haze: 0.22 },
  hull: { scorchLife: 1.85, sparkScale: 1.05 },
});

const RETURN_GLAIVE = weaponRecipe({
  family: 'glaive', variant: 'return-glaive',
  muzzle: {
    life: 0.13, width: 1.65, height: 1.15, bore: true, boreLife: 0.18,
    haze: 0.2, lightPeak: 2.5, lightDistance: 13,
  },
  flight: {
    boltVariant: BOLT_VARIANT.GLAIVE,
    dashLength: 7.4, width: 2.8, intensity: 2.3, pixelFloor: 13,
    ribbonProfile: RIBBON_PROFILE.FILAMENT,
  },
  shield: { life: 0.18, haze: 0.3 },
  hull: { scorchLife: 2.15, sparkScale: 1.15 },
});

const SINGULARITY_MORTAR = weaponRecipe({
  family: 'mortar', variant: 'singularity-mortar',
  muzzle: {
    life: 0.2, width: 2.15, height: 1.75, bore: true, boreLife: 0.24,
    haze: 0.44, lightPeak: 3.6, lightDistance: 17,
  },
  flight: {
    boltVariant: BOLT_VARIANT.MORTAR,
    dashLength: 6.4, width: 2.4, intensity: 2.0, pixelFloor: 13,
    ribbonProfile: RIBBON_PROFILE.BRAID,
  },
  shield: { life: 0.3, haze: 0.65 },
  hull: { scorchLife: 5.2, sparkScale: 1.4 },
});

const DEBRIS_ORBIT = weaponRecipe({
  family: 'orbit', variant: 'debris-orbit',
  muzzle: {
    life: 0.14, width: 1.55, height: 1.25, bore: false, boreLife: 0.12,
    haze: 0.18, lightPeak: 2.0, lightDistance: 12,
  },
  flight: {
    boltVariant: BOLT_VARIANT.CONCUSSION,
    dashLength: 5.5, width: 2.15, intensity: 1.55, pixelFloor: 12,
    ribbonProfile: RIBBON_PROFILE.CORD,
  },
  shield: { life: 0.18, haze: 0.3 },
  hull: { scorchLife: 2.9, sparkScale: 0.95 },
});

const FLAME_FAN = weaponRecipe({
  family: 'flame', variant: 'flame-fan',
  muzzle: {
    life: 0.18, width: 2.65, height: 1.45, bore: true, boreLife: 0.28,
    haze: 0.9, lightPeak: 3.1, lightDistance: 15,
  },
  flight: {
    boltVariant: BOLT_VARIANT.PLASMA,
    dashLength: 9.2, width: 3.6, intensity: 2.4, pixelFloor: 14,
    ribbonProfile: RIBBON_PROFILE.BRAID,
  },
  shield: { life: 0.24, haze: 0.72 },
  hull: { scorchLife: 4.9, sparkScale: 1.1 },
});

const BANK_STREAM = weaponRecipe({
  family: 'stream', variant: 'bank-stream',
  muzzle: {
    // A flash per round, gone before the next one: it strobes.
    life: 0.05, width: 1.7, height: 5.2, bore: true, boreLife: 0.11,
    haze: 0.1, lightPeak: 3.4, lightDistance: 16,
  },
  flight: {
    boltVariant: BOLT_VARIANT.KINETIC,
    // Rounds fly 25 WU apart at full rate. The bolt fills most of the gap, so the eye joins them up.
    dashLength: 21, width: 1.25, intensity: 3.4, pixelFloor: 10,
    ribbonProfile: RIBBON_PROFILE.FILAMENT,
  },
  shield: { life: 0.1, haze: 0.18 },
  hull: { scorchLife: 2.65, sparkScale: 0.85 },
});

const TUMBLER_BOLT = weaponRecipe({
  family: 'tumbler', variant: 'tumbler-bolt',
  muzzle: {
    life: 0.15, width: 1.75, height: 1.95, bore: true, boreLife: 0.22,
    haze: 0.34, lightPeak: 3.0, lightDistance: 15,
  },
  flight: {
    boltVariant: BOLT_VARIANT.TUMBLER,
    dashLength: 7.4, width: 2.55, intensity: 1.9, pixelFloor: 14,
    ribbonProfile: RIBBON_PROFILE.FORK,
  },
  shield: { life: 0.22, haze: 0.42 },
  hull: { scorchLife: 3.1, sparkScale: 1.1 },
});

const RECIPES_BY_VARIANT = Object.freeze(Object.fromEntries([
  PULSE, THERMAL, AUTOCANNON, FLAK, RAIL, SIEGE,
  EMP, CONCUSSION, MISSILE, TORPEDO, BEAM, INCINERATOR, DISC_RAY, DISC_BOLT,
  MINE, FILAMENT, FIELD_RING, FILAMENT_LATCH, WELL_COLLAR, WEDGE,
  STICKY_CHARGE, PRIMER_ARC, COOKER_SEAM, DRIVER_SLUG, RICOCHET_DISC, RETURN_GLAIVE,
  SINGULARITY_MORTAR, DEBRIS_ORBIT, FLAME_FAN, BANK_STREAM, TUMBLER_BOLT,
].map(recipe => [recipe.variant, recipe])));

// One authored scale register for the whole arsenal. The base recipes own physical shape
// and timing; this table makes every family read at the chase camera without collapsing
// them into one size. Values are multipliers on the authored fields, never new hazards.
const WEAPON_ART_SCALE = Object.freeze({
  'pulse-bolt': { pixel: 2.30, dash: 1.30, width: 1.30, intensity: 1.20, ribbon: 1.35, linger: 1.40, muzzle: 1.20 },
  'thermal-bolt': { pixel: 2.20, dash: 1.30, width: 1.25, intensity: 1.15, ribbon: 1.35, linger: 1.30, muzzle: 1.30 },
  autocannon: { pixel: 1.20, dash: 1.15, width: 1.15, intensity: 1.10, ribbon: 1.20, linger: 1.20, muzzle: 1.15 },
  flak: { pixel: 1.35, dash: 1.20, width: 1.20, intensity: 1.10, ribbon: 1.20, muzzle: 1.15 },
  railgun: { pixel: 2.00, dash: 1.20, width: 1.12, intensity: 1.20, ribbon: 1.40, muzzle: 1.30 },
  'siege-lance': { pixel: 2.00, dash: 1.25, width: 1.35, intensity: 1.20, ribbon: 1.30, muzzle: 1.35 },
  disruptor: { pixel: 2.10, dash: 1.25, width: 1.30, intensity: 1.20, ribbon: 1.30, linger: 1.30, muzzle: 1.25 },
  'concussion-slug': { pixel: 2.30, dash: 1.50, width: 1.45, intensity: 1.25, ribbon: 1.30, muzzle: 1.25 },
  missile: { pixel: 1.80, dash: 1.30, width: 1.20, intensity: 1.15, ribbon: 1.30, linger: 1.20, muzzle: 1.20 },
  torpedo: { pixel: 2.00, dash: 1.25, width: 1.25, intensity: 1.20, ribbon: 1.30, linger: 1.20, muzzle: 1.30 },
  'continuous-beam': { pixel: 1.30, muzzle: 1.20 },
  'incinerator-beam': { pixel: 1.30, muzzle: 1.20 },
  filament: { pixel: 1.40, dash: 1.15, width: 1.20, intensity: 1.10, ribbon: 1.20, muzzle: 1.15 },
  'field-ring': { pixel: 1.80, dash: 1.30, width: 1.30, intensity: 1.15, ribbon: 1.30, muzzle: 1.20 },
  'filament-latch': { pixel: 1.70, dash: 1.20, width: 1.25, intensity: 1.15, ribbon: 1.20, muzzle: 1.15 },
  'well-collar': { muzzle: 1.20 },
  wedge: { pixel: 1.80, dash: 1.25, width: 1.30, intensity: 1.15, ribbon: 1.30, muzzle: 1.20 },
  'sticky-charge': { pixel: 1.60, dash: 1.25, width: 1.25, intensity: 1.15, ribbon: 1.20, muzzle: 1.20 },
  'primer-arc': { pixel: 1.50, dash: 1.20, width: 1.20, intensity: 1.15, ribbon: 1.20, muzzle: 1.15 },
  'cooker-seam': { pixel: 1.80, dash: 1.30, width: 1.25, intensity: 1.15, ribbon: 1.25, muzzle: 1.25 },
  'driver-slug': { pixel: 1.30, dash: 1.15, width: 1.20, intensity: 1.15, ribbon: 1.20, muzzle: 1.15 },
  'vector-mine': { muzzle: 1.20 },
  'ricochet-disc': { pixel: 1.65, dash: 1.20, width: 1.25, intensity: 1.15, ribbon: 1.25, muzzle: 1.15 },
  'return-glaive': { pixel: 1.75, dash: 1.25, width: 1.30, intensity: 1.15, ribbon: 1.25, muzzle: 1.20 },
  'singularity-mortar': { pixel: 1.90, dash: 1.25, width: 1.25, intensity: 1.15, ribbon: 1.30, muzzle: 1.25 },
  'debris-orbit': { pixel: 1.55, dash: 1.20, width: 1.20, intensity: 1.10, ribbon: 1.20, muzzle: 1.15 },
  'flame-fan': { pixel: 2.00, dash: 1.25, width: 1.30, intensity: 1.15, ribbon: 1.35, linger: 1.25, muzzle: 1.25 },
  'bank-stream': { pixel: 1.40, dash: 1.20, width: 1.15, intensity: 1.15, ribbon: 1.20, muzzle: 1.15 },
  'tumbler-bolt': { pixel: 1.85, dash: 1.25, width: 1.25, intensity: 1.15, ribbon: 1.25, muzzle: 1.20 },
});

function scaleNumber(value, multiplier, fallback = 0) {
  const number = Number.isFinite(value) ? value : fallback;
  return number * multiplier;
}

function scaledRecipe(recipe, art) {
  // Hue family is resolved once here, when the cached art recipe is built: pulse / heavy / beam
  // or null (no hue family data — `flightColorsForEntity` falls back to the base faction hue).
  const weaponHueFamily = boltWeaponHueFamily(recipe);
  if (!art) return Object.freeze({ ...recipe, weaponHueFamily });
  const flight = { ...recipe.flight };
  const muzzle = { ...recipe.muzzle };
  const hull = { ...recipe.hull };
  if (Number.isFinite(art.pixel)) flight.pixelFloor = Math.round(scaleNumber(flight.pixelFloor, art.pixel));
  if (Number.isFinite(art.dash)) flight.dashLength = scaleNumber(flight.dashLength, art.dash);
  if (Number.isFinite(art.width)) flight.width = scaleNumber(flight.width, art.width);
  if (Number.isFinite(art.intensity)) flight.intensity = scaleNumber(flight.intensity, art.intensity);
  if (Number.isFinite(art.ribbon)) flight.ribbonWidth = scaleNumber(flight.ribbonWidth, art.ribbon);
  if (Number.isFinite(art.linger)) flight.ribbonLinger = scaleNumber(flight.ribbonLinger, art.linger);
  if (Number.isFinite(art.muzzle)) {
    muzzle.width = scaleNumber(muzzle.width, art.muzzle);
    muzzle.height = scaleNumber(muzzle.height, art.muzzle);
    muzzle.life = scaleNumber(muzzle.life, 1 + (art.muzzle - 1) * 0.35);
  }
  if (Number.isFinite(art.impact)) hull.sparkScale = scaleNumber(hull.sparkScale, art.impact);
  return Object.freeze({
    ...recipe,
    weaponHueFamily,
    muzzle: Object.freeze(muzzle),
    flight: Object.freeze(flight),
    hull: Object.freeze(hull),
  });
}

const weaponDrawRecipes = WEAPON_DRAW_VARIANTS.map(variant =>
  scaledRecipe(RECIPES_BY_VARIANT[variant], WEAPON_ART_SCALE[variant]));
const fallback = weaponDrawRecipes[WEAPON_DRAW_VARIANTS.indexOf('autocannon')];
const plainBolt = Object.freeze({ ...fallback, trail: null, flight: Object.freeze({
  ...fallback.flight, ribbon: false, ribbonWidth: 0, ribbonLinger: 0,
}) });

// Delivery belongs to the fitted identity. Several different attacks share a wire picture.
const equipped = new Map();
for (const def of SHIPPED_WEAPONS) {
  const identity = WEAPON_IDENTITIES[def.id];
  const key = weaponDrawKey(identity.id);
  const recipe = weaponDrawRecipe(key);
  const contact = identity.delivery === 'contact';
  equipped.set(identity.id, Object.freeze({
    primitive: def.emergentPrimitive ?? null,
    coneRange: def.coneHalfAngleDeg ? def.range : 0,
    halfAngle: (def.coneHalfAngleDeg || 0) * Math.PI / 180,
    ...recipe, delivery: identity.delivery, drawKey: key,
    muzzle: contact ? Object.freeze({ ...recipe.muzzle, surface: false }) : recipe.muzzle,
    flight: contact ? Object.freeze({ ...recipe.flight, mode: 'none', ribbon: false }) : recipe.flight,
  }));
}

export function resolveWeaponRecipe(weaponId, weaponData = null) {
  const id = weaponId || weaponData?.weaponId;
  return equipped.get(id) ?? weaponDrawRecipe(weaponDrawKey(id, weaponData));
}

export function weaponDrawRecipe(key) {
  return key === PLAIN_BOLT_KEY ? plainBolt : weaponDrawRecipes[key - 1];
}

export function recipeUsesRibbonWake(recipe) {
  return !!(recipe && recipe.flight && recipe.flight.ribbon);
}

export function recipeUsesSweptMuzzle(recipe) {
  return !!(recipe && recipe.muzzle && recipe.muzzle.surface);
}

export function listWeaponRecipes() {
  return RECIPES_BY_VARIANT;
}

// Bolt hue is the player's read of who is shooting AND which weapon family is firing. Shape,
// timing and trail identity stay per weapon; every flight colour is the one rule in
// `boltHue.js`: the faction family (warm = hostile teams, cool = player, allies and neutral)
// crossed with the recipe's weapon hue family resolved once in `scaledRecipe` (pulse / heavy /
// beam bolts keep distinct colours in flight). A recipe without hue family data — including
// the autocannon fallback `resolveWeaponRecipe` returns for an unknown weapon — falls back to
// the base faction hue: the warm row for hostile teams. Forged hero forms keep their
// mechanical traits and their own shapes, not a per-weapon tint.
export function flightColorsForEntity(recipe, entity, out = null) {
  const target = out || {};
  const weaponHueFamily = recipe
    ? (recipe.weaponHueFamily ?? boltWeaponHueFamily(recipe))
    : null;
  const hue = boltHueForWeapon(weaponHueFamily, entity && entity.team);
  target.core = hue.core;
  target.sheath = hue.sheath;
  return target;
}
