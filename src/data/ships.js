// src/data/ships.js – 15 canonical player hulls across T0..T5.
// IDs use ship_ prefix per ARCHITECTURE §0.4. requiresTech refs use tech_ prefix.
// Stock guns are issued in hardpoint order. A Swarm run takes a single
// light equivalent from its own opening shelf. The Saucer supplies its
// intrinsic emitters when its normal weapon mounts are empty.
//
// thrusterId + slots.thruster (PQ-176.01, "drive and thruster split"): the DRIVE (the hull's own
// driveId, scaled by a fitted engine module) owns forward thrust and top speed; the MANOEUVRING
// THRUSTERS own turn torque, strafe and brake. Every hull ships a stock set that is exactly
// neutral, so an empty thruster bay flies the hull precisely as it always did; refitting the bay is
// how "fast but clumsy" and "nimble but slow" become two real builds of the same ship. The thruster
// bay is the LAST slot in buildSlotList order, so an older save's shorter fittings array still
// lines up and simply pads to the stock set.
//
// designMass (PQ-176.00, "mass is the law"): the operational mass the hull's drive is RATED for —
// the dry hull plus about seventy percent of its outfit space, which is what a hull carries when
// it is sensibly fitted and its hold is empty. Acceleration is force over mass, so the derived
// propulsion profile divides its accelerations by (operational mass / designMass) whenever the
// ship is heavier than its rating (see MASS_LOAD_LAW in src/systems/ships.js). A hull at or under
// its rating flies exactly as it always did; a loaded hauler is a pig because it IS one.
//
// WEAPON HARDPOINTS (Phase 2): each weapon-slot entry may be a bare size ('S') — defaults to
// 'front' — OR {size, facing} where facing ∈ 'front'|'left'|'right'|'rear'|'turret'. A fixed
// hardpoint fires along (nose + facing offset) and gimbal-assists toward the mouse within an arc;
// 'turret' tracks a target freely within turretArcDeg. Spreading facings across a hull makes
// loadout position a real strategic choice (front guns vs broadside vs rear coverage).
//
// VISUALS (overhaul): each hull now carries a `visuals` block consumed ONLY by the render track
// (src/render/visualFactory.js). It is pure presentation metadata; gameplay never reads it.
//   family       — silhouette family the procedural builder draws ('scout'|'fighter'|
//                  'freighter'|'miner'|'frigate'|'capital'|'multirole'). Replaces the old
//                  role→silhouette lookup so every hull can own its identity.
//   proportions  — overall footprint in R-fractions: {length, halfWidth, height} along (X,Z,Y).
//   tiers[]      — visual tier rows ascending by minTier (the SUM of fitted module tiers).
//                  Builder picks the highest row whose minTier the loadout meets. `name` is a
//                  cosmetic label; `hints` are family-specific geometry knobs.
//   Weapon and engine mounts are the GLB empties (SOCKET_Weapon_*, SOCKET_Engine_*),
//   read through modelTruth. They are not stored on the hull record.
//   cockpit/bridge/drill — feature anchors [x,y,z] (null when the hull has none).
//   cargoRows    — how many stacked cargo-pod rows the freighter/miner profile draws.
//   sensor       — sensor-mast anchor [x,y,z] for utility antennas/dishes.
// All literal strings here avoid registered namespace prefixes (ship_/wpn_/…), so the
// cross-ref integrity check (scripts/check-data-refs.mjs) treats them as plain text.

