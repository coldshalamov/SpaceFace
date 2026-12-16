import { FIELD_LIFECYCLES } from './effectLifecycle.js';
/**
 * Force language = WHAT acts. causalVfxGrammar = HOW the contact happened.
 * Neither owns simulation. Do not infer a force from a color, or turn unknown effects into wells.
 * Geometry, motion and phase are the primary channels; color is redundant reinforcement.
 */
const freeze = (value) => {
  if (value && typeof value === 'object') {
    Object.freeze(value);
    for (const child of Object.values(value)) freeze(child);
  }
  return value;
};

/**
 * Authored material per STRUCTURAL MEMBER, shared by every field recipe so a family's hardware and
 * its working surface cannot drift apart. These are art-direction constants, not physics:
 *   flex — how much of the family's sustained deformation this member receives (0 = rigid hardware)
 *   ribs — machined rib count across the strip; 0 is a smooth membrane. Filtered in the shader,
 *          so this buys readable internal structure, never high-frequency noise.
 *   heat — 0 = cool machined structure, 1 = hot working surface. Separates the built object from
 *          the force it is carrying by material rather than by brightness.
 * The neutral member ("plain") reproduces the pre-2026-09-20 surface exactly; weapon-source
 * descriptors never reach this table and are unaffected.
 */
export const SURFACE_MATERIALS = freeze({
  plain: { flex: 1, ribs: 0, heat: 1 },
  truth: { flex: 0, ribs: 0, heat: 0.70 }, // the authoritative footprint line: measured, not lit
  frame: { flex: 0.18, ribs: 9, heat: 0.44 }, // collars, crowns, aperture throats
  spar: { flex: 0.34, ribs: 7, heat: 0.52 }, // splayed structural ribs and end caps
  membrane: { flex: 1.22, ribs: 5, heat: 1 }, // the surface that actually carries the force
  filament: { flex: 1.40, ribs: 0, heat: 1 }, // thin inner threads
  plate: { flex: 0.90, ribs: 5, heat: 0.62 }, // Seed's machined force plates
  edge: { flex: 0.55, ribs: 0, heat: 1 }, // hot working and warning edges
});

export const FORCE_FAMILIES = freeze({
  kinetic: { name: 'Machined impulse', silhouette: 'fractured axial wedges', motion: 'ballistic; abrupt ignition, fast cooling', material: 'hot cut metal, brass, soot', never: 'orbiting magic, soft source spheres' },
  propulsion: { name: 'Driven plasma', silhouette: 'open throat, separated swept sheets', motion: 'continuous nozzle-to-wake convection', material: 'white-hot folds, blue cooling edges, dark channels', never: 'isotropic bulbs; flight-history attached to current heading' },
  metric: { name: 'Metric stress', silhouette: 'folded caustics around empty space', motion: 'inward curvature / outward pressure / directional transport', material: 'cool tension folds; warm compression crests', never: 'identical dotted circles; suction on a Seed' },
  coherent: { name: 'Coherent energy', silhouette: 'collimated blade and split aperture', motion: 'phase-aligned axial packets', material: 'clean cyan ceramic-white edge; narrow afterimage', never: 'brass shells or combustion smoke for a laser' },
  induction: { name: 'Induced current', silhouette: 'forked conductors and interrupted circuit paths', motion: 'branch, bridge, extinguish', material: 'blue-violet charge with brief white junctions', never: 'a gravity spiral recolored purple' },
  reactive: { name: 'Reactive matter', silhouette: 'lobed sheets, wet bridges, deposited residue', motion: 'advect, adhere, spread, consume', material: 'opaque chemical body; emissive reaction boundary', never: 'a translucent neon shock ring standing in for goo' },
});

export const FIELD_SIGNATURES = freeze({
  seed: { lifecycle: FIELD_LIFECYCLES.seed, family: 'metric', name: 'Seed / frame lock', shape: 'unequal open anchor roots with late cross-load bridges', motion: 'staggered jaw engagement → independent ratchets → separate, unload and cool', mode: 'constraint', color: 0x54e5ed, accent: 0xffc36c, surfaces: 0 },
  well: { lifecycle: FIELD_LIFECYCLES.well, family: 'metric', name: 'Well', shape: 'unequal inward channels around an empty throat', motion: 'outer intake arrives → differential shear and mature counterflow → supply stops and remaining material drains', mode: 'inward', color: 0x58bdff, accent: 0xb9a2ff,
    // Pull is drawn by the VFX kit (vfx/kit/powerFx.js); no folded surfaces of its own.
    surfaces: 0 },
  repulsor: { lifecycle: FIELD_LIFECYCLES.repulsor, family: 'metric', name: 'Repulsor', shape: 'separated bowed pressure crests and splayed ribs', motion: 'fronts arrive independently → outward crests buckle at contacts → coast, peel and cool', mode: 'outward', color: 0xffb766, accent: 0xffe1a4,
    // Shove's repulsor is drawn by the VFX kit (vfx/kit/powerFx.js): no folded surfaces of its own.
    // Hull-burst saucers that borrow this recipe still draw 23.
    surfaces: 0, burstSurfaces: 23 },
  cone: { lifecycle: FIELD_LIFECYCLES.cone, family: 'metric', name: 'Cone', shape: 'diverging banks with bowed transverse fronts', motion: 'source-to-tip arrival → unequal forward transport and countercurrents → cutoff overtakes remaining material', mode: 'forward', color: 0x54e5ed, accent: 0xb7f5ff, surfaces: 0 },
  sheet: { lifecycle: FIELD_LIFECYCLES.sheet, family: 'metric', name: 'Skim', shape: 'parallel intake banks and inward-facing scoops', motion: 'staggered intake → unequal strokes and delayed return eddies → shed downstream and dissipate', mode: 'collect', color: 0x79f0c8, accent: 0xd9ffe0, surfaces: 2 * (2 + 8) + 2 + 11 },
});

