// OVH-14 (03_COMBAT.md §10 / 05_ADVENTURE.md §6) — the three sector-scale Adventure stage
// killers. Pure data: positions, radii, cadences, the dry once-per-kill room lines and the
// 2.5x room-kill bounty multiplier. The runtime is src/systems/stageKillers.js.

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

export const STAGE_KILLER_BOUNTY_MULT = 2.5;
export const STAGE_KILLER_BASE_BOUNTY_CR = 450;

export const STAGE_KILLERS = deepFreeze([
  {
    id: 'sinkhole',
    name: 'Orcus Sinkhole',
    sectorId: 'sector_orcus_shadow',
    center: { x: -1280, z: -1120 },
    outerRadius: 460,
    killRadius: 85,
    dryKillLine: 'Off the edge of the world.',
    bountyMult: STAGE_KILLER_BOUNTY_MULT,
    damageType: 'crush',
    // Exponential inward pull plus a tangential swirl: the closer to the core, the harder
    // the hole grips. Units are WU/s^2 at the rim, scaled by the exponential falloff inside.
    pullAccel: 26,
    spinAccel: 18,
    playerCrushDps: 26,
  },
  {
    id: 'planet_limb',
    name: 'Pallas Upper Limb',
    sectorId: 'sector_pallas_drift',
    center: { x: 1460, z: -1280 },
    outerRadius: 420,
    killRadius: 115,
    dryKillLine: 'Burned up on entry.',
    bountyMult: STAGE_KILLER_BOUNTY_MULT,
    damageType: 'thermal',
    // Atmospheric drag inside the outer band; data.reentryHeat accumulates until the streak
    // cue, and the burn band reaches one kill-radius beyond the core.
    dragPerS: 0.55,
    heatPerS: 34,
    heatStreakAt: 30,
    burnSpeedWuS: 55,
    burnBandMult: 1.6,
    playerHeatDps: 22,
  },
  {
    id: 'star_corona',
    name: 'Vesta Solar Corona',
    sectorId: 'sector_vesta_forge',
    center: { x: -1380, z: 1240 },
    outerRadius: 480,
    killRadius: 120,
    dryKillLine: 'Cooked in the corona.',
    bountyMult: STAGE_KILLER_BOUNTY_MULT,
    damageType: 'thermal',
    flarePeriodS: 14,
    heatPerS: 22,
    flareHeatSurge: 34,
    flarePushAccel: 60,
    cookThreshold: 100,
    playerHeatDps: 18,
  },
]);

export function stageKillersForSector(sectorId) {
  return STAGE_KILLERS.filter((killer) => killer.sectorId === sectorId);
}