export const SHIPS = [
  // ---------- T0 ----------
  {
    // Player-facing name is ALWAYS "Hitch". Internal id ship_kestrel is legacy (saves/assets/CI);
    // never surface "Kestrel" in UI copy — grep player strings for Hitch only.
    id: 'ship_kestrel', name: 'Hitch', role: 'starter', tier: 0,
    stockGuns: Object.freeze(['wpn_pulse_laser_s']),
    signature: Object.freeze({
      verb: 'Reel', line: 'Catch something heavy and it flings you round it', reelRateMult: 1.5, latchKickMult: 2,
    }),
    hull: 170, shield: 40, baseShieldRegen: 8, cargo: 250, mass: 18, handling: 1.05,
    outfitSpace: 20, weaponCapacity: 4, engineCapacity: 9, designMass: 35,
    bankFactor: 0.55,   // how aggressively the hull rolls into a turn (0..1.2) — lower = less pin-spin
    driveId: 'drive_reaction_m',  // baseline vector reaction drive — momentum-conserving, no hidden drag
    energyCap: 110, energyRegen: 16, collisionRadius: 14, price: 0, buyback: 8000,
    // FB-062 — the home yard keeps the Hitch line on the slip; other yards do not stock the frame.
    shopOffers: { station_helios: { price: 0, exclusive: true } },
    // boost: {max, drainRate (while boosting), regenRate (idle)}. How many kicks a tank holds is on the hull's card.
    // The Shift push is boostPush on the hull's card (hullFeel.js). Only the saucer's dashImpulse is here.
    boost: { max: 200, drainRate: 38, regenRate: 22 },
    yawControl: { rateMult: 1.75, accelMult: 3.20, brakeMult: 5.50 },
    slots: { weapon: ['S'], shield: ['S'], engine: ['M'], cargo: ['S'], mining: ['S'], utility: ['S'], thruster: ['S'] },
    thrusterId: 'mod_thruster_stock_s',   // PQ-176.01 stock manoeuvring set: exactly neutral until the bay is refitted
    package: {
      key: 'kestrel',
      assetId: 'sf.render.kestrel',
      runtimeAssetId: 'SF_K0_KESTREL_BORROWED_TIME_V4',
      file: 'wholeships/kestrel.glb',
      lod1: 'wholeships/kestrel_lod1.glb',
      lod2: 'wholeships/kestrel_lod2.glb'
    },
    visualRecipe: {
      hullProfile: 'wedge_s',
      lengthM: 28,
      widthM: 14,
      heightM: 6,
      wingSpan: 0.8,
      engineCount: 1,
      engineSize: 'M',
      detailLevel: 1,
      panelCount: 8,
      antennaCount: 1
    },
    roleSpec: {
      roleLabel: 'Starter Scout',
      flightClass: 'scout',
      shortWhy: 'Forgiving first hull — enough hold, drill, and a gun to try every loop.',
      careerFit: {
        hauler: 0.55,
        hunter: 0.55,
        prospector: 0.7
      },
      primaryCareers: ['prospector', 'hauler', 'hunter'],
      opMassBias: 0.98,
      handlingBias: 1.04,
      thrustBias: 1.06,
      turnBias: 1.04,
      strengths: ['forgiving start', 'mixed slots', 'low mass'],
      weaknesses: ['low peak power', 'thin shields'],
      upgradeAdjacency: ['ship_pelican', 'ship_wasp', 'ship_mule'],
      counterRoles: ['interceptor', 'gunship'],
      identityLine: 'Light scout that teaches every verb without punishing mistakes.',
      path: {
        id: 'path_field_skiff',
        signatureVerb: 'Mine, tow, or fight without changing hulls.',
        counterplay: 'Cut the tether and boost away before a specialist can pin the light frame.',
        kit: [
          { defId: 'wpn_pulse_laser_s', count: 1 },
          { defId: 'mod_mining_laser_s', count: 1 },
          { defId: 'mod_winch_hd', count: 1 }
        ]
      }
    },
    visuals: {
      family: 'scout',
      proportions: { length: 1.72, halfWidth: 0.42, height: 0.43 },
      tiers: [
        { minTier: 0, name: 'Mk.I', hints: { plating: 'smooth', greeble: 0.4, finCount: 0, spineRibs: 0 } },
        { minTier: 7, name: 'Mk.II', hints: { plating: 'paneled', greeble: 0.7, finCount: 2, spineRibs: 1 } },
        { minTier: 14, name: 'Mk.III', hints: { plating: 'armored', greeble: 1.0, finCount: 2, spineRibs: 2 } },
      ],
      cockpit: [0.16, 0.16, 0.0], bridge: null,
      drill: [0.74, 0.0, 0.0], cargoRows: 1, sensor: [-0.18, 0.22, 0.0],
    },
  },
  // ---------- T1 ----------
  {
    id: 'ship_pelican', name: 'Pelican', role: 'mining', tier: 1,
    stockGuns: Object.freeze(['wpn_autocannon_s']),
    // CONTENT-HULL-VERBS-DROP: the jettison tap drops one full pod (cargo.js reads
    // derived.signature.podDrop). No line: the capability band shows nothing new.
    signature: Object.freeze({
      verb: 'Drop', podDrop: true,
    }),
    hull: 180, shield: 60, baseShieldRegen: 8, cargo: 600, mass: 32, handling: 0.8,
    outfitSpace: 30, weaponCapacity: 4, engineCapacity: 9, designMass: 53,
    bankFactor: 0.45,
    driveId: 'drive_reaction_m',  // medium reaction drive — steady miner thrust + RCS
    energyCap: 110, energyRegen: 16, collisionRadius: 16, price: 15000,
    // FB-062 — Helios discounts the light starter-adjacent line; every other yard lists book price.
    shopOffers: { station_helios: { price: 12000 } },
    boost: { max: 140, drainRate: 44, regenRate: 16 },  // miners barely boost — sturdy, not nimble
    slots: { weapon: ['S'], shield: ['S'], engine: ['M'], cargo: ['M'], mining: ['M','M'], utility: ['S'], thruster: ['S'] },
    thrusterId: 'mod_thruster_stock_s',   // PQ-176.01 stock manoeuvring set: exactly neutral until the bay is refitted
    package: {
      key: 'pelican-production-v1',
      assetId: 'sf.render.pelican-production-v1',
      runtimeAssetId: 'SF_PELICAN_PRODUCTION_V1',
      file: 'wholeships/pelican_production_v1.glb',
      lod1: 'wholeships/pelican_production_v1_lod1.glb',
      lod2: 'wholeships/pelican_production_v1_lod2.glb'
    },
    visualRecipe: {
      hullProfile: 'wide_body_s',
      lengthM: 32,
      widthM: 18,
      heightM: 8,
      wingSpan: 0.6,
      engineCount: 2,
      engineSize: 'M',
      detailLevel: 1,
      panelCount: 10,
      antennaCount: 1
    },
    roleSpec: {
      roleLabel: 'Prospect Miner',
      flightClass: 'miner',
      shortWhy: 'Doubles mining hardpoints and grows the hold for sustained belt work.',
      careerFit: {
        hauler: 0.35,
        hunter: 0.15,
        prospector: 0.95
      },
      primaryCareers: ['prospector'],
      opMassBias: 1.04,
      handlingBias: 0.96,
      thrustBias: 0.97,
      turnBias: 0.95,
      strengths: ['mining slots', 'ore hold', 'steady drill work'],
      weaknesses: ['thin combat loadout', 'modest dash'],
      upgradeAdjacency: ['ship_ironback', 'ship_drifter'],
      counterRoles: ['interceptor', 'fighter'],
      identityLine: 'Belt workhorse — two mining mounts and room for the haul home.',
      path: {
        id: 'path_belt_prospector',
        signatureVerb: 'Run twin extraction heads and stay in the belt longer.',
        counterplay: 'Use the winch to manage mass, then retreat instead of accepting a dogfight.',
        kit: [
          { defId: 'mod_mining_laser_s', count: 2 },
          { defId: 'mod_cargo_pod_m', count: 1 },
          { defId: 'mod_drill_amp', count: 1 }
        ]
      }
    },
    visuals: {
      family: 'miner',
      proportions: { length: 1.72, halfWidth: 0.37, height: 0.54 },
      tiers: [
        { minTier: 0, name: 'Mk.I', hints: { plating: 'smooth', greeble: 0.5, armCount: 2, scoopSize: 0.8 } },
        { minTier: 7, name: 'Mk.II', hints: { plating: 'paneled', greeble: 0.8, armCount: 2, scoopSize: 1.0 } },
        { minTier: 15, name: 'Mk.III', hints: { plating: 'armored', greeble: 1.0, armCount: 4, scoopSize: 1.2 } },
      ],
      cockpit: [0.30, 0.22, 0.0], bridge: null,
      drill: [0.70, 0.0, 0.0], cargoRows: 2, sensor: [-0.10, 0.30, 0.0],
    },
  },
  {
    // FIRST HOUR (2026-11-21): the starter fighter is bought with credits alone — a research gate in
    // front of the first combat hull stood between a new pilot and the fight the game is about.
    id: 'ship_wasp', name: 'Shiv', role: 'fighter', tier: 1,
    stockGuns: Object.freeze(['wpn_autocannon_s', 'wpn_autocannon_s']),
    // Boost is one short burn whose thrust stays on the line it was lit on while the nose turns free.
    signature: Object.freeze({
      verb: 'Burn', line: 'Boost locks your course while the nose turns free', burnDurS: 1.5, burnCdS: 6, burnTopSpeedPct: 0.4, lockThrust: true,
    }),
    hull: 90, shield: 60, baseShieldRegen: 9, cargo: 120, mass: 11, handling: 1.4,
    outfitSpace: 22, weaponCapacity: 8, engineCapacity: 9, designMass: 28,
    bankFactor: 1.00,
    driveId: 'drive_reaction_s',  // hot reaction drive — high thrust-to-mass for twitchy combat bursts
    energyCap: 140, energyRegen: 22, collisionRadius: 11, price: 28000,
    boost: { max: 220, drainRate: 36, regenRate: 28 },
    speedControl: { speedMult: 1.16, accelMult: 1.45 },
    yawControl: { rateMult: 2.00, accelMult: 8.00, brakeMult: 8.00 },
    // twin fixed guns: one straight-front, one slightly off for a wider gimbal envelope
    slots: { weapon: ['S', { size:'S', facing:'front' }], shield: ['M'], engine: ['M'], cargo: [], mining: [], utility: ['S'], thruster: ['S'] },
    thrusterId: 'mod_thruster_stock_s',   // PQ-176.01 stock manoeuvring set: exactly neutral until the bay is refitted
    package: {
      key: 'wasp',
      assetId: 'sf.render.wasp',
      runtimeAssetId: 'SF_WASP_PRODUCTION_V1',
      file: 'wholeships/wasp_production_v1.glb',
      lod1: 'wholeships/wasp_production_v1_lod1.glb',
      lod2: 'wholeships/wasp_production_v1_lod2.glb'
    },
    visualRecipe: {
      hullProfile: 'dart_s',
      lengthM: 24,
      widthM: 16,
      heightM: 5,
      wingSpan: 1.2,
      engineCount: 1,
      engineSize: 'M',
      detailLevel: 2,
      panelCount: 6,
      antennaCount: 2
    },
    roleSpec: {
      roleLabel: 'Light Fighter',
      flightClass: 'fighter',
      shortWhy: 'Trades cargo for twin guns, shield room, and chase speed.',
      careerFit: {
        hauler: 0.1,
        hunter: 0.95,
        prospector: 0.15
      },
      primaryCareers: ['hunter'],
      opMassBias: 0.96,
      handlingBias: 1.06,
      thrustBias: 1.05,
      turnBias: 1.08,
      strengths: ['twin hardpoints', 'agility', 'shield focus'],
      weaknesses: ['tiny hold', 'no mining'],
      upgradeAdjacency: ['ship_hornet', 'ship_drifter'],
      counterRoles: ['corvette', 'gunship', 'mining_barge'],
      identityLine: 'Knife-range hunter — wins the first pass or dies trying.',
      path: {
        id: 'path_light_interdictor',
        signatureVerb: 'Commit twin light guns and an impulse charge on one fast pass.',
        counterplay: 'Disengage before heavier arcs settle; the hull wins initiative, not attrition.',
        kit: [
          { defId: 'wpn_autocannon_s', count: 2 },
          { defId: 'mod_charge_rack', count: 1 }
        ]
      }
    },
    visuals: {
      family: 'fighter',
      proportions: { length: 1.72, halfWidth: 0.64, height: 0.21 },
      tiers: [
        { minTier: 0, name: 'Mk.I', hints: { plating: 'smooth', greeble: 0.4, canard: false, wingSweep: 0.55 } },
        { minTier: 7, name: 'Mk.II', hints: { plating: 'paneled', greeble: 0.7, canard: true, wingSweep: 0.60 } },
        { minTier: 14, name: 'Mk.III', hints: { plating: 'armored', greeble: 1.0, canard: true, wingSweep: 0.68 } },
      ],
      cockpit: [0.22, 0.14, 0.0], bridge: null,
      drill: null, cargoRows: 0, sensor: [-0.20, 0.20, 0.0],
    },
  },
  {
    id: 'ship_mule', name: 'Mule', role: 'juggernaut', tier: 1,
    stockGuns: Object.freeze(['wpn_concussion_cannon_s']),
    // Dash for a short charge or build a straight run and let momentum arm the plow.
    // Both strikes use the hull's own measured blade, in WU, seconds and degrees.
    signature: Object.freeze({
      verb: 'Bowl', line: 'Boost or reach 165 m/s nose-first to plow through a pack',
      blade: Object.freeze({
        runUpSpeed: 165, maxSlipRatio: 0.42,
        armS: 0.65, minClosing: 120, centreShare: 0.3, cheekDeg: 14, peelDeg: 35, maxMassRatio: 1.5,
        throwMult: 1.25, speedCost: 0.12, recoil: 0.1,
        halfWidth: 0.517, cheekX: 0.67,   // the cheek tip, in hull radii off the centre line and ahead of it
      }),
    }),
    hull: 560, shield: 55, baseShieldRegen: 9, cargo: 800, mass: 33, handling: 0.6,
    outfitSpace: 30, weaponCapacity: 4, engineCapacity: 9, designMass: 50,
    bankFactor: 0.35,
    driveId: 'drive_reaction_l',  // large reaction drive — slow to answer, hard to stop once moving
    energyCap: 130, energyRegen: 18, collisionRadius: 22, price: 35000,
    // FB-062 — the heavy frame is Tethys work; a Mule is only built where the freight slips are.
    shopOffers: { station_tethys: { price: 32000, exclusive: true } },
    boost: { max: 300, drainRate: 30, regenRate: 24 },
    speedControl: { speedMult: 1.24, accelMult: 1.10 },
    yawControl: { rateMult: 2.08, accelMult: 2.05, brakeMult: 3.55 },
    // juggernaut: one bow gun and deep utility room; the hull itself is the weapon
    slots: { weapon: ['S'], shield: ['M'], engine: ['M'], cargo: ['M'], mining: [], utility: ['S'], thruster: ['S'] },
    thrusterId: 'mod_thruster_stock_s',   // PQ-176.01 stock manoeuvring set: exactly neutral until the bay is refitted
    package: {
      key: 'mule-production-v1',
      assetId: 'sf.render.mule-production-v1',
      runtimeAssetId: 'SF_MULE_PRODUCTION_V1',
      file: 'wholeships/mule_production_v1.glb',
      lod1: 'wholeships/mule_production_v1_lod1.glb',
      lod2: 'wholeships/mule_production_v1_lod2.glb'
    },
    visualRecipe: {
      hullProfile: 'box_m',
      lengthM: 40,
      widthM: 20,
      heightM: 14,
      wingSpan: 0.4,
      engineCount: 2,
      engineSize: 'M',
      detailLevel: 1,
      panelCount: 14,
      antennaCount: 1
    },
    roleSpec: {
      roleLabel: 'Juggernaut',
      flightClass: 'capital',
      shortWhy: 'Slow off the line. At speed the plow throws light ships clear of your path.',
      careerFit: {
        hauler: 0.55,
        hunter: 0.75,
        prospector: 0.2
      },
      primaryCareers: ['hunter', 'hauler'],
      opMassBias: 1.08,
      handlingBias: 0.9,
      thrustBias: 1.02,
      turnBias: 0.88,
      strengths: ['armor mass', 'ram dash', 'tow authority'],
      weaknesses: ['slow turns', 'one light gun', 'two kicks to a tank'],
      upgradeAdjacency: ['ship_bastion', 'ship_atlas'],
      counterRoles: ['interceptor', 'fighter'],
      identityLine: 'The first row is armor. The second row is passengers.',
      path: {
        id: 'path_plow_driver',
        signatureVerb: 'Line up a pack and drive through it. The center tooth throws straight and the cheeks peel ships sideways.',
        counterplay: 'Slip past the plow and hit its flank. Heavy hulls can stop a charge.',
        kit: [
          { defId: 'wpn_concussion_cannon_s', count: 1 },
          { defId: 'mod_ram_plate', count: 1 },
          { defId: 'mod_shield_booster_s', count: 1 }
        ]
      }
    },
    visuals: {
      family: 'frigate',
      proportions: { length: 1.72, halfWidth: 0.48, height: 0.46 },
      tiers: [
        { minTier: 0, name: 'Mk.I', hints: { plating: 'armored', greeble: 0.8, podCols: 1, podRows: 2 } },
        { minTier: 7, name: 'Mk.II', hints: { plating: 'paneled', greeble: 0.8, podCols: 2, podRows: 2 } },
        { minTier: 15, name: 'Mk.III', hints: { plating: 'armored', greeble: 1.0, podCols: 2, podRows: 3 } },
      ],
      cockpit: null, bridge: [0.80, 0.20, 0.0],
      drill: null, cargoRows: 2, sensor: [-0.30, 0.34, 0.0],
    },
  },
  // ---------- T2 ----------
  {
    id: 'ship_drifter', name: 'Drifter', role: 'multirole', tier: 2,
    stockGuns: Object.freeze(['wpn_pulse_laser_m', 'wpn_autocannon_s']), swarmGun: 'wpn_pulse_laser_s',
    hull: 320, shield: 180, baseShieldRegen: 12, cargo: 500, mass: 48, handling: 1.0,
    outfitSpace: 50, weaponCapacity: 16, engineCapacity: 9, designMass: 83,
    bankFactor: 0.70,
    driveId: 'drive_reaction_m',  // medium reaction drive — the all-rounder
    energyCap: 200, energyRegen: 28, collisionRadius: 18, price: 68000,
    boost: { max: 220, drainRate: 34, regenRate: 26 },
    // multirole: one front + one rear = defend itself coming and going
    slots: { weapon: ['M', { size:'M', facing:'rear' }], shield: ['M'], engine: ['M'], cargo: ['M','M'], mining: ['M'], utility: ['M','M'], thruster: ['M'] },
    thrusterId: 'mod_thruster_stock_m',   // PQ-176.01 stock manoeuvring set: exactly neutral until the bay is refitted
    package: {
      key: 'drifter-production-v1',
      assetId: 'sf.render.drifter-production-v1',
      runtimeAssetId: 'SF_DRIFTER_PRODUCTION_V1',
      file: 'wholeships/drifter_production_v1.glb',
      lod1: 'wholeships/drifter_production_v1_lod1.glb',
      lod2: 'wholeships/drifter_production_v1_lod2.glb'
    },
    visualRecipe: {
      hullProfile: 'wedge_m',
      lengthM: 44,
      widthM: 22,
      heightM: 10,
      wingSpan: 0.9,
      engineCount: 2,
      engineSize: 'M',
      detailLevel: 2,
      panelCount: 12,
      antennaCount: 2
    },
    roleSpec: {
      roleLabel: 'Multirole Cruiser',
      flightClass: 'scout',
      shortWhy: 'Front and rear mounts plus mixed utility — pivot careers without a full rebuy.',
      careerFit: {
        hauler: 0.65,
        hunter: 0.6,
        prospector: 0.7
      },
      primaryCareers: ['prospector', 'hauler', 'hunter'],
      opMassBias: 1,
      handlingBias: 1,
      thrustBias: 1,
      turnBias: 1,
      strengths: ['flexible slots', 'front+rear guns', 'career pivot'],
      weaknesses: ['master of none', 'mid-tier price wall'],
      upgradeAdjacency: ['ship_bastion', 'ship_ranger', 'ship_atlas'],
      counterRoles: ['interceptor', 'specialist barges'],
      identityLine: 'The career hinge — outfitting decides the fantasy this week.',
      path: {
        id: 'path_control_multirole',
        signatureVerb: 'Survey, extract, haul, and reposition targets in one field fit.',
        counterplay: 'Scout the contact first, then use the mixed fit to choose engagement or escape.',
        kit: [
          { defId: 'mod_mining_beam_m', count: 1 },
          { defId: 'mod_cargo_pod_m', count: 1 },
          { defId: 'mod_survey_suite', count: 1 },
          { defId: 'mod_winch_hd', count: 1 }
        ]
      }
    },
    visuals: {
      family: 'multirole',
      proportions: { length: 1.72, halfWidth: 0.33, height: 0.31 },
      tiers: [
        { minTier: 0, name: 'Mk.I', hints: { plating: 'smooth', greeble: 0.5, nacelles: 2, winglets: true } },
        { minTier: 8, name: 'Mk.II', hints: { plating: 'paneled', greeble: 0.8, nacelles: 2, winglets: true } },
        { minTier: 16, name: 'Mk.III', hints: { plating: 'armored', greeble: 1.0, nacelles: 4, winglets: true } },
      ],
      cockpit: [0.26, 0.20, 0.0], bridge: null,
      drill: [0.72, 0.0, 0.0], cargoRows: 2, sensor: [-0.14, 0.30, 0.0],
    },
  },
  {
    id: 'ship_hornet', name: 'Hornet', role: 'interceptor', tier: 2, requiresTech: 'tech_strike_craft',
    stockGuns: Object.freeze(['wpn_autocannon_m', 'wpn_autocannon_m', 'wpn_flak_turret_s']),
    signature: Object.freeze({
      verb: 'Fling', line: 'Let go of a loaded swing and it throws you, boost back in the tank', launchMult: 1.8, letGoBoost: 87,
    }),
    hull: 260, shield: 240, baseShieldRegen: 16, cargo: 150, mass: 24, handling: 1.7,
    outfitSpace: 46, weaponCapacity: 24, engineCapacity: 18, designMass: 56,
    bankFactor: 1.15,
    driveId: 'drive_gravimetric_s',  // gravimetric field drive — snaps into obedience, bounded envelope for dueling
    energyCap: 260, energyRegen: 38, collisionRadius: 16, price: 78000,
    boost: { max: 260, drainRate: 32, regenRate: 32 },  // best burst in class
    // interceptor: 2 front + 1 turret for all-aspect coverage on the attack run
    slots: { weapon: ['M', 'M', { size:'M', facing:'turret' }], shield: ['M'], engine: ['L'], cargo: [], mining: [], utility: ['S','S'], thruster: ['M'] },
    thrusterId: 'mod_thruster_stock_m',   // PQ-176.01 stock manoeuvring set: exactly neutral until the bay is refitted
    package: {
      key: 'hornet-production-v1',
      assetId: 'sf.render.hornet-production-v1',
      runtimeAssetId: 'SF_HORNET_PRODUCTION_V1',
      file: 'wholeships/hornet_production_v1.glb',
      lod1: 'wholeships/hornet_production_v1_lod1.glb',
      lod2: 'wholeships/hornet_production_v1_lod2.glb'
    },
    visualRecipe: {
      hullProfile: 'dart_m',
      lengthM: 36,
      widthM: 24,
      heightM: 8,
      wingSpan: 1.4,
      engineCount: 1,
      engineSize: 'L',
      detailLevel: 3,
      panelCount: 8,
      antennaCount: 3
    },
    roleSpec: {
      roleLabel: 'Interceptor',
      flightClass: 'fighter',
      shortWhy: 'Three-aspect fire and best-in-class dash for closing bounties fast.',
      careerFit: {
        hauler: 0.05,
        hunter: 1,
        prospector: 0.1
      },
      primaryCareers: ['hunter'],
      opMassBias: 0.94,
      handlingBias: 1.1,
      thrustBias: 1.08,
      turnBias: 1.12,
      strengths: ['burst speed', 'turret coverage', 'duel burst'],
      weaknesses: ['no cargo', 'no mining', 'thin margins if pinned'],
      upgradeAdjacency: ['ship_bastion', 'ship_warden'],
      counterRoles: ['corvette', 'battlecruiser', 'flagship'],
      identityLine: 'Pursuit specialist — spend boost, land the pass, leave.',
      path: {
        id: 'path_pursuit_striker',
        signatureVerb: 'Stack three attack arcs with charge-and-ram tools for decisive flybys.',
        counterplay: 'Break contact after the pass; planted capitals punish a second orbit.',
        kit: [
          { defId: 'wpn_pulse_laser_m', count: 2 },
          { defId: 'wpn_autocannon_m', count: 1 },
          { defId: 'mod_charge_rack', count: 1 },
          { defId: 'mod_ram_plate', count: 1 }
        ]
      }
    },
    visuals: {
      family: 'fighter',
      proportions: { length: 1.72, halfWidth: 0.77, height: 0.25 },
      tiers: [
        { minTier: 0, name: 'Mk.I', hints: { plating: 'smooth', greeble: 0.6, canard: true, wingSweep: 0.70 } },
        { minTier: 8, name: 'Mk.II', hints: { plating: 'paneled', greeble: 0.9, canard: true, wingSweep: 0.78 } },
        { minTier: 16, name: 'Mk.III', hints: { plating: 'armored', greeble: 1.0, canard: true, wingSweep: 0.85 } },
      ],
      cockpit: [0.24, 0.16, 0.0], bridge: null,
      drill: null, cargoRows: 0, sensor: [-0.24, 0.26, 0.0],
    },
  },
  {
    id: 'ship_ironback', name: 'Ironback', role: 'mining_barge', tier: 2, requiresTech: 'tech_industrial_mining',
    stockGuns: Object.freeze(['wpn_concussion_cannon_m']), swarmGun: 'wpn_concussion_cannon_s',
    // Hands off the throttle and it plants itself. What it was carrying goes down the line.
    signature: Object.freeze({
      verb: 'Anchor', line: 'Let off the throttle to drop anchor',
      brace: Object.freeze({ waitS: 0.1, biteS: 0.12, minSpeed: 40, heft: 8, whip: 2, whipMax: 340, whipS: 1.1, whipRiseS: 0.45 }),
    }),
    hull: 480, shield: 160, baseShieldRegen: 10, cargo: 1400, mass: 90, handling: 0.5,
    outfitSpace: 96, weaponCapacity: 9, engineCapacity: 9, designMass: 157,
    bankFactor: 0.30,
    driveId: 'drive_pulse_plate_m',  // pulse-plate drive — discrete high-impulse burns move the armored barge
    energyCap: 240, energyRegen: 26, collisionRadius: 24, price: 92000,
    // FB-062 — Forge fabricates the barge in-house and sells the run at fabrication cost.
    shopOffers: { station_forge: { price: 78000 } },
    boost: { max: 120, drainRate: 50, regenRate: 12 },  // a brick — barely moves, doesn't run
    // slow barge: a turret so it can swat pests while its drill works
    slots: { weapon: [{ size:'M', facing:'turret' }], shield: ['M','M'], engine: ['M'], cargo: ['M','M','M'], mining: ['L','L','L','L'], utility: ['M','M'], thruster: ['M'] },
    thrusterId: 'mod_thruster_stock_m',   // PQ-176.01 stock manoeuvring set: exactly neutral until the bay is refitted
    package: {
      key: 'ironback-production-v1',
      assetId: 'sf.render.ironback-production-v1',
      runtimeAssetId: 'SF_IRONBACK_PRODUCTION_V1',
      file: 'wholeships/ironback_production_v1.glb',
      lod1: 'wholeships/ironback_production_v1_lod1.glb',
      lod2: 'wholeships/ironback_production_v1_lod2.glb'
    },
    visualRecipe: {
      hullProfile: 'barge_m',
      lengthM: 56,
      widthM: 32,
      heightM: 18,
      wingSpan: 0.3,
      engineCount: 2,
      engineSize: 'M',
      detailLevel: 1,
      panelCount: 20,
      antennaCount: 1
    },
    roleSpec: {
      roleLabel: 'Mining Barge',
      flightClass: 'miner',
      shortWhy: 'Quad mining arrays and a brick hold — industrial extraction platform.',
      careerFit: {
        hauler: 0.4,
        hunter: 0.05,
        prospector: 1
      },
      primaryCareers: ['prospector'],
      opMassBias: 1.12,
      handlingBias: 0.9,
      thrustBias: 0.92,
      turnBias: 0.88,
      strengths: ['mining throughput', 'hull mass', 'ore capacity'],
      weaknesses: ['brick handling', 'weak dash', 'one turret'],
      upgradeAdjacency: ['ship_atlas', 'ship_ranger'],
      counterRoles: ['interceptor', 'fighter', 'gunship'],
      identityLine: 'Industrial slab — the field empties before the barge does.',
      path: {
        id: 'path_industrial_stripmine',
        signatureVerb: 'Work four seams at capital scale while the winch controls fragments.',
        counterplay: 'Anchor the worksite and reel mass inward; do not chase raiders in a barge.',
        kit: [
          { defId: 'mod_mining_beam_m', count: 4 },
          { defId: 'mod_drill_amp', count: 1 },
          { defId: 'mod_winch_hd', count: 1 }
        ]
      }
    },
    visuals: {
      family: 'miner',
      proportions: { length: 1.72, halfWidth: 0.29, height: 0.33 },
      tiers: [
        { minTier: 0, name: 'Mk.I', hints: { plating: 'paneled', greeble: 0.7, armCount: 2, scoopSize: 1.2 } },
        { minTier: 9, name: 'Mk.II', hints: { plating: 'armored', greeble: 0.9, armCount: 4, scoopSize: 1.4 } },
        { minTier: 18, name: 'Mk.III', hints: { plating: 'armored', greeble: 1.0, armCount: 6, scoopSize: 1.7 } },
      ],
      cockpit: [0.32, 0.34, 0.0], bridge: null,
      drill: [0.78, 0.0, 0.0], cargoRows: 3, sensor: [-0.20, 0.46, 0.0],
    },
  },
  {
    id: 'ship_hawser', name: 'Hawser', role: 'tug', tier: 2, requiresTech: 'tech_tractor_systems',
    stockGuns: Object.freeze(['wpn_flak_turret_s']), swarmGun: 'wpn_concussion_cannon_s',
    // It pulls like three of itself, and the taut line takes along whatever it runs into.
    signature: Object.freeze({
      verb: 'Trawl', line: 'The taut line drags everything it crosses',
      trawl: Object.freeze({ heft: 3, minSpeed: 25, pad: 8, grip: 0.12, most: 10, maxMass: 220 }),
    }),
    hull: 380, shield: 130, baseShieldRegen: 9, cargo: 160, mass: 68, handling: 0.55,
    outfitSpace: 46, weaponCapacity: 6, engineCapacity: 9, designMass: 100,
    bankFactor: 0.30,
    driveId: 'drive_torch_l',  // open-cycle torch — sustained axial force is the job; the yard hull is a drive with a frame
    energyCap: 220, energyRegen: 24, collisionRadius: 22, price: 85000, // 22 keeps a travel-ceiling tick (18.67 WU) under the 85%-of-radius tunnelling bound shared with the Bastion; the yard hull is the widest small frame (halfWidth 0.68)
    // FB-062 — the tug is Forge yard stock, priced as a shop build rather than a brokered hull.
    shopOffers: { station_forge: { price: 72000 } },
    boost: { max: 160, drainRate: 40, regenRate: 20 },  // a tug shoves; it does not sprint
    // working hull: one dorsal ring covers the yard; the deep utility bay is the point
    slots: { weapon: [{ size:'M', facing:'turret' }], shield: ['M'], engine: ['M'], cargo: ['S'], mining: [], utility: ['M','M','M'], thruster: ['M'] },
    thrusterId: 'mod_thruster_stock_m',   // PQ-176.01 stock manoeuvring set: exactly neutral until the bay is refitted
    package: {
      key: 'yard-tug',
      assetId: 'sf.render.yard-tug',
      runtimeAssetId: 'SF_WHOLESHIP_YARD_TUG',
      file: 'wholeships/yard_tug.glb',
      lod1: null,
      lod2: null
    },
    visualRecipe: {
      hullProfile: 'box_m',
      lengthM: 38,
      widthM: 26,
      heightM: 15,
      wingSpan: 0.2,
      engineCount: 2,
      engineSize: 'L',
      detailLevel: 1,
      panelCount: 16,
      antennaCount: 2
    },
    roleSpec: {
      roleLabel: 'Working Tug',
      flightClass: 'hauler',
      shortWhy: 'A torch drive bolted to a pusher frame — the hull whose job is moving mass that outweighs it.',
      careerFit: {
        hauler: 0.85,
        hunter: 0.35,
        prospector: 0.55
      },
      primaryCareers: ['hauler'],
      opMassBias: 1.06,
      handlingBias: 0.9,
      thrustBias: 1.02,
      turnBias: 0.82,
      strengths: ['tow authority', 'massline bay depth', 'planted frame'],
      weaknesses: ['dead in a turn fight', 'token hold', 'no mining'],
      upgradeAdjacency: ['ship_atlas', 'ship_ironback'],
      counterRoles: ['interceptor', 'fighter'],
      identityLine: 'Everything else is what it pulls.',
      path: {
        id: 'path_yard_recovery',
        signatureVerb: 'Couple, reel, and put a derelict under way that outweighs the hull.',
        counterplay: 'Never solo a chase — the ring gun only covers the work; cut the line and burn axial.',
        kit: [
          { defId: 'mod_frame_coupler_m', count: 1 },
          { defId: 'mod_tether_capacitor', count: 1 },
          { defId: 'mod_winch_hd', count: 1 },
          { defId: 'wpn_flak_turret_s', count: 1 }
        ]
      }
    },
    visuals: {
      family: 'freighter',
      proportions: { length: 1.72, halfWidth: 0.26, height: 0.38 },
      tiers: [
        { minTier: 0, name: 'Mk.I', hints: { plating: 'paneled', greeble: 0.7, podCols: 1, podRows: 1 } },
        { minTier: 8, name: 'Mk.II', hints: { plating: 'paneled', greeble: 0.9, podCols: 2, podRows: 1 } },
        { minTier: 16, name: 'Mk.III', hints: { plating: 'armored', greeble: 1.0, podCols: 2, podRows: 2 } },
      ],
      cockpit: null, bridge: [0.68, 0.22, 0.0],
      drill: null, cargoRows: 1, sensor: [-0.24, 0.36, 0.0],
    },
  },
  // ---------- T3 ----------
  {
    id: 'ship_bastion', name: 'Bastion', role: 'corvette', tier: 3, requiresTech: 'tech_warship_license',
    stockGuns: Object.freeze(['wpn_railgun_m', 'wpn_autocannon_m', 'wpn_autocannon_s', 'wpn_autocannon_s']),
    hull: 640, shield: 460, baseShieldRegen: 18, cargo: 450, mass: 80, handling: 1.1,
    outfitSpace: 132, weaponCapacity: 72, engineCapacity: 18, designMass: 172,
    bankFactor: 0.55,
    driveId: 'drive_gravimetric_m',  // gravimetric vector drive M — FB-059 warship field drive
    energyCap: 420, energyRegen: 52, collisionRadius: 22, price: 220000,
    boost: { max: 200, drainRate: 36, regenRate: 30 },  // warship: steady, not flashy
    // corvette: 2 front + 1 broadside gun each side
    slots: { weapon: ['L', 'L', { size:'L', facing:'left' }, { size:'L', facing:'right' }], shield: ['L','L'], engine: ['L'], cargo: ['M'], mining: [], utility: ['M','M','M'], thruster: ['L'] },
    thrusterId: 'mod_thruster_stock_l',   // PQ-176.01 stock manoeuvring set: exactly neutral until the bay is refitted
    package: {
      key: 'bastion-production-v1',
      assetId: 'sf.render.bastion-production-v1',
      runtimeAssetId: 'SF_BASTION_PRODUCTION_V1',
      file: 'wholeships/bastion_production_v1.glb',
      lod1: 'wholeships/bastion_production_v1_lod1.glb',
      lod2: 'wholeships/bastion_production_v1_lod2.glb'
    },
    visualRecipe: {
      hullProfile: 'wedge_l',
      lengthM: 60,
      widthM: 28,
      heightM: 14,
      wingSpan: 0.8,
      engineCount: 2,
      engineSize: 'L',
      detailLevel: 3,
      panelCount: 16,
      antennaCount: 3
    },
    roleSpec: {
      roleLabel: 'Corvette',
      flightClass: 'capital',
      shortWhy: 'Broadside warship for harder combat contracts and faction pressure.',
      careerFit: {
        hauler: 0.15,
        hunter: 0.9,
        prospector: 0.15
      },
      primaryCareers: ['hunter'],
      opMassBias: 1.02,
      handlingBias: 0.98,
      thrustBias: 0.98,
      turnBias: 0.96,
      strengths: ['broadside battery', 'shield depth', 'warship slots'],
      weaknesses: ['low cargo', 'no mining', 'capital inertia'],
      upgradeAdjacency: ['ship_warden', 'ship_colossus'],
      counterRoles: ['interceptor', 'explorer'],
      identityLine: 'Patrol-grade brawler — owns mid-range trades, not chases.',
      path: {
        id: 'path_broadside_anchor',
        signatureVerb: 'Plant a four-gun broadside and hold the contract lane.',
        counterplay: 'Chaff the opening salvo and deny pursuit instead of chasing agile targets.',
        kit: [
          { defId: 'wpn_heavy_beam_l', count: 2 },
          { defId: 'wpn_torpedo_l', count: 2 },
          { defId: 'mod_targeting_computer_m', count: 1 },
          { defId: 'mod_chaff_dispenser_m', count: 1 }
        ]
      }
    },
    visuals: {
      family: 'frigate',
      proportions: { length: 1.72, halfWidth: 0.35, height: 0.41 },
      tiers: [
        { minTier: 0, name: 'Mk.I', hints: { plating: 'paneled', greeble: 0.7, broadsideGuns: 1, towerTiers: 1 } },
        { minTier: 10, name: 'Mk.II', hints: { plating: 'armored', greeble: 0.9, broadsideGuns: 1, towerTiers: 2 } },
        { minTier: 20, name: 'Mk.III', hints: { plating: 'armored', greeble: 1.0, broadsideGuns: 2, towerTiers: 2 } },
      ],
      cockpit: null, bridge: [0.30, 0.34, 0.0],
      drill: null, cargoRows: 1, sensor: [-0.10, 0.52, 0.0],
    },
  },
  {
    id: 'ship_atlas', name: 'Atlas', role: 'heavy_hauler', tier: 3, requiresTech: 'tech_bulk_logistics',
    stockGuns: Object.freeze(['wpn_concussion_cannon_m', 'wpn_flak_turret_s']), swarmGun: 'wpn_concussion_cannon_s',
    // Every shot shoves the hull the other way and clears what stands behind the guns. Its boost is a runway
    // (hullFeel.js) and the bow is a plow that charges a fair price: 30% of its speed for a body of its own weight.
    // burstSpeed: how fast it has to meet a ship of its own weight to break it. A lighter one breaks sooner.
    signature: Object.freeze({
      verb: 'Runway', line: 'Hold boost on a long straight run and go through a row of ships. Every shot shoves it backwards',
      blade: Object.freeze({
        runUpSpeed: 200, maxSlipRatio: 0.42, armS: 0.65, minClosing: 120, centreShare: 0.3, cheekDeg: 14, peelDeg: 35,
        maxMassRatio: 1.5, throwMult: 1.2, speedCost: 0.3, recoil: 0.1, burstSpeed: 355, halfWidth: 0.5, cheekX: 0.7,
      }),
      broadside: Object.freeze({ refillS: 1.2, least: 0.15, kick: 110, topSpeed: 260, blast: 230, blastMass: 60, reach: 150, coneDeg: 55 }),
    }),
    hull: 720, shield: 300, baseShieldRegen: 12, cargo: 3500, mass: 200, handling: 0.45,
    outfitSpace: 130, weaponCapacity: 18, engineCapacity: 18, designMass: 291,
    bankFactor: 0.25,
    driveId: 'drive_reaction_l',  // large reaction drive — the ponderous bulk hauler's long-burn motor
    energyCap: 360, energyRegen: 40, collisionRadius: 30, price: 260000,
    // FB-062 — an Atlas is poured on the Tethys freight slips; no other yard builds the class.
    shopOffers: { station_tethys: { price: 240000, exclusive: true } },
    boost: { max: 320, drainRate: 26, regenRate: 36 },  // the escape-king: big tank, fast recharge, ponderous otherwise
    // PQ-140.01: keep carrying speed while turning; mass and the real flight solver supply the radius.
    heavyMotion: { minTurnSpeed: 16, turnStartAngle: 0.60, turnCarryForward: 0.15 },
    // ponderous hauler: front + rear PD guns — survive, don't win fights
    slots: { weapon: ['M', { size:'M', facing:'rear' }], shield: ['L','L'], engine: ['L'], cargo: ['L','L','L','L','L','L'], mining: [], utility: ['M','M','M'], thruster: ['L'] },
    thrusterId: 'mod_thruster_stock_l',   // PQ-176.01 stock manoeuvring set: exactly neutral until the bay is refitted
    package: {
      key: 'atlas-production-v1',
      assetId: 'sf.render.atlas-production-v1',
      runtimeAssetId: 'SF_ATLAS_PRODUCTION_V1',
      file: 'wholeships/atlas_production_v1.glb',
      lod1: 'wholeships/atlas_production_v1_lod1.glb',
      lod2: 'wholeships/atlas_production_v1_lod2.glb'
    },
    visualRecipe: {
      hullProfile: 'barge_l',
      lengthM: 80,
      widthM: 40,
      heightM: 22,
      wingSpan: 0.3,
      engineCount: 4,
      engineSize: 'L',
      detailLevel: 2,
      panelCount: 28,
      antennaCount: 2
    },
    roleSpec: {
      roleLabel: 'Heavy Hauler',
      flightClass: 'hauler',
      shortWhy: 'Six large cargo slots for bulk logistics that fund the mid-late game.',
      careerFit: {
        hauler: 1,
        hunter: 0.05,
        prospector: 0.25
      },
      primaryCareers: ['hauler'],
      opMassBias: 1.15,
      handlingBias: 0.88,
      thrustBias: 0.9,
      turnBias: 0.85,
      strengths: ['bulk hold', 'escape dash pool', 'route tank'],
      weaknesses: ['ponderous turns', 'light guns', 'huge target mass'],
      upgradeAdjacency: ['ship_colossus', 'ship_leviathan'],
      counterRoles: ['interceptor', 'gunship', 'fighter'],
      identityLine: 'The credit pump — loaded it wallows; empty it still escapes.',
      path: {
        id: 'path_bulk_logistics',
        signatureVerb: 'Move six capital cargo loads and recover freight with a massline.',
        counterplay: 'Trade turn rate for route planning, tether control, and an early escape decision.',
        kit: [
          { defId: 'mod_cargo_expander_l', count: 6 },
          { defId: 'mod_massline_spool_m', count: 1 },
          { defId: 'mod_market_data_s', count: 1 }
        ]
      }
    },
    visuals: {
      family: 'freighter',
      proportions: { length: 1.72, halfWidth: 0.28, height: 0.33 },
      tiers: [
        { minTier: 0, name: 'Mk.I', hints: { plating: 'paneled', greeble: 0.6, podCols: 2, podRows: 3 } },
        { minTier: 10, name: 'Mk.II', hints: { plating: 'armored', greeble: 0.9, podCols: 3, podRows: 3 } },
        { minTier: 20, name: 'Mk.III', hints: { plating: 'armored', greeble: 1.0, podCols: 3, podRows: 4 } },
      ],
      cockpit: null, bridge: [0.84, 0.26, 0.0],
      drill: null, cargoRows: 3, sensor: [-0.34, 0.44, 0.0],
    },
  },
  {
    id: 'ship_ranger', name: 'Ranger', role: 'explorer', tier: 3, requiresTech: 'tech_long_range_survey',
    stockGuns: Object.freeze(['wpn_railgun_m', 'wpn_pulse_laser_m', 'wpn_flak_turret_s']), swarmGun: 'wpn_pulse_laser_s',
    // Point at a hostile and it is marked. The next thing let go bends its way there.
    signature: Object.freeze({
      verb: 'Mark', line: 'Your throws curve to what you mark',
      mark: Object.freeze({ reach: 60, cling: 12, forget: 750, tickEvery: 30, turnRate: 2.4, steerS: 2.2, minSpeed: 45 }),
    }),
    hull: 480, shield: 380, baseShieldRegen: 16, cargo: 600, mass: 60, handling: 1.3,
    outfitSpace: 116, weaponCapacity: 24, engineCapacity: 18, designMass: 141,
    bankFactor: 0.90,
    driveId: 'drive_field_sail_m',  // magnetoplasma field sail — quiet, efficient long-range cruise for deep survey
    energyCap: 500, energyRegen: 64, collisionRadius: 18, price: 195000,
    boost: { max: 280, drainRate: 28, regenRate: 34 },  // long-endurance cruise boost
    // explorer: twin front + a turret for self-defense deep in hostile space
    slots: { weapon: ['M', 'M', { size:'M', facing:'turret' }], shield: ['M','M'], engine: ['L'], cargo: ['M','M'], mining: [], utility: ['L','L','L','L'], thruster: ['M'] },
    thrusterId: 'mod_thruster_stock_m',   // PQ-176.01 stock manoeuvring set: exactly neutral until the bay is refitted
    package: {
      key: 'ranger-production-v1',
      assetId: 'sf.render.ranger-production-v1',
      runtimeAssetId: 'SF_RANGER_PRODUCTION_V1',
      file: 'wholeships/ranger_production_v1.glb',
      lod1: 'wholeships/ranger_production_v1_lod1.glb',
      lod2: 'wholeships/ranger_production_v1_lod2.glb'
    },
    visualRecipe: {
      hullProfile: 'elongated_m',
      lengthM: 52,
      widthM: 20,
      heightM: 10,
      wingSpan: 1.1,
      engineCount: 2,
      engineSize: 'L',
      detailLevel: 3,
      panelCount: 14,
      antennaCount: 4
    },
    roleSpec: {
      roleLabel: 'Deep Explorer',
      flightClass: 'scout',
      shortWhy: 'Utility-heavy scout for recon, salvage, and long-range survey work.',
      careerFit: {
        hauler: 0.45,
        hunter: 0.4,
        prospector: 0.75
      },
      primaryCareers: ['prospector', 'hunter'],
      opMassBias: 0.97,
      handlingBias: 1.06,
      thrustBias: 1.04,
      turnBias: 1.05,
      strengths: ['utility density', 'endurance energy', 'self-defense turrets'],
      weaknesses: ['not a pure gun platform', 'mid cargo'],
      upgradeAdjacency: ['ship_warden', 'ship_colossus'],
      counterRoles: ['interceptor', 'corvette'],
      identityLine: 'Sensor nose first — read the lane, then decide to fight or leave.',
      path: {
        id: 'path_deep_recon',
        signatureVerb: 'Detect first, jump around danger, and jam the contact that closes.',
        counterplay: 'Win with information and range; a pinned explorer loses its main advantage.',
        kit: [
          { defId: 'mod_sensor_array_l', count: 1 },
          { defId: 'mod_jump_drive_m', count: 1 },
          { defId: 'mod_survey_suite', count: 1 },
          { defId: 'mod_ecm_jammer_l', count: 1 }
        ]
      }
    },
    visuals: {
      family: 'multirole',
      proportions: { length: 1.72, halfWidth: 0.37, height: 0.33 },
      tiers: [
        { minTier: 0, name: 'Mk.I', hints: { plating: 'smooth', greeble: 0.6, nacelles: 2, winglets: true } },
        { minTier: 9, name: 'Mk.II', hints: { plating: 'paneled', greeble: 0.9, nacelles: 2, winglets: true } },
        { minTier: 18, name: 'Mk.III', hints: { plating: 'armored', greeble: 1.0, nacelles: 4, winglets: true } },
      ],
      cockpit: [0.28, 0.22, 0.0], bridge: null,
      drill: null, cargoRows: 1, sensor: [-0.30, 0.40, 0.0],
    },
  },
  // ---------- T4 ----------
  {
    id: 'ship_warden', name: 'Bailiff', role: 'gunship', tier: 4, requiresTech: 'tech_capital_weapons',
    stockGuns: Object.freeze(['wpn_heavy_beam_l', 'wpn_heavy_beam_l', 'wpn_concussion_cannon_m', 'wpn_concussion_cannon_m']), swarmGun: 'wpn_pulse_laser_s',
    hull: 1100, shield: 820, baseShieldRegen: 22, cargo: 550, mass: 150, handling: 0.95,
    outfitSpace: 188, weaponCapacity: 84, engineCapacity: 18, designMass: 282,
    bankFactor: 0.40,
    driveId: 'drive_gravimetric_m',  // gravimetric vector drive M — FB-059 gunship heavy field drive
    energyCap: 720, energyRegen: 84, collisionRadius: 26, price: 340000,
    boost: { max: 180, drainRate: 40, regenRate: 24 },  // a wall of guns that advances, doesn't chase
    // PQ-140.01: a gunship banks through a line change instead of pinning in place.
    heavyMotion: { minTurnSpeed: 18, turnStartAngle: 0.66, turnCarryForward: 0.13 },
    // gunship: 2 front heavies + 1 broadside each side = a weapons platform
    slots: { weapon: ['L', 'L', { size:'L', facing:'left' }, { size:'L', facing:'right' }], shield: ['L','L','L'], engine: ['L'], cargo: ['M'], mining: [], utility: ['L','L','L','L'], thruster: ['L'] },
    thrusterId: 'mod_thruster_stock_l',   // PQ-176.01 stock manoeuvring set: exactly neutral until the bay is refitted
    package: {
      key: 'warden-production-v1',
      assetId: 'sf.render.warden-production-v1',
      runtimeAssetId: 'SF_WARDEN_PRODUCTION_V1',
      file: 'wholeships/warden_production_v1.glb',
      lod1: 'wholeships/warden_production_v1_lod1.glb',
      lod2: 'wholeships/warden_production_v1_lod2.glb'
    },
    visualRecipe: {
      hullProfile: 'wedge_xl',
      lengthM: 90,
      widthM: 40,
      heightM: 20,
      wingSpan: 0.7,
      engineCount: 3,
      engineSize: 'L',
      detailLevel: 4,
      panelCount: 24,
      antennaCount: 4
    },
    roleSpec: {
      roleLabel: 'Gunship',
      flightClass: 'capital',
      shortWhy: 'Weapons platform that holds a lane — more agile than a battlecruiser.',
      careerFit: {
        hauler: 0.1,
        hunter: 0.95,
        prospector: 0.1
      },
      primaryCareers: ['hunter'],
      opMassBias: 1.03,
      handlingBias: 1,
      thrustBias: 0.97,
      turnBias: 0.98,
      strengths: ['weapon focus', 'shield banks', 'lane control'],
      weaknesses: ['low cargo', 'no mining', 'commits to the face'],
      upgradeAdjacency: ['ship_colossus', 'ship_leviathan'],
      counterRoles: ['interceptor', 'explorer'],
      identityLine: 'Wall of guns that advances — not a freighter, not a scout.',
      path: {
        id: 'path_lane_gunship',
        signatureVerb: 'Alternate heavy beams and torpedoes while fire control owns the lane.',
        counterplay: 'Jam priority threats and keep the firing face forward; flanks defeat the gun wall.',
        kit: [
          { defId: 'wpn_heavy_beam_l', count: 2 },
          { defId: 'wpn_torpedo_l', count: 2 },
          { defId: 'mod_targeting_computer_m', count: 1 },
          { defId: 'mod_ecm_jammer_l', count: 1 }
        ]
      }
    },
    visuals: {
      family: 'frigate',
      proportions: { length: 1.72, halfWidth: 0.26, height: 0.45 },
      tiers: [
        { minTier: 0, name: 'Mk.I', hints: { plating: 'paneled', greeble: 0.8, broadsideGuns: 1, towerTiers: 2 } },
        { minTier: 12, name: 'Mk.II', hints: { plating: 'armored', greeble: 1.0, broadsideGuns: 2, towerTiers: 2 } },
        { minTier: 24, name: 'Mk.III', hints: { plating: 'armored', greeble: 1.0, broadsideGuns: 2, towerTiers: 3 } },
      ],
      cockpit: null, bridge: [0.34, 0.44, 0.0],
      drill: null, cargoRows: 1, sensor: [-0.04, 0.64, 0.0],
    },
  },
  {
    id: 'ship_colossus', name: 'Colossus', role: 'battlecruiser', tier: 4, requiresTech: 'tech_capital_hulls',
    stockGuns: Object.freeze(['wpn_railgun_m', 'wpn_railgun_m', 'wpn_autocannon_m', 'wpn_autocannon_m', 'wpn_autocannon_m']),
    hull: 1600, shield: 1100, baseShieldRegen: 26, cargo: 1200, mass: 300, handling: 0.7,
    outfitSpace: 248, weaponCapacity: 108, engineCapacity: 18, designMass: 474,
    bankFactor: 0.30,
    driveId: 'drive_torch_xl',  // capital torch drive XL — FB-059 capital battlecruiser torch variant
    energyCap: 900, energyRegen: 100, collisionRadius: 32, price: 420000,
    boost: { max: 160, drainRate: 42, regenRate: 22 },
    // PQ-140.01: broad turn commitment makes this hull a navigable obstacle, not a turret.
    heavyMotion: { minTurnSpeed: 20, turnStartAngle: 0.72, turnCarryForward: 0.11 },
    // battlecruiser: 3 front + broadside batteries both sides
    slots: { weapon: ['L', 'L', 'L', { size:'L', facing:'left' }, { size:'L', facing:'right' }], shield: ['L','L','L','L'], engine: ['L'], cargo: ['L','L'], mining: [], utility: ['L','L','L','L','L'], thruster: ['L'] },
    thrusterId: 'mod_thruster_stock_l',   // PQ-176.01 stock manoeuvring set: exactly neutral until the bay is refitted
    package: {
      key: 'colossus-production-v1',
      assetId: 'sf.render.colossus-production-v1',
      runtimeAssetId: 'SF_COLOSSUS_PRODUCTION_V1',
      file: 'wholeships/colossus_production_v1.glb',
      lod1: 'wholeships/colossus_production_v1_lod1.glb',
      lod2: 'wholeships/colossus_production_v1_lod2.glb'
    },
    visualRecipe: {
      hullProfile: 'capital_m',
      lengthM: 120,
      widthM: 55,
      heightM: 28,
      wingSpan: 0.5,
      engineCount: 4,
      engineSize: 'L',
      detailLevel: 4,
      panelCount: 36,
      antennaCount: 5
    },
    roleSpec: {
      roleLabel: 'Battlecruiser',
      flightClass: 'capital',
      shortWhy: 'Capital wedge with deeper tank and broadside mass for late combat.',
      careerFit: {
        hauler: 0.25,
        hunter: 0.9,
        prospector: 0.15
      },
      primaryCareers: ['hunter'],
      opMassBias: 1.08,
      handlingBias: 0.92,
      thrustBias: 0.93,
      turnBias: 0.8,
      strengths: ['EHP depth', 'five-mount battery', 'capital cargo'],
      weaknesses: ['slow recovery', 'price wall', 'hard to disengage'],
      upgradeAdjacency: ['ship_leviathan'],
      counterRoles: ['interceptor', 'swarm fighters'],
      identityLine: 'Center-mass capital — owns the fight if it gets to plant its feet.',
      path: {
        id: 'path_capital_center',
        signatureVerb: 'Plant five capital mounts and absorb the fight around a protected center.',
        counterplay: 'Use chaff before the focus volley; mass makes late disengagement expensive.',
        kit: [
          { defId: 'wpn_heavy_beam_l', count: 3 },
          { defId: 'wpn_torpedo_l', count: 2 },
          { defId: 'mod_targeting_computer_m', count: 1 },
          { defId: 'mod_chaff_dispenser_m', count: 1 }
        ]
      }
    },
    visuals: {
      family: 'capital',
      proportions: { length: 1.72, halfWidth: 0.42, height: 0.39 },
      tiers: [
        { minTier: 0, name: 'Mk.I', hints: { plating: 'paneled', greeble: 0.9, towerTiers: 2, finArrays: 1 } },
        { minTier: 14, name: 'Mk.II', hints: { plating: 'armored', greeble: 1.0, towerTiers: 3, finArrays: 2 } },
        { minTier: 28, name: 'Mk.III', hints: { plating: 'armored', greeble: 1.0, towerTiers: 3, finArrays: 3 } },
      ],
      cockpit: null, bridge: [0.40, 0.50, 0.0],
      drill: null, cargoRows: 2, sensor: [-0.04, 0.74, 0.0],
    },
  },
  // ---------- T5 ----------
  {
    id: 'ship_leviathan', name: 'Leviathan', role: 'flagship', tier: 5, requiresTech: 'tech_flagship_command',
    stockGuns: Object.freeze(['wpn_siege_lance_l', 'wpn_railgun_m', 'wpn_railgun_m', 'wpn_concussion_cannon_m', 'wpn_flak_turret_s', 'wpn_concussion_cannon_m', 'wpn_flak_turret_s']),
    hull: 3200, shield: 2600, baseShieldRegen: 32, cargo: 2500, mass: 600, handling: 0.6,
    outfitSpace: 360, weaponCapacity: 150, engineCapacity: 18, designMass: 852,
    bankFactor: 0.22,
    driveId: 'drive_torch_xl',  // capital torch drive XL — FB-059 flagship colossal torch motor
    energyCap: 1600, energyRegen: 160, collisionRadius: 45, price: 720000,
    boost: { max: 140, drainRate: 46, regenRate: 18 },
    // PQ-140.01: the flagship takes the longest line to change and keeps its wake through it.
    heavyMotion: { minTurnSpeed: 22, turnStartAngle: 0.78, turnCarryForward: 0.09 },
    // flagship: 3 front + 2 broadside each side — a broadside duel monster
    slots: { weapon: ['L', 'L', 'L', { size:'L', facing:'left' }, { size:'L', facing:'left' }, { size:'L', facing:'right' }, { size:'L', facing:'right' }], shield: ['L','L','L','L','L'], engine: ['L'], cargo: ['L','L','L'], mining: [], utility: ['L','L','L','L','L','L','L','L'], thruster: ['L'] },
    thrusterId: 'mod_thruster_stock_l',   // PQ-176.01 stock manoeuvring set: exactly neutral until the bay is refitted
    package: {
      key: 'leviathan-production-v1',
      assetId: 'sf.render.leviathan-production-v1',
      runtimeAssetId: 'SF_LEVIATHAN_PRODUCTION_V1',
      file: 'wholeships/leviathan_production_v1.glb',
      lod1: 'wholeships/leviathan_production_v1_lod1.glb',
      lod2: 'wholeships/leviathan_production_v1_lod2.glb'
    },
    visualRecipe: {
      hullProfile: 'capital_xl',
      lengthM: 200,
      widthM: 90,
      heightM: 45,
      wingSpan: 0.4,
      engineCount: 6,
      engineSize: 'L',
      detailLevel: 5,
      panelCount: 60,
      antennaCount: 8
    },
    roleSpec: {
      roleLabel: 'Flagship',
      flightClass: 'capital',
      shortWhy: 'End-game command hull — unmatched slot depth and combat presence.',
      careerFit: {
        hauler: 0.35,
        hunter: 0.95,
        prospector: 0.2
      },
      primaryCareers: ['hunter', 'hauler'],
      opMassBias: 1.1,
      handlingBias: 0.88,
      thrustBias: 0.9,
      turnBias: 0.86,
      strengths: ['seven mounts', 'command tank', 'utility depth'],
      weaknesses: ['highest mass', 'slowest recovery', 'flagship price'],
      upgradeAdjacency: [],
      counterRoles: ['massed interceptors', 'kite explorers'],
      identityLine: 'The fight bends around it — escorts first, then the core.',
      path: {
        id: 'path_command_flagship',
        signatureVerb: 'Coordinate seven capital arcs and use the massline to shape the battlefield.',
        counterplay: 'Protect the slow core with escorts, ECM, and deliberate target order.',
        kit: [
          { defId: 'wpn_siege_lance_l', count: 1 },
          { defId: 'wpn_heavy_beam_l', count: 4 },
          { defId: 'wpn_torpedo_l', count: 2 },
          { defId: 'mod_massline_spool_l', count: 1 },
          { defId: 'mod_targeting_computer_m', count: 1 },
          { defId: 'mod_ecm_jammer_l', count: 1 }
        ]
      }
    },
    visuals: {
      family: 'capital',
      proportions: { length: 1.72, halfWidth: 0.47, height: 0.49 },
      tiers: [
        { minTier: 0, name: 'Mk.I', hints: { plating: 'armored', greeble: 1.0, towerTiers: 3, finArrays: 2 } },
        { minTier: 16, name: 'Mk.II', hints: { plating: 'armored', greeble: 1.0, towerTiers: 4, finArrays: 3 } },
        { minTier: 32, name: 'Mk.III', hints: { plating: 'armored', greeble: 1.0, towerTiers: 4, finArrays: 4 } },
      ],
      cockpit: null, bridge: [0.44, 0.58, 0.0],
      drill: null, cargoRows: 3, sensor: [-0.04, 0.86, 0.0],
    },
  },
  // ---------- EXOTIC ----------
  {
    // The saucer (design/FLYING_SAUCER_DESIGN.md): a 520-mass exotic hull on the inertialess
    // field drive — right-angle turns, stops on a dime, and enough mass to drag what it bumps
    // or tows like a ragdoll. No heavyMotion: the field never wallows, whatever the load.
    // SWARM-06: the Adventure research route is retired — the disc is EARNED, at the Zone 3
    // boss, and the crossover ledger is the only thing a shipyard checks. `swarmEarned` names
    // the ledger row; the research tree never lists it again.
    id: 'ship_saucer', name: 'Saucer', role: 'exotic', tier: 5, swarmEarned: 'hull:ship_saucer',
    stockGuns: Object.freeze([]),
    hull: 2200, shield: 2600, baseShieldRegen: 30, cargo: 120, mass: 520, handling: 2.2,
    outfitSpace: 240, weaponCapacity: 96, engineCapacity: 18, designMass: 760,
    bankFactor: 0.10,
    driveId: 'drive_inertialess_s',  // player uses the native velocity-command drive, never a yaw-rate trick
    energyCap: 2200, energyRegen: 170, collisionRadius: 19, price: 1500000,
    boost: { max: 360, drainRate: 22, regenRate: 48, dashImpulse: 400 },  // mega boost: fleet-largest pool, fleet-strongest kick
    // Two L hardpoints plus a full-turret L mount: the disc fights in any direction it is already
    // facing — the turret is the saucer's native arc.
    slots: { weapon: ['L', 'L', { size: 'L', facing: 'turret' }], shield: ['L', 'L', 'L'], engine: ['L'], cargo: ['M'], mining: [], utility: ['M', 'M', 'M', 'M'], thruster: ['L'] },
    thrusterId: 'mod_thruster_stock_l',   // PQ-176.01 stock manoeuvring set: exactly neutral until the bay is refitted
    package: {
      key: 'saucer-production-v1',
      assetId: 'sf.render.saucer-production-v1',
      runtimeAssetId: 'SF_SAUCER_PRODUCTION_V1',
      file: 'wholeships/saucer_production_v1.glb',
      lod1: 'wholeships/saucer_production_v1_lod1.glb',
      lod2: 'wholeships/saucer_production_v1_lod2.glb'
    },
    visualRecipe: {
      engineCount: 2,
      wingSpan: 0.8,
      panelCount: 12,
      detailLevel: 2,
      antennaCount: 1
    },
    roleSpec: {
      roleLabel: 'Inertialess Disc',
      flightClass: 'exotic',
      shortWhy: 'The inertialess field drive — right-angle turns, dime stops, and 520 mass that drags whatever it touches.',
      careerFit: {
        hauler: 0.6,
        hunter: 0.75,
        prospector: 0.35
      },
      primaryCareers: ['hunter', 'hauler'],
      opMassBias: 1.2,
      handlingBias: 1.15,
      thrustBias: 0.85,
      turnBias: 1.2,
      strengths: ['best-in-class authority per tonne', 'turret-mounted S arc', 'tow mass far above its class'],
      weaknesses: ['boost pool drains under sustained pressure', 'exotic tech gate and price', 'capacitor-bound drive'],
      upgradeAdjacency: [],
      counterRoles: ['sustained focus fire', 'capacitor pressure'],
      identityLine: 'It does not obey your momentum. It obeys you.',
      path: {
        id: 'path_inertialess_disc',
        signatureVerb: 'Stop on a dime, turn on the spot, and tow what outweighs the escorts.',
        counterplay: 'Sustained fire bleeds the 360 boost pool; a saucer that cannot dash is heavy prey.',
        kit: [
          { defId: 'wpn_gravity_well_m', count: 1 },
          { defId: 'wpn_momentum_sink_s', count: 1 },
          { defId: 'mod_massline_spool_m', count: 1 },
          { defId: 'mod_frame_coupler_m', count: 1 }
        ]
      }
    },
    visuals: {
      family: 'capital',
      proportions: { length: 1.0, halfWidth: 1.0, height: 0.35 },
      tiers: [
        { minTier: 0, name: 'Mk.I', hints: { plating: 'smooth', greeble: 0.6 } },
        { minTier: 16, name: 'Mk.II', hints: { plating: 'paneled', greeble: 0.9 } },
        { minTier: 32, name: 'Mk.III', hints: { plating: 'armored', greeble: 1.0 } },
      ],
      cockpit: null, bridge: [0.0, 0.55, 0.0],
      drill: null, cargoRows: 1, sensor: [0.0, 0.72, 0.0],
    },
  },
];

