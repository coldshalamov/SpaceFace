// Quick-play scenery uses the same authored courses and existing asteroid budget.
// Legs are zero-based; weights describe where each material makes a recognizable bank.
export const RACING_CIRCUIT_LAYOUTS = Object.freeze({
  sector_helios_prime: Object.freeze({
    name: 'Twin-quarry slalom',
    hullRadiusWU: 32,
    shoulderWU: 18,
    edgeDepthWU: 72,
    fields: Object.freeze({
      f_helios_starter: Object.freeze([0, 1, 1, 2, 2, 3, 9, 10]),
      f_helios_outer: Object.freeze([4, 5, 5, 6, 6, 7, 8]),
      // The last rock face points back to the grid after the workfleet crossing.
      f_helios_gate_shadow: Object.freeze([10, 11, 11, 12, 13]),
    }),
  }),
  sector_tethys_junction: Object.freeze({
    name: 'Customs chicane and express return',
    hullRadiusWU: 32,
    shoulderWU: 22,
    edgeDepthWU: 44,
    fields: Object.freeze({
      // Ease off at the shutter, then mark the express exit and the reversal at the split station.
      f_tethys_1: Object.freeze([0, 1, 2, 3, 4, 6, 7, 8, 8, 9, 9, 10, 11]),
    }),
  }),
  sector_veil_nebula: Object.freeze({
    name: 'Shelter islands and exposed burn',
    hullRadiusWU: 32,
    shoulderWU: 28,
    edgeDepthWU: 115,
    fields: Object.freeze({
      // Expose the burn on leg 1. Repeat the cloud banks along the 2,488 WU debris wash.
      f_veil_1: Object.freeze([0, 2, 3, 3, 4, 5, 5, 6, 6, 6, 7, 7, 8, 9]),
    }),
  }),

  // ── AL-RACE-2 — one layout per sector circuit. Legs are zero-based over the
  // frozen gate chain (leg i runs gates[i]→gates[i+1]); each field banks the legs
  // beside its own material. hullRadiusWU stays 32 for the fitted starter hull.
  sector_pallas_drift: Object.freeze({
    name: 'Reef surge crossing and ice return',
    hullRadiusWU: 32,
    shoulderWU: 24,
    edgeDepthWU: 80,
    fields: Object.freeze({
      // Metal leads into the current. Leave the first leg after the mines open for recovery.
      f_pallas_1: Object.freeze([0, 1, 2, 3, 3, 4, 4]),
      f_pallas_2: Object.freeze([6, 6, 7]),
      f_pallas_3: Object.freeze([8, 9, 9, 10, 11]),
    }),
  }),
  sector_vesta_forge: Object.freeze({
    name: 'Belt gather and storm sheet',
    hullRadiusWU: 32,
    shoulderWU: 22,
    edgeDepthWU: 72,
    fields: Object.freeze({
      // Enter on metal, turn onto crystal at the furnace pivot, then open up toward the grid.
      f_vesta_1: Object.freeze([1, 3, 4, 4, 5, 5]),
      f_vesta_2: Object.freeze([0, 6, 7, 7, 8]),
      f_vesta_3: Object.freeze([8, 9, 9, 10, 11]),
    }),
  }),
  sector_ceres_belt: Object.freeze({
    name: 'Sluice mouth crossings',
    hullRadiusWU: 32,
    shoulderWU: 26,
    edgeDepthWU: 96,
    fields: Object.freeze({
      // Common stone gives way to metal as the pilot enters and recrosses the jet.
      f_ceres_1: Object.freeze([3, 4, 4, 5]),
      f_ceres_2: Object.freeze([0, 1, 2, 2, 3]),
      f_ceres_3: Object.freeze([6, 7, 8, 8, 9]),
    }),
  }),
  sector_haumea_rift: Object.freeze({
    name: 'Fissure ice arc',
    hullRadiusWU: 32,
    shoulderWU: 24,
    edgeDepthWU: 88,
    fields: Object.freeze({
      // Keep the north arc icy through the drill, then frame the long swing home in crystal.
      f_haumea_1: Object.freeze([0, 1, 2, 2, 3, 3, 4, 5]),
      f_haumea_2: Object.freeze([6, 6, 7, 8, 9, 10]),
    }),
  }),
  sector_kepler_scar: Object.freeze({
    name: 'Scar descent and debris arc',
    hullRadiusWU: 32,
    shoulderWU: 20,
    edgeDepthWU: 72,
    fields: Object.freeze({
      // Change material between the debris hook and the scar pivot, then trace the descent.
      f_kepler_1: Object.freeze([5, 6, 6, 7, 7, 8, 9]),
      f_kepler_2: Object.freeze([0, 1, 2, 2, 3, 4]),
    }),
  }),
  sector_sker_haven: Object.freeze({
    name: 'Throne pass and bazaar cut',
    hullRadiusWU: 32,
    shoulderWU: 28,
    edgeDepthWU: 110,
    fields: Object.freeze({
      // Pair the Throne and Bazaar banks, then let pilots burn across the south sweep.
      f_sker_1: Object.freeze([0, 1, 2, 2, 3, 3, 4, 5, 5, 6, 6, 7, 8, 10]),
    }),
  }),
});