export function fieldSignature(kind) {
  return Object.hasOwn(FIELD_SIGNATURES, kind) ? FIELD_SIGNATURES[kind] : null;
}

/** Classification of existing production recipes, NOT replacement projectile tuning. */
export const WEAPON_SIGNATURES = freeze({
  'pulse-bolt': { family: 'coherent', source: 'split-aperture', beat: 'short aperture bloom, collimated packet' },
  'thermal-bolt': { family: 'propulsion', source: 'thermal-lobes', beat: 'dense hot extrusion and cooling trail' },
  autocannon: { family: 'kinetic', source: 'machined-burst', beat: 'axial blast; asymmetric vents; brass recoil' },
  flak: { family: 'kinetic', source: 'machined-burst', beat: 'wide fractured blast; delayed hard fragments' },
  railgun: { family: 'kinetic', source: 'rail-shear', beat: 'thin axial cut and opposed rail vents' },
  'siege-lance': { family: 'coherent', source: 'split-aperture', beat: 'sustained narrow aperture, long axial burn' },
  disruptor: { family: 'induction', source: 'circuit-fork', beat: 'branching discharge, segmented aftermath' },
  'concussion-slug': { family: 'kinetic', source: 'machined-burst', beat: 'short hard source kick, heavy pressure contact' },
  missile: { family: 'propulsion', source: 'staged-launch', beat: 'eject → ignite → accelerate' },
  torpedo: { family: 'propulsion', source: 'heavy-launch', beat: 'heavy eject → delayed ignition' },
  'continuous-beam': { family: 'coherent', source: 'latched-aperture', beat: 'latched aperture and continuous contact' },
  'incinerator-beam': { family: 'coherent', source: 'twin-nose-locked', beat: 'two nose-locked apertures hold one axial cut; their thermal edges run together' },
  'vector-mine': { family: 'metric', source: 'shaped-deploy', beat: 'deploy → arm → shaped impulse' },
  filament: { family: 'coherent', source: 'filament-spool', beat: 'two unequal guide jaws draw a thread through the spool' },
  'field-ring': { family: 'metric', source: 'metric-tag', beat: 'offset pressure jaws converge, stamp a travelling gravity collar and unload' },
  'filament-latch': { family: 'metric', source: 'frame-latch', beat: 'opposed hooks reach, close on the frame and recoil independently' },
  'well-collar': { family: 'metric', source: 'well-inlet', beat: 'deployed collar opens inward; retained well owns sustained intake' },
  wedge: { family: 'kinetic', source: 'ram-wedge', beat: 'two short broad compression cheeks kick back behind a hard wedge' },
  'sticky-charge': { family: 'reactive', source: 'adhesive-eject', beat: 'split wet tongues stretch from the seat, neck and separate behind the canister' },
  'primer-arc': { family: 'induction', source: 'primer-bridge', beat: 'opposed electrodes bridge a single junction then send a fork forward' },
  'cooker-seam': { family: 'propulsion', source: 'thermal-seam', beat: 'a broad hot slit extrudes unequal shearing folds along the cutting seam' },
  'driver-slug': { family: 'kinetic', source: 'driver-piston', beat: 'a recoiling carrier drives one solid axial punch between opposed guide rails' },
  'ricochet-disc': { family: 'kinetic', source: 'rail-shear', beat: 'tangential guide rails spin and eject a hard ricochet disc' },
  'return-glaive': { family: 'coherent', source: 'split-aperture', beat: 'split launch arms fling a curved returning blade' },
  'singularity-mortar': { family: 'metric', source: 'well-inlet', beat: 'metric throat lobs a collapsing mortar shell' },
  'debris-orbit': { family: 'metric', source: 'shaped-deploy', beat: 'catcher arms throw rock into an orbiting guard ring' },
  'flame-fan': { family: 'propulsion', source: 'thermal-lobes', beat: 'wide nozzle extrudes burning sheets across a close fan' },
  'bank-stream': { family: 'coherent', source: 'filament-spool', beat: 'high-cadence guide jaws thread a fast ricochet gold stream' },
  'tumbler-bolt': { family: 'metric', source: 'metric-tag', beat: 'asymmetric torque jaws stamp a tumbling spin impulse onto the hull' },
});

export function weaponSignature(variant) {
  return Object.hasOwn(WEAPON_SIGNATURES, variant) ? WEAPON_SIGNATURES[variant] : null;
}