/**
 * The one hull registry lookup. Every consumer that resolves a player hull reads this map or
 * `shipDefinitionFor`; do not build another copy from SHIPS.
 */
export const SHIP_BY_ID = new Map(SHIPS.map((ship) => [ship.id, ship]));

/** The one-word trick of the hull an entity flies ('Reel', 'Burn', 'Bowl', 'Anchor'...), or null. */
export function shipTrickOf(entity) {
  return SHIP_BY_ID.get(entity?.data?.defId)?.signature?.verb ?? null;
}

const PER_INSTANCE_FIELDS = Object.freeze([
  'fittings', 'weapons', 'apparatus', 'alive', 'entityId', 'pos', 'rot', 'data', 'entity',
]);

// The authored record itself supplies the immutable defaults that are copied into a spawn.
export function shipDefinitionFor(defId) {
  const ship = SHIP_BY_ID.get(defId);
  if (!ship) throw new Error(`Unknown ship definition ${JSON.stringify(defId)}`);
  const pkg = ship.package;
  if (!ship.visuals || !ship.roleSpec || !ship.visualRecipe
      || !pkg || typeof pkg.key !== 'string' || !pkg.key
      || typeof pkg.file !== 'string' || !pkg.file
      || typeof pkg.runtimeAssetId !== 'string' || !pkg.runtimeAssetId
      || typeof ship.roleSpec.path?.id !== 'string'
      || !Array.isArray(ship.roleSpec.path?.kit)) {
    throw new Error(`Incomplete ship definition ${ship.id}`);
  }
  return ship;
}

