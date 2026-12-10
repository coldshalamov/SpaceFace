// Integrated-GPU effects & overdraw budget (DEMO-FRAME-1).
//
// Large translucent volumes (raymarched gas boxes, stacked flipbook clouds, unbounded GPU spark
// rings, long 24-segment weapon wakes, and dense 3D mesh particle bursts) saturate fill rate and
// dynamic vertex uploads on integrated GPUs during crowded Swarm waves. This policy activates
// automatically on integrated/software GPUs and low-quality presets. It is a fixed per-preset cap
// chosen by GPU tier / quality preset, never a reaction to measured frame time.

export const VFX_BUDGET = Object.freeze({
  // Volumetric gas raymarch: fewer steps (4..11 vs 6..28 = ~60% fewer 3D texture fetches/px)
  // and bounded overlapping box count per frame.
  gasMinSteps: 4,
  gasMaxSteps: 11,
  gasDefaultMinSteps: 6,
  gasDefaultMaxSteps: 28,
  gasMaxDrawn: 10,

  // GPU SparkField: cap effective active ring + submitted instance count (768 vs 4096) and cap
  // per-frame translucent PUFF/GLOW overdraw scale & burst count.
  sparkMaxInstances: 768,
  sparkMaxPuffScale: 24,
  sparkMaxGlowScale: 30,
  sparkMaxPuffsPerFrame: 18,
  sparkMaxGlowsPerFrame: 20,

  // WeaponRibbonPool: cap simultaneous drawn wakes & visible arc length so CPU triangulation and
  // 5-attribute bufferSubData uploads drop ~50-65% during multi-ship crossfire.
  ribbonMaxDrawn: 28,
  ribbonVisibleArcWu: 24,

  // Instanced translucent sprite/flipbook buckets: per-bucket caps + per-frame overdraw area budget
  // (measured in normalized screen-fraction area units) so clouds never stack 10x deep over ROPs.
  spriteBucketCaps: Object.freeze({
    flipSmoke: 14,
    smoke: 14,
    flipFire: 18,
    combustion: 18,
    flipRing: 24,
    ring: 24,
    ringLo: 28,
    flipSpark: 28,
    glow: 28,
    glowLo: 36,
    flipWisp: 4,
  }),
  spriteMaxSmokeScale: 26,
  spriteMaxOverdrawArea: 2.2,

  // Quarks 3D mesh particles: bounded live ceilings for additive bursts and scaled burst counts.
  quarksBurstScale: 0.55,
  quarksAdditiveCaps: Object.freeze({
    impactSpall: 44,
    shieldShards: 36,
    muzzleSparks: 28,
    damageVenting: 18,
    retroVenting: 16,
    casingEjection: 24,
  }),
  quarksSolidCapScale: 0.6,
});

// Contact-spark priority (fh2-feel-verbs-godmode-readability). When the retained
// contact pool in combatContactVfx.js is full, seats are won by player consequence
// if the seat is dropped: a collision consequence (stagger/tumble/damage, the
// thrown-body read) first, then subsystem loss, subsystem restore, an ordinary
// contact graze, and last the bolt bank/mirror bounce legs. Low seats at or below
// CONTACT_VFX_MERGE_MAX_PRIORITY merge per screen cell instead of taking a slot.
export const CONTACT_VFX_PRIORITY = Object.freeze({
  consequence: 4,
  'subsystem.disabled': 3,
  'subsystem.restored': 2,
  contact: 1,
  bank: 0,
  mirror: 0,
});
export const CONTACT_VFX_MERGE_MAX_PRIORITY = 1;
export const SPARK_MERGE_CELL_PIXELS = 20;

export function contactVfxPriority(kind) {
  const priority = CONTACT_VFX_PRIORITY[kind];
  return Number.isFinite(priority) ? priority : 1;
}

/** Screen-cell key for a world point: two sparks in one cell fold into one seat. */
export function sparkMergeCellKey(x, z, cellWu) {
  const cell = Number.isFinite(cellWu) && cellWu > 0 ? cellWu : 1;
  const finiteX = Number.isFinite(x) ? x : 0;
  const finiteZ = Number.isFinite(z) ? z : 0;
  return `${Math.floor(finiteX / cell)}:${Math.floor(finiteZ / cell)}`;
}

export function isLowOrIntegratedVfxTarget(state) {
  if (!state) return false;
  const gpuTier = state.render && state.render.gpu && state.render.gpu.tier;
  if (gpuTier === 'integrated' || gpuTier === 'software') return true;
  const video = state.settings && state.settings.video;
  if (!video) return false;
  return video.qualityPreset === 'low'
    || video.qualityPreset === 'integrated'
    || video.qualityPreset === 'igpu60'
    || video.particleQuality === 'low';
}

export function isVfxBudgetActive(state) {
  return isLowOrIntegratedVfxTarget(state);
}