// The compiler may receive a path relative to a working directory. Basenames
// must therefore be unambiguous across the whole player fleet.
const SHIP_BY_PACKAGE_BASENAME = new Map();
for (const ship of SHIPS) {
  const pkg = ship.package;
  for (const file of [pkg.file, pkg.lod1, pkg.lod2]) {
    if (!file) continue;
    const base = file.split('/').pop();
    if (SHIP_BY_PACKAGE_BASENAME.has(base)) throw new Error('Duplicate ship package basename ' + base);
    SHIP_BY_PACKAGE_BASENAME.set(base, ship);
  }
}

export function shipDefinitionForPackageFile(uri) {
  const base = String(uri || '').split(/[\\/]/).pop();
  return SHIP_BY_PACKAGE_BASENAME.get(base) || null;
}

/** Validate the static catalogue before any of it reaches flight. */
export function validateShipDefinitions(ships = SHIPS) {
  const errors = [];
  const ids = new Set();
  const packageKeys = new Set();
  const packageAssetIds = new Set();
  const packageFiles = new Set();
  const roleIds = new Set();
  for (const ship of ships) {
    const id = ship && ship.id;
    if (typeof id !== 'string' || !id) { errors.push('ship record missing id'); continue; }
    if (ids.has(id)) errors.push(`duplicate ship id ${id}`);
    ids.add(id);
    if (typeof ship.name !== 'string' || ship.name.length < 2) errors.push(`${id} missing name`);
    if (typeof ship.role !== 'string' || !ship.role) errors.push(`${id} missing role`);
    if (!Number.isFinite(ship.tier)) errors.push(`${id} missing tier`);
    // One hull, one rule: the block is shared by every ship of the class, so it must be read-only.
    if (ship.signature && (typeof ship.signature.verb !== 'string' || !Object.isFrozen(ship.signature)
      || Object.values(ship.signature).some((v) => v && typeof v === 'object' && !Object.isFrozen(v)))) {
      errors.push(`${id} signature needs a verb and must be frozen`);
    }
    for (const field of PER_INSTANCE_FIELDS) {
      if (Object.hasOwn(ship, field)) errors.push(`${id} static catalogue carries per-instance field ${field}`);
    }

    const visuals = ship.visuals;
    if (!visuals || typeof visuals !== 'object') errors.push(`${id} missing fitted visual recipe`);
    else {
      if (typeof visuals.family !== 'string' || !visuals.family) errors.push(`${id} visual recipe missing family`);
      if (!visuals.proportions || typeof visuals.proportions !== 'object') errors.push(`${id} visual recipe missing proportions`);
      if (!Array.isArray(visuals.tiers) || visuals.tiers.length === 0) errors.push(`${id} visual recipe missing tiers`);
      for (const [index, tier] of (visuals.tiers || []).entries()) {
        if (!tier || typeof tier.name !== 'string' || !tier.hints || typeof tier.hints !== 'object') {
          errors.push(`${id} visual tier ${index} is incomplete`);
        }
      }
    }

    const recipe = ship.visualRecipe;
    if (!recipe || typeof recipe !== 'object') errors.push(`${id} missing procedural render recipe`);
    else {
      for (const field of ['wingSpan', 'engineCount', 'panelCount', 'detailLevel', 'antennaCount']) {
        if (!Number.isFinite(recipe[field])) errors.push(`${id} render recipe missing ${field}`);
      }
    }

    const pkg = ship.package;
    if (!pkg || typeof pkg !== 'object') errors.push(`${id} missing cooked package binding`);
    else {
      for (const field of ['key', 'assetId', 'runtimeAssetId', 'file']) {
        if (typeof pkg[field] !== 'string' || !pkg[field]) errors.push(`${id} package missing ${field}`);
      }
      const hasLod1 = typeof pkg.lod1 === 'string' && pkg.lod1.length > 0;
      const hasLod2 = typeof pkg.lod2 === 'string' && pkg.lod2.length > 0;
      if (hasLod1 !== hasLod2) errors.push(`${id} package must declare both lod1 and lod2 or neither`);
      if (packageKeys.has(pkg.key)) errors.push(`duplicate package key ${pkg.key}`);
      if (packageAssetIds.has(pkg.assetId)) errors.push(`duplicate package assetId ${pkg.assetId}`);
      if (packageFiles.has(pkg.file)) errors.push(`duplicate package file ${pkg.file}`);
      packageKeys.add(pkg.key);
      packageAssetIds.add(pkg.assetId);
      packageFiles.add(pkg.file);
      for (const file of [pkg.lod1, pkg.lod2]) {
        if (file) { if (packageFiles.has(file)) errors.push(`duplicate package file ${file}`); packageFiles.add(file); }
      }
    }

    const role = ship.roleSpec;
    if (!role || typeof role !== 'object') errors.push(`${id} missing role definition`);
    else {
      for (const field of ['roleLabel', 'flightClass', 'shortWhy', 'identityLine']) {
        if (typeof role[field] !== 'string' || !role[field]) errors.push(`${id} role missing ${field}`);
      }
      for (const career of ['hauler', 'hunter', 'prospector']) {
        const score = role.careerFit && role.careerFit[career];
        if (!(Number.isFinite(score) && score >= 0 && score <= 1)) errors.push(`${id} role careerFit.${career} out of range`);
      }
      for (const bias of ['opMassBias', 'handlingBias', 'thrustBias', 'turnBias']) {
        const value = role[bias];
        if (!(Number.isFinite(value) && value >= 0.8 && value <= 1.2)) errors.push(`${id} role ${bias} outside safe band`);
      }
      for (const list of ['primaryCareers', 'strengths', 'weaknesses', 'upgradeAdjacency', 'counterRoles']) {
        if (!Array.isArray(role[list])) errors.push(`${id} role missing ${list}`);
      }
      const path = role.path;
      if (!path || typeof path !== 'object' || !path.id || !path.signatureVerb || !path.counterplay
          || !Array.isArray(path.kit) || path.kit.length < 2) {
        errors.push(`${id} role path is incomplete`);
      } else {
        if (roleIds.has(path.id)) errors.push(`duplicate role path id ${path.id}`);
        roleIds.add(path.id);
        for (const item of path.kit) {
          if (!item || typeof item.defId !== 'string' || !(Number.isInteger(item.count) && item.count > 0)) {
            errors.push(`${id} role path has an invalid kit entry`);
          }
        }
      }
    }
  }
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors), shipCount: ids.size });
}

// Save metadata keeps hull IDs. Prefer the authored name and retain a readable fallback for older IDs.
export function shipDisplayName(id) {
  if (!id) return '';
  const ship = SHIP_BY_ID.get(id);
  if (ship) return ship.name;
  return String(id).replace(/^ship_/, '').split(/[\s_]+/).filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}
