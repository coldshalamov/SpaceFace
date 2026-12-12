import { SECTOR_PALETTE_CLASSES } from './sectors.js';
import { BOLUS_PALETTE } from './theBolus.js';

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

function freezeProfile(profile) { return deepFreeze(profile); }

const DEFAULT_BACKGROUND_COMPOSITION = deepFreeze({
  planetChance: 0.35,
  wormholeChance: 0.18,
  ringChance: 0.45,
  cometInterval: [25, 70],
  signatureHero: null,
  planetTypes: null, // null = the classic gas/rocky/ice roll; else the allowed procedural types
});

// Structure profile independently controls density/composition — not a tint swap.
const DEFAULT_STRUCTURE = deepFreeze({
  recipeId: 'core_trade_constellation',
  starDensity: 1.0,
  clusterCount: 6,
  clusterStrength: 1.0,
  voidFloor: 0.10,
  flareDensity: 1.0,
  structureKind: 'sparse_wisps',
  maxCoverage: 0.18,
  regionLo: 0.58,
  regionHi: 0.78,
  warp: 0.28,
  dustAmt: 0.55,
  l1Alpha: 0.42,
  l2Alpha: 0.08,
  bandCenter: 0.42,
  bandWidth: 0.16,
  bandAngle: 0.35,
  landmarkBias: 'planet',
});

// Palette-family profiles. Way-of-life sectors layer their own rig on these (PER_SECTOR_RIGS).
const SECTOR_FAMILY_PROFILES = Object.freeze({
  helios_core: freezeProfile({
    id: 'helios_core',
    skyPalette: 'AZURE',
    // Broad sunlight and cool planet bounce reveal the painted fleet without filling its
    // mechanical recesses. The rim describes the silhouette against the dark stellar field.
    lighting: { ambient: 0.16, key: 3.4, rim: 1.72, fill: 0.55 },
    background: {
      // The original stellar island and ringed planet remain the landmarks. The painted
      // estuary is distant atmosphere around them, held below the lit machinery — dimmed and
      // desaturated (owner 2026-10-27: the amber clouds carried more weight than gameplay, so
      // the accent drops further; the planet itself is receded in spaceBackground's planet style).
      paintedSky: { plate: 'helios-amber-estuary', strength: 0.30, parallax: 0.003, saturation: 1.0 },
      // §22.5 C6 — the sector's baked sky backdrop (vm-drop/sector-skies). It substitutes the
      // procedural composite base under everything: the paintedSky accent plate, the star
      // associations and the bodies still draw over it. `sky` is the deep-field mood named by
      // background.structure.recipeId; resolveBackgroundSky clamps the fields.
      sky: { plate: 'sky-helios-orbital-void', strength: 1.0, parallax: 0.002 },
      intensity: 0.57,
      nebulaOpacity: 0.0,
      structure: {
        ...DEFAULT_STRUCTURE,
        recipeId: 'helios_orbital_void',
        structureKind: 'void',
        // Stellar associations retain fine scale over the broad painted shapes.
        starDensity: 1.12,
        clusterCount: 8,
        clusterStrength: 1.05,
        voidFloor: 0.12,
        flareDensity: 1.25,
        maxCoverage: 0.04,
        regionLo: 0.70,
        regionHi: 0.92,
        warp: 0.18,
        dustAmt: 0.08,
        l1Alpha: 0.0,
        l2Alpha: 0.0,
        bandAngle: 0.42,
        landmarkBias: 'planet',
      },
      composition: {
        // The signature ringed giant is the ONLY sky body Helios shows — no procedural planets
        // dilute it, and no second body can drift into the trade-hub opening frame.
        planetChance: 0.0,
        wormholeChance: 0.0,
        ringChance: 0.0,
        cometInterval: [32, 68],
        // Screen-safe upper-right limb; placement is projection-aware (not XZ offset guess).
        signatureHero: {
          // 1.35 times the original 0.28 diameter, placed in the upper-right sky.
          kind: 'planet', type: 'gas', ring: true, frac: 0.378,
          offset: [0.18, 0.16],
          screenNdc: [0.68, 0.42],
          // One sun: renderer._aimKeyLightAtSignatureHero places the key on this hero's authored
          // screen side (world x = +ndcX, world z = -ndcY). The 60° chase camera's real screen basis
          // is right = -X, up = +Z, and the key rides 96 WU above the flight plane, so its projected
          // screen direction is (-0.996, -0.093), not the old flat (-0.85, 0.53) proxy. The terminator
          // follows that key just above the horizon; the small upward residual is the key's height,
          // not a second sun. test/x1-one-sun.test.mjs computes this for every PROFILE_BY_ID hero.
          lightAngle: 3.05, ringTilt: 0.16,
        },
      },
    },
    // Exposure a touch under 1.0 (owner 2026-10-27): the backdrop-heavy frame sits slightly
    // darker so lit hulls and emissives pop without any rig change.
    post: { exposure: 1.02, bloomStrengthScale: 1.0, bloomThresholdBias: 0.0 },
  }),
  core: freezeProfile({
    id: 'core',
    skyPalette: 'AZURE',
    lighting: { ambient: 0.15, key: 2.8, rim: 1.40, fill: 0.42 },
    background: {
      intensity: 0.52,
      // Authored star associations/landmarks carry the composition; no procedural full-field veil.
      nebulaOpacity: 0.0,
      // The Lantern shelf: an offline-baked plate with one dominant lit mass upper-right, a far
      // companion upper-left and an explicit protected void over the lower-left play corridor.
      // It is authored art, not a wash — the bake refuses to ship over its composition budget.
      paintedSky: { plate: 'core-lantern-shelf', strength: 0.16, parallax: 0.0032, saturation: 0.70 },
      // Baked core sky under the Lantern shelf accent (vm-drop/sector-skies).
      sky: { plate: 'sky-core-trade-constellation', strength: 1.0, parallax: 0.002 },
      structure: {
        ...DEFAULT_STRUCTURE,
        recipeId: 'core_trade_constellation',
        structureKind: 'sparse_wisps',
        starDensity: 0.95,
        clusterStrength: 0.8,
        maxCoverage: 0.10,
        regionLo: 0.64,
        regionHi: 0.84,
        warp: 0.22,
        dustAmt: 0.22,
        l1Alpha: 0.19,
        l2Alpha: 0.04,
      },
      composition: {
        // Rings are Helios's motif — in generic core space a ringed roll is rare.
        planetChance: 0.30, wormholeChance: 0.06, ringChance: 0.18,
        cometInterval: [30, 72], signatureHero: null,
      },
    },
    post: { exposure: 0.99, bloomStrengthScale: 1.0, bloomThresholdBias: 0.0 },
  }),
  belt: freezeProfile({
    id: 'belt',
    skyPalette: 'EMBER',
    lighting: { ambient: 0.15, key: 2.75, rim: 1.35, fill: 0.40 },
    background: {
      intensity: 0.49,
      // The broken dust lane is explicit geometry with authored silhouette and occlusion.
      nebulaOpacity: 0.0,
      // The ochre shoal answers this region's own recipe: one warm mass broken into pieces by dark
      // lanes, sitting clear of the amber stellar river the star formation already draws overhead.
      paintedSky: { plate: 'belt-ochre-shoal', strength: 0.16, parallax: 0.0034, saturation: 0.68 },
      // Baked belt sky under the ochre-shoal accent (vm-drop/sector-skies).
      sky: { plate: 'sky-belt-broken-dust-lane', strength: 1.0, parallax: 0.002 },
      structure: {
        ...DEFAULT_STRUCTURE,
        recipeId: 'belt_broken_dust_lane',
        structureKind: 'dust_lanes',
        starDensity: 1.05,
        clusterCount: 7,
        clusterStrength: 0.9,
        voidFloor: 0.09,
        maxCoverage: 0.16,
        regionLo: 0.55,
        regionHi: 0.74,
        warp: 0.34,
        dustAmt: 0.6,
        l1Alpha: 0.32,
        l2Alpha: 0.06,
        landmarkBias: 'flare',
      },
      composition: {
        // A debris belt carries dull planetoids, never the clip-art ringed giant.
        planetChance: 0.22, wormholeChance: 0.045, ringChance: 0.0,
        planetTypes: ['rocky'],
        cometInterval: [22, 58], signatureHero: null,
      },
    },
    post: { exposure: 0.97, bloomStrengthScale: 1.0, bloomThresholdBias: 0.0 },
  }),
  fringe: freezeProfile({
    id: 'fringe',
    skyPalette: 'CRIMSON',
    // Slightly stronger key/rim/fill so station + long-ship keep two readable planes.
    lighting: { ambient: 0.13, key: 3.10, rim: 1.50, fill: 0.38 },
    background: {
      intensity: 0.65,
      // Full-field L1/L2 contribution forced off — macro geometry + stars only.
      nebulaOpacity: 0.0,
      // Deliberately NO painted plate. The fringe's identity is the tidal filament and the blue
      // flocculent spiral against empty sky; giving every region a plate would make the feature a
      // uniform veil, which is the thing it exists to avoid. A region with no plate loads nothing.
      // The `sky` base is a different layer from the accent plates: the fringe's own baked tidal
      // filament IS the backdrop, so "no accent plate" stays true while the region still shows its
      // authored sky (vm-drop/sector-skies).
      paintedSky: null,
      sky: { plate: 'sky-fringe-tidal-filament', strength: 1.0, parallax: 0.002 },
      structure: {
        ...DEFAULT_STRUCTURE,
        recipeId: 'fringe_tidal_filament',
        structureKind: 'ion_filaments',
        starDensity: 1.18,
        clusterCount: 9,
        clusterStrength: 1.45,
        voidFloor: 0.08,
        flareDensity: 0.9,
        maxCoverage: 0.12,
        regionLo: 0.70,
        regionHi: 0.95,
        warp: 0.20,
        dustAmt: 0.0,
        l1Alpha: 0.0,
        l2Alpha: 0.0,
        bandCenter: 0.40,
        bandWidth: 0.10,
        bandAngle: -0.72,
        landmarkBias: 'flare',
      },
      composition: {
        planetChance: 0.10, wormholeChance: 0.0, ringChance: 0.0,
        planetTypes: ['rocky'],
        cometInterval: [18, 52],
        // Rocky body left-upper; macro ribbon sits elsewhere (upper-right safe NDC).
        signatureHero: {
          kind: 'planet', type: 'rocky', ring: false, frac: 0.13,
          offset: [-0.28, 0.16],
          screenNdc: [-0.42, 0.28],
          // Aimed key: atan2(0.28, 0.42) — the sun sits on the same screen side as this body.
          lightAngle: 0.588, ringTilt: 0,
        },
      },
    },
    post: { exposure: 0.96, bloomStrengthScale: 1.0, bloomThresholdBias: 0.0 },
  }),
  anomaly: freezeProfile({
    id: 'anomaly',
    skyPalette: 'ION',
    lighting: { ambient: 0.15, key: 2.40, rim: 1.40, fill: 0.36 },
    background: {
      intensity: 0.55,
      // Local electromagnetic scar + wormhole replace the former fullscreen violet wash.
      nebulaOpacity: 0.0,
      // Still not a wash: the cold halo is two shell arcs and one knot, with a second protected
      // void over the right half so the live wormhole owns that patch of sky uncontested.
      paintedSky: { plate: 'anomaly-cold-halo', strength: 0.14, parallax: 0.0030, saturation: 0.72 },
      // Baked anomaly sky under the cold-halo accent (vm-drop/sector-skies).
      sky: { plate: 'sky-anomaly-electromagnetic-scar', strength: 1.0, parallax: 0.002 },
      structure: {
        ...DEFAULT_STRUCTURE,
        recipeId: 'anomaly_electromagnetic_scar',
        structureKind: 'ion_filaments',
        starDensity: 0.7,
        clusterCount: 3,
        clusterStrength: 1.1,
        voidFloor: 0.04,
        maxCoverage: 0.22,
        regionLo: 0.50,
        regionHi: 0.70,
        warp: 0.48,
        dustAmt: 0.28,
        l1Alpha: 0.36,
        l2Alpha: 0.09,
        landmarkBias: 'wormhole',
      },
      composition: {
        // The scar's own bodies are cold: ice and rock, no gas giants, rings rare.
        planetChance: 0.18, wormholeChance: 0.42, ringChance: 0.30,
        planetTypes: ['ice', 'rocky'],
        cometInterval: [12, 38],
        signatureHero: {
          kind: 'planet', type: 'ice', ring: true, frac: 0.13,
          offset: [-0.18, 0.28], screenNdc: [-0.48, 0.22],
          // Aimed key: atan2(0.22, 0.48); the old -1.4 read as a lower/opposite sun.
          lightAngle: 0.430, ringTilt: -0.4,
        },
      },
    },
    post: { exposure: 0.97, bloomStrengthScale: 1.0, bloomThresholdBias: 0.0 },
  }),
  // The sixth sky. Tethys is a junction, not a second Helios: one galactic spur, no hero planet,
  // no painted plate. Exactly this profile carries the galaxy.
  tethys: freezeProfile({
    id: 'tethys',
    galaxyPlate: true,
    skyPalette: 'AZURE',
    lighting: { ambient: 0.12, key: 2.55, rim: 1.30, fill: 0.35 },
    background: {
      intensity: 0.39,
      nebulaOpacity: 0.0,
      paintedSky: null,
      // The galaxy plate is Tethys's alone (§22.5 C6 row law): `sky-galactic-spur` is the single
      // galaxy-allowed image in the drop, and `galaxyPlate` marks this profile as the one carrying
      // it — the tabletop identity keeps reading `galaxy`, not `painted_plate`.
      sky: { plate: 'sky-galactic-spur', strength: 1.0, parallax: 0.002 },
      structure: {
        ...DEFAULT_STRUCTURE,
        recipeId: 'galactic_spur',
        structureKind: 'galactic_band',
        starDensity: 0.82,
        clusterCount: 4,
        clusterStrength: 0.85,
        voidFloor: 0.14,
        flareDensity: 0.55,
        maxCoverage: 0.16,
        regionLo: 0.46,
        regionHi: 0.62,
        warp: 0.16,
        dustAmt: 0.10,
        l1Alpha: 0.14,
        l2Alpha: 0.03,
        bandCenter: 0.52,
        bandWidth: 0.08,
        bandAngle: 0.18,
        landmarkBias: 'none',
      },
      composition: {
        planetChance: 0,
        wormholeChance: 0,
        ringChance: 0,
        cometInterval: [40, 90],
        signatureHero: null,
      },
    },
    post: { exposure: 0.96, bloomStrengthScale: 1.0, bloomThresholdBias: 0.0 },
  }),
  // The Bolus is a wet interior, not a seventh copy of a family plate. No baked backdrop:
  // the trade-constellation, tidal-filament, dust-lane, scar and galactic plates stay with
  // their own regions. The throat's stars are viscera_wet_throat.
  viscera: freezeProfile({
    id: 'viscera',
    skyPalette: 'CRIMSON',
    lighting: {
      ambient: 0.16, key: 2.50, rim: 1.15, fill: 0.38,
      keyColor: BOLUS_PALETTE.key,
      fillColor: BOLUS_PALETTE.fill,
      rimColor: BOLUS_PALETTE.rim,
      ambientColor: BOLUS_PALETTE.ambient,
    },
    background: {
      intensity: 0.29,
      nebulaOpacity: 0.0,
      paintedSky: null,
      sky: null,
      structure: {
        ...DEFAULT_STRUCTURE,
        recipeId: 'viscera_wet_throat',
        structureKind: 'dust_lanes',
        starDensity: 0.42,
        clusterCount: 2,
        clusterStrength: 0.40,
        voidFloor: 0.24,
        flareDensity: 0.30,
        maxCoverage: 0.06,
        regionLo: 0.42,
        regionHi: 0.58,
        warp: 0.46,
        dustAmt: 0.72,
        l1Alpha: 0.08,
        l2Alpha: 0.02,
        bandCenter: 0.50,
        bandWidth: 0.10,
        bandAngle: 0.04,
        landmarkBias: 'none',
      },
      composition: {
        planetChance: 0,
        wormholeChance: 0,
        ringChance: 0,
        cometInterval: [80, 150],
        signatureHero: null,
      },
    },
    post: { exposure: 0.94, bloomStrengthScale: 1.0, bloomThresholdBias: 0.0 },
  }),
  // PLACES-1 (INV-25 item 2) — the icy fringe. The plain fringe keeps its CRIMSON tidal
  // filament; Haumea Rift, Eris Margin and Nereid Shoal share this sky instead: one broad pale
  // ice sheet sheared by dark rift cracks, an AZURE procedural tint, and the fringe's own
  // grammar of a deliberately plateless accent layer — the baked backdrop IS the region's sky.
  pale_ice: freezeProfile({
    id: 'pale_ice',
    skyPalette: 'AZURE',
    lighting: { ambient: 0.14, key: 2.85, rim: 1.55, fill: 0.36 },
    background: {
      intensity: 0.55,
      nebulaOpacity: 0.0,
      paintedSky: null,
      sky: { plate: 'sky-fringe-pale-ice-shelf', strength: 1.0, parallax: 0.002 },
      structure: {
        ...DEFAULT_STRUCTURE,
        recipeId: 'fringe_pale_ice_shelf',
        structureKind: 'sparse_wisps',
        starDensity: 1.0,
        clusterCount: 6,
        clusterStrength: 1.0,
        voidFloor: 0.10,
        flareDensity: 0.8,
        maxCoverage: 0.10,
        regionLo: 0.62,
        regionHi: 0.84,
        warp: 0.24,
        dustAmt: 0.12,
        l1Alpha: 0.10,
        l2Alpha: 0.02,
        bandCenter: 0.44,
        bandWidth: 0.12,
        bandAngle: -0.5,
        landmarkBias: 'planet',
      },
      composition: {
        planetChance: 0.10, wormholeChance: 0.0, ringChance: 0.0,
        planetTypes: ['ice', 'rocky'],
        cometInterval: [20, 56],
        // One white ice world with a thin ring hangs over the shelf — the family's shared hero,
        // exactly as every plain fringe sector shares the family's rocky body.
        signatureHero: {
          kind: 'planet', type: 'ice', ring: true, frac: 0.13,
          offset: [-0.26, 0.20], screenNdc: [-0.42, 0.30],
          // Aimed key: atan2(0.30, 0.42) — the sun sits on the body's own screen side.
          lightAngle: 0.620, ringTilt: -0.35,
        },
      },
    },
    post: { exposure: 0.96, bloomStrengthScale: 1.0, bloomThresholdBias: 0.0 },
  }),
});

// Way-of-life sectors get their own rig instead of sharing the palette-class fallback: the mood
// lives in the KEY colour (tinted near warm white, per COLOR_LIGHTING_STANDARD §2) plus a tuned
// fill bounce. `keyColor`/`fillColor`/`rimColor`/`ambientColor` override the palette hex for that
// one channel; the sky composition/post blocks stay inherited from the family profile until the
// sector earns a bespoke sky of its own.
const PER_SECTOR_RIGS = Object.freeze({
  // Vesta Forge runs hot: orange-white key and a warm floor bounce off the smelter glare. Its sky
  // body is a barren rock slagged low off the play side — no gas giants in a working forge belt.
  sector_vesta_forge: { base: 'belt', id: 'vesta_forge',
    lighting: { ambient: 0.14, key: 3.30, rim: 1.45, fill: 0.44, keyColor: 0xffc98f, fillColor: 0xd09a6a },
    composition: {
      planetChance: 0.10, ringChance: 0, planetTypes: ['rocky'],
      signatureHero: {
        kind: 'planet', type: 'rocky', ring: false, frac: 0.12,
        offset: [0.3, 0.2], screenNdc: [0.44, 0.30],
        // Aimed key: atan2(0.30, -0.44). The old -0.6 was the opposite limb (-0.999 dot).
        lightAngle: 2.542, ringTilt: 0,
      },
    } },
  // Pallas Drift runs cold: blue-white key, minimal bounce — an ice body hangs over the drift.
  sector_pallas_drift: { base: 'fringe', id: 'pallas_drift',
    lighting: { ambient: 0.13, key: 2.90, rim: 1.55, fill: 0.35, keyColor: 0xd9e6ff, fillColor: 0x9fb4d8 },
    composition: {
      planetChance: 0.08, ringChance: 0, planetTypes: ['ice', 'rocky'],
      signatureHero: {
        kind: 'planet', type: 'ice', ring: false, frac: 0.12,
        offset: [-0.3, 0.2], screenNdc: [-0.46, 0.30],
        // Aimed key: atan2(0.30, 0.46) — same side as the body's screenNdc.
        lightAngle: 0.578, ringTilt: 0,
      },
    } },
  // Sker Haven: sodium yard light over the throne works — amber key. The Throne itself is the
  // in-world landmark; the sky keeps only sparse rocks, no hero.
  sector_sker_haven: { base: 'fringe', id: 'sker_haven',
    lighting: { ambient: 0.14, key: 3.00, rim: 1.45, fill: 0.40, keyColor: 0xffb45e, fillColor: 0xc98d5c },
    composition: {
      planetChance: 0.08, ringChance: 0, planetTypes: ['rocky'], signatureHero: null,
    } },
  // Ceres belt: dusty neutral sun — desaturated warm-white key, rock-dust bounce. The dwarf
  // planet itself hangs dim upper-left, the only world in the wreck field's sky.
  sector_ceres_belt: { base: 'belt', id: 'ceres_belt',
    lighting: { ambient: 0.15, key: 2.75, rim: 1.35, fill: 0.40, keyColor: 0xf0e2c8, fillColor: 0xb8a48f },
    composition: {
      planetChance: 0, ringChance: 0,
      signatureHero: {
        kind: 'planet', type: 'rocky', ring: false, frac: 0.11,
        offset: [-0.28, 0.18], screenNdc: [-0.44, 0.28],
        // Aimed key: atan2(0.28, 0.44) — the sun sits on the body's own screen side.
        lightAngle: 0.567, ringTilt: 0,
      },
    } },
  // Dione Lane: a working apron, not a showroom — cool inspection-floodlight key with a warm
  // repair-berth bounce off the lane floor (EC-S04's own dressing: "inspection floodlight
  // cones and lower warm repair light"). Niner Bastion and the gate ring are the in-world
  // landmarks, so like Sker the sky keeps only sparse rock and no hero; a customs-swept lane
  // rolls fewer bodies than open core space and none of Helios's ring motif.
  sector_dione_lane: { base: 'core', id: 'dione_lane',
    lighting: { ambient: 0.14, key: 3.05, rim: 1.50, fill: 0.42, keyColor: 0xdfe9ff, fillColor: 0xc9a06e },
    composition: {
      planetChance: 0.14, wormholeChance: 0.04, ringChance: 0,
      planetTypes: ['rocky'], cometInterval: [36, 84], signatureHero: null,
    } },
  // PLACES-1 (INV-25 item 1) — the three story sectors that had no profile row, following the
  // Ceres/Dione precedent: their own rig (key/fill colour, hero body, planetTypes) over the
  // family frame, so no story sector shares a family look.
  // Io Reach is a working parcel frontier, not neon noir: a sulfur-gold Reach-shop key with a
  // burnt-rust bounce, the Wreck Cathedral's vigil amber in the fill. Its sky body is the
  // sector's own slagged volcanic rock — burned pins and burned moons.
  sector_io_reach: { base: 'fringe', id: 'io_reach',
    lighting: { ambient: 0.14, key: 3.05, rim: 1.50, fill: 0.42, keyColor: 0xffd98f, fillColor: 0xc08a62 },
    composition: {
      planetChance: 0.10, ringChance: 0, planetTypes: ['rocky'],
      signatureHero: {
        kind: 'planet', type: 'rocky', ring: false, frac: 0.12,
        offset: [0.28, 0.18], screenNdc: [0.40, 0.24],
        // Aimed key: atan2(0.24, -0.40) — the sun sits on the body's own screen side.
        lightAngle: 2.601, ringTilt: 0,
      },
    } },
  // Charon Expanse reads as the cold belt its own barks describe ("the hull reads warm in a
  // cold belt"): a steel-white key, slate bounce, the Shatterstone hanging dim as the only
  // world in a dead convoy's sky.
  sector_charon_expanse: { base: 'belt', id: 'charon_expanse',
    lighting: { ambient: 0.15, key: 2.70, rim: 1.40, fill: 0.38, keyColor: 0xdfe9f2, fillColor: 0x8fa0b4 },
    composition: {
      planetChance: 0.10, ringChance: 0, planetTypes: ['rocky', 'ice'],
      signatureHero: {
        kind: 'planet', type: 'rocky', ring: false, frac: 0.11,
        offset: [-0.28, 0.17], screenNdc: [-0.40, 0.26],
        // Aimed key: atan2(0.26, 0.40) — same side as the body's screenNdc.
        lightAngle: 0.576, ringTilt: 0,
      },
    } },
  // Ashfall Reach, the endgame: the Roaming Burn's far face replaces the anomaly's ION scar
  // (its own baked backdrop, the cold-halo accent dropped — the violet halo belongs to the
  // Veil), an ember key over ash, rare wormholes for a raider hellhole, and one scoured dead
  // world in the sky.
  sector_ashfall_reach: { base: 'anomaly', id: 'ashfall_reach',
    lighting: { ambient: 0.15, key: 2.55, rim: 1.45, fill: 0.38, keyColor: 0xff9d62, fillColor: 0x6f5148 },
    sky: { plate: 'sky-ashfall-burn-front', strength: 1.0, parallax: 0.002 },
    paintedSky: null,
    composition: {
      planetChance: 0.12, wormholeChance: 0.08, ringChance: 0,
      planetTypes: ['rocky'], cometInterval: [14, 42],
      signatureHero: {
        kind: 'planet', type: 'rocky', ring: false, frac: 0.13,
        offset: [-0.30, 0.16], screenNdc: [-0.44, 0.24],
        // Aimed key: atan2(0.24, 0.44) — same side as the body's screenNdc.
        lightAngle: 0.500, ringTilt: 0,
      },
    } },
  // C24 — the ten remaining frontier sectors, each with its own authored rig so no frontier
  // sector falls back to a shared family tint. Every hero lightAngle is atan2(ndcY, -ndcX) —
  // the same side as the body's authored screenNdc (test/x1-one-sun.test.mjs).
  // Nyx March: a quiet customs fence — cool violet-indigo light, sharp rim, sparse rocks, no hero.
  sector_nyx_march: { base: 'fringe', id: 'nyx_march',
    lighting: { ambient: 0.13, key: 2.85, rim: 1.70, fill: 0.35, keyColor: 0xc8c4f2, fillColor: 0x7a74a8 },
    composition: {
      planetChance: 0.06, ringChance: 0, planetTypes: ['rocky'], signatureHero: null,
    } },
  // Hyperion Cut: oxidized rust-amber sunlight through ancient wreck-dust, dusty rocky hero upper-left.
  sector_hyperion_cut: { base: 'belt', id: 'hyperion_cut',
    lighting: { ambient: 0.15, key: 2.90, rim: 1.40, fill: 0.42, keyColor: 0xf2b27a, fillColor: 0xa8765a },
    composition: {
      planetChance: 0.10, ringChance: 0, planetTypes: ['rocky'],
      signatureHero: {
        kind: 'planet', type: 'rocky', ring: false, frac: 0.12,
        offset: [-0.28, 0.18], screenNdc: [-0.46, 0.28],
        lightAngle: 0.547, ringTilt: 0,
      },
    } },
  // Kepler Scar: harsh high-contrast desert glare — bleached-amber key, deep cool shadow bounce.
  sector_kepler_scar: { base: 'belt', id: 'kepler_scar',
    lighting: { ambient: 0.12, key: 3.45, rim: 1.55, fill: 0.35, keyColor: 0xffe0b0, fillColor: 0x5a6e8c },
    composition: {
      planetChance: 0.10, ringChance: 0, planetTypes: ['rocky'],
      signatureHero: {
        kind: 'planet', type: 'rocky', ring: false, frac: 0.12,
        offset: [0.30, 0.17], screenNdc: [0.48, 0.26],
        lightAngle: 2.645, ringTilt: 0,
      },
    } },
  // Orcus Shadow: deep eclipse light — pale silver-slate key, dim icy fill, large shadowed ice world.
  sector_orcus_shadow: { base: 'anomaly', id: 'orcus_shadow',
    lighting: { ambient: 0.12, key: 2.30, rim: 1.50, fill: 0.35, keyColor: 0xcdd6e4, fillColor: 0x5e7488 },
    composition: {
      planetChance: 0.08, ringChance: 0, planetTypes: ['ice'],
      signatureHero: {
        kind: 'planet', type: 'ice', ring: false, frac: 0.15,
        offset: [-0.28, 0.20], screenNdc: [-0.42, 0.30],
        lightAngle: 0.620, ringTilt: 0,
      },
    } },
  // Rhea Cinder: furnace-cinder orange key with dark soot fill over a glowing slag belt.
  sector_rhea_cinder: { base: 'belt', id: 'rhea_cinder',
    lighting: { ambient: 0.13, key: 3.10, rim: 1.45, fill: 0.35, keyColor: 0xff9a52, fillColor: 0x4e3c34 },
    composition: {
      planetChance: 0.10, ringChance: 0, planetTypes: ['rocky'],
      signatureHero: {
        kind: 'planet', type: 'rocky', ring: false, frac: 0.12,
        offset: [0.28, 0.16], screenNdc: [0.44, 0.24],
        lightAngle: 2.642, ringTilt: 0,
      },
    } },
  // Phoebe Echo: cool teal-cyan echo light over a ringed ice body — a quiet harbor.
  sector_phoebe_echo: { base: 'anomaly', id: 'phoebe_echo',
    lighting: { ambient: 0.14, key: 2.70, rim: 1.50, fill: 0.36, keyColor: 0xa8e4e0, fillColor: 0x4f7a86 },
    composition: {
      planetChance: 0.08, ringChance: 0, planetTypes: ['ice'],
      signatureHero: {
        kind: 'planet', type: 'ice', ring: true, frac: 0.13,
        offset: [-0.28, 0.18], screenNdc: [-0.46, 0.28],
        lightAngle: 0.547, ringTilt: 0.14,
      },
    } },
  // Proteus Well: deep-well teal-blue key with heavy deep-sea slate bounce, dim gas giant.
  sector_proteus_well: { base: 'fringe', id: 'proteus_well',
    lighting: { ambient: 0.13, key: 2.60, rim: 1.45, fill: 0.44, keyColor: 0x7ec4d8, fillColor: 0x3c5468 },
    composition: {
      planetChance: 0.08, ringChance: 0, planetTypes: ['gas', 'ice'],
      signatureHero: {
        kind: 'planet', type: 'gas', ring: false, frac: 0.13,
        offset: [0.28, 0.17], screenNdc: [0.46, 0.26],
        lightAngle: 2.627, ringTilt: 0,
      },
    } },
  // Triton Wake: crisp glacial cyan-white key over deep blue void, icy moon upper-left.
  sector_triton_wake: { base: 'anomaly', id: 'triton_wake',
    lighting: { ambient: 0.12, key: 2.85, rim: 1.60, fill: 0.35, keyColor: 0xd8f2fa, fillColor: 0x3e5a78 },
    composition: {
      planetChance: 0.08, ringChance: 0, planetTypes: ['ice'],
      signatureHero: {
        kind: 'planet', type: 'ice', ring: false, frac: 0.12,
        offset: [-0.28, 0.17], screenNdc: [-0.44, 0.26],
        lightAngle: 0.533, ringTilt: 0,
      },
    } },
  // Eunomia Gulf: a wide legal gulf — warm tungsten-sodium key, cool dusk fill, wide quiet sky, no hero.
  sector_eunomia_gulf: { base: 'fringe', id: 'eunomia_gulf',
    lighting: { ambient: 0.15, key: 2.95, rim: 1.40, fill: 0.42, keyColor: 0xffc47e, fillColor: 0x7e8aa0 },
    composition: {
      planetChance: 0.08, ringChance: 0, planetTypes: ['rocky'], signatureHero: null,
    } },
  // Sedna Dark: the deepest rim darkness — dim distant starlight, deep indigo bounce, a faint far ice world.
  sector_sedna_dark: { base: 'anomaly', id: 'sedna_dark',
    lighting: { ambient: 0.12, key: 2.35, rim: 1.55, fill: 0.35, keyColor: 0xb9c4e0, fillColor: 0x3c4270 },
    composition: {
      planetChance: 0.06, ringChance: 0, planetTypes: ['ice'],
      signatureHero: {
        kind: 'planet', type: 'ice', ring: false, frac: 0.10,
        offset: [0.28, 0.20], screenNdc: [0.42, 0.30],
        lightAngle: 2.522, ringTilt: 0,
      },
    } },
});

const DERIVED_PROFILES = {};
for (const rig of Object.values(PER_SECTOR_RIGS)) {
  const base = SECTOR_FAMILY_PROFILES[rig.base];
  DERIVED_PROFILES[rig.id] = freezeProfile({
    ...base,
    id: rig.id,
    lighting: rig.lighting,
    // A sector may fork only the hero/composition grammar while sharing the family's baked sky
    // (structure, painted plate, intensity) — the shared sub-objects stay frozen references.
    // A rig may also name its OWN baked backdrop (`sky`, PLACES-1: Ashfall's burn front) and
    // drop the family accent plate (`paintedSky: null`) when the family's halo belongs to
    // another region; both override only the named layer, everything else stays inherited.
    background: (rig.composition || rig.sky !== undefined || rig.paintedSky !== undefined)
      ? {
        ...base.background,
        ...(rig.sky !== undefined ? { sky: rig.sky } : {}),
        ...(rig.paintedSky !== undefined ? { paintedSky: rig.paintedSky } : {}),
        ...(rig.composition
          ? { composition: { ...base.background.composition, ...rig.composition } }
          : {}),
      }
      : base.background,
  });
}

export const SECTOR_VISUAL_PROFILES = Object.freeze({
  ...SECTOR_FAMILY_PROFILES,
  ...DERIVED_PROFILES,
});

const PROFILE_BY_NEBULA_TINT = new Map([
  [SECTOR_PALETTE_CLASSES.core.nebulaTint, SECTOR_VISUAL_PROFILES.core],
  [SECTOR_PALETTE_CLASSES.belt.nebulaTint, SECTOR_VISUAL_PROFILES.belt],
  [SECTOR_PALETTE_CLASSES.fringe.nebulaTint, SECTOR_VISUAL_PROFILES.fringe],
  [SECTOR_PALETTE_CLASSES.anomaly.nebulaTint, SECTOR_VISUAL_PROFILES.anomaly],
  [BOLUS_PALETTE.nebulaTint, SECTOR_VISUAL_PROFILES.viscera],
]);

export const PROFILE_BY_ID = new Map([
  ['sector_the_bolus', SECTOR_VISUAL_PROFILES.viscera],
  ['sector_helios_prime', SECTOR_VISUAL_PROFILES.helios_core],
  ['sector_tethys_junction', SECTOR_VISUAL_PROFILES.tethys],
  // PLACES-1 (INV-25 items 1+2) — Io reaches its own rig instead of the plain fringe family;
  // Charon and Ashfall get rows at all (they previously fell through the palette-tint
  // fallback, Ashfall literally showing the Veil's sky); the icy-fringe three map to the
  // pale-ice family so eight sectors no longer share the CRIMSON plate.
  ['sector_io_reach', SECTOR_VISUAL_PROFILES.io_reach],
  ['sector_ceres_belt', SECTOR_VISUAL_PROFILES.ceres_belt],
  ['sector_dione_lane', SECTOR_VISUAL_PROFILES.dione_lane],
  ['sector_vesta_forge', SECTOR_VISUAL_PROFILES.vesta_forge],
  ['sector_pallas_drift', SECTOR_VISUAL_PROFILES.pallas_drift],
  ['sector_sker_haven', SECTOR_VISUAL_PROFILES.sker_haven],
  ['sector_charon_expanse', SECTOR_VISUAL_PROFILES.charon_expanse],
  ['sector_ashfall_reach', SECTOR_VISUAL_PROFILES.ashfall_reach],
  ['sector_haumea_rift', SECTOR_VISUAL_PROFILES.pale_ice],
  ['sector_eris_margin', SECTOR_VISUAL_PROFILES.pale_ice],
  ['sector_nereid_shoal', SECTOR_VISUAL_PROFILES.pale_ice],
  ['sector_veil_nebula', SECTOR_VISUAL_PROFILES.anomaly],
  // C24 — every remaining frontier sector resolves through its own explicit profile row.
  ['sector_nyx_march', SECTOR_VISUAL_PROFILES.nyx_march],
  ['sector_hyperion_cut', SECTOR_VISUAL_PROFILES.hyperion_cut],
  ['sector_kepler_scar', SECTOR_VISUAL_PROFILES.kepler_scar],
  ['sector_orcus_shadow', SECTOR_VISUAL_PROFILES.orcus_shadow],
  ['sector_rhea_cinder', SECTOR_VISUAL_PROFILES.rhea_cinder],
  ['sector_phoebe_echo', SECTOR_VISUAL_PROFILES.phoebe_echo],
  ['sector_proteus_well', SECTOR_VISUAL_PROFILES.proteus_well],
  ['sector_triton_wake', SECTOR_VISUAL_PROFILES.triton_wake],
  ['sector_eunomia_gulf', SECTOR_VISUAL_PROFILES.eunomia_gulf],
  ['sector_sedna_dark', SECTOR_VISUAL_PROFILES.sedna_dark],
]);

// Niner Bastion (fh2-u-niner-bastion) — the standing Concord picket at Lane Customs.
// The place is authored here with the Dione Lane rig; the finite pool itself is owned and
// written by systems/factions.js (sole writer of the scn faction record). Local points are
// sector-local (south.js anchors): the berth is the Lane Customs station, the relief gate
// is the Tethys gate. One game hour on the world calendar is 600/24 = 25 sim-seconds
// (coreSystem DAY_SECONDS), which is the reinforcement interval.
export const NINER_BASTION = deepFreeze({
  id: 'niner_bastion',
  name: 'Niner Bastion',
  placeLabel: 'Lane Customs checkpoint',
  sectorId: 'sector_dione_lane',
  factionId: 'faction_scn',
  factionShort: 'Concord',
  stationId: 'station_dione_customs',
  berthLocal: { x: -580, z: -980 },
  gateLocal: { x: -3024, z: 1814 },
  gateToSectorId: 'sector_tethys_junction',
  enemyTypeId: 'patrol_lawman',
  level: 3,
  maxStrength: 6,
  reinforcementIntervalS: 25,
});

/** The bastion anchored in `sectorId`, or null when the sector has none. */
export function ninerBastionForSector(sectorId) {
  return sectorId === NINER_BASTION.sectorId ? NINER_BASTION : null;
}

// fh2-u-sector-landmarks — four named wreck POIs stop sharing the dead hulk.
//
// The four chosen POIs are the ones whose chart names already promise a shape, and each
// already carries `landmark: true` in its sector table, so systems/world.js gives it the
// measured dead-hulk skin body today. The assignment below is render-only: the entity
// keeps its placeId/collisionProxy, so the collider a pilot rams is unchanged; only the
// drawn body becomes the shape the name promises (partsLibrary builds it procedurally).
// `local` copies the POI's authored sector-local position so the landmark sits in the
// same place on every visit; `radius` is the dead-hulk dressing radius they draw at now.
//   poi_driller      "Abandoned Driller"   — a drill rig: housing, mast and bore cone.
//   poi_freighter    "Derelict Freighter"  — a long freighter snapped at the cargo spine.
//   poi_nyx_wreck    "Cut-Runner Wreck"    — a runner sheared clean in two halves.
//   poi_nereid_wreck "Ice-Hull Wreck"      — a hull locked inside cracked ice plates.
export const SECTOR_WRECK_LANDMARKS = deepFreeze([
  {
    poiId: 'poi_driller', sectorId: 'sector_ceres_belt', name: 'Abandoned Driller',
    shape: 'driller', placeId: 'sector_landmark_driller',
    local: { x: -840, z: -1180 }, radius: 42, yawRad: 0.5,
  },
  {
    poiId: 'poi_freighter', sectorId: 'sector_vesta_forge', name: 'Derelict Freighter',
    shape: 'freighter', placeId: 'sector_landmark_freighter',
    local: { x: 860, z: -1240 }, radius: 42, yawRad: -0.35,
  },
  {
    poiId: 'poi_nyx_wreck', sectorId: 'sector_nyx_march', name: 'Cut-Runner Wreck',
    shape: 'cut_runner', placeId: 'sector_landmark_cut_runner',
    local: { x: 1120, z: 760 }, radius: 42, yawRad: 0.9,
  },
  {
    poiId: 'poi_nereid_wreck', sectorId: 'sector_nereid_shoal', name: 'Ice-Hull Wreck',
    shape: 'ice_hull', placeId: 'sector_landmark_ice_hull',
    local: { x: 1280, z: 720 }, radius: 42, yawRad: -0.7,
  },
]);

const SECTOR_WRECK_LANDMARK_BY_POI_ID = new Map(
  SECTOR_WRECK_LANDMARKS.map((landmark) => [landmark.poiId, landmark]),
);

/**
 * The authored wreck landmark for a live POI entity (or its data / sector POI record),
 * or null when the place keeps its shared body. Keyed by poiId and sector together, so a
 * same-named marker in another sector can never borrow this sector's landmark.
 */
export function resolveSectorWreckLandmark(input) {
  if (!input) return null;
  if (typeof input === 'string') {
    return SECTOR_WRECK_LANDMARK_BY_POI_ID.get(input) || null;
  }
  const data = input.data && typeof input.data === 'object' ? input.data : input;
  const poiId = typeof data.poiId === 'string' ? data.poiId
    : (typeof input.id === 'string' && typeof input.landmarkGlb === 'string' ? input.id : null);
  if (!poiId) return null;
  const landmark = SECTOR_WRECK_LANDMARK_BY_POI_ID.get(poiId);
  if (!landmark) return null;
  const sectorId = data.sectorId || data.homeSectorId || input.sectorId || null;
  if (sectorId && sectorId !== landmark.sectorId) return null;
  return landmark;
}

export function resolveSectorVisualProfile(sector) {
  if (sector && sector.id && PROFILE_BY_ID.has(sector.id)) return PROFILE_BY_ID.get(sector.id);
  if (sector && sector.id === 'sector_helios_prime') return SECTOR_VISUAL_PROFILES.helios_core;
  const tint = sector && sector.palette && sector.palette.nebulaTint;
  return PROFILE_BY_NEBULA_TINT.get(tint) || SECTOR_VISUAL_PROFILES.core;
}

function finiteClamped(value, fallback, min, max) {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}

export function resolveBackgroundComposition(profile) {
  const source = profile && profile.background && profile.background.composition || {};
  const interval = Array.isArray(source.cometInterval) ? source.cometInterval : DEFAULT_BACKGROUND_COMPOSITION.cometInterval;
  const a = finiteClamped(interval[0], DEFAULT_BACKGROUND_COMPOSITION.cometInterval[0], 5, 180);
  const b = finiteClamped(interval[1], DEFAULT_BACKGROUND_COMPOSITION.cometInterval[1], 5, 180);
  const signature = source.signatureHero && source.signatureHero.kind === 'planet'
    ? deepFreeze({
      kind: 'planet',
      type: ['gas', 'rocky', 'ice'].includes(source.signatureHero.type) ? source.signatureHero.type : 'gas',
      ring: !!source.signatureHero.ring,
      frac: finiteClamped(source.signatureHero.frac, 0.16, 0.06, 0.40),
      offset: deepFreeze([
        finiteClamped(source.signatureHero.offset && source.signatureHero.offset[0], -0.25, -0.42, 0.42),
        finiteClamped(source.signatureHero.offset && source.signatureHero.offset[1], 0.2, -0.42, 0.42),
      ]),
      // Preferred composition: NDC on the matched preview camera (projection-aware placement).
      screenNdc: Array.isArray(source.signatureHero.screenNdc)
        ? deepFreeze([
          finiteClamped(source.signatureHero.screenNdc[0], 0.36, -0.72, 0.72),
          finiteClamped(source.signatureHero.screenNdc[1], 0.28, -0.55, 0.72),
        ])
        : null,
      lightAngle: finiteClamped(source.signatureHero.lightAngle, -0.7, -Math.PI, Math.PI),
      ringTilt: finiteClamped(source.signatureHero.ringTilt, 0.2, -0.9, 0.9),
    })
    : null;
  const PLANET_KINDS = new Set(['gas', 'rocky', 'ice']);
  const planetTypes = Array.isArray(source.planetTypes)
    ? source.planetTypes.filter((t) => PLANET_KINDS.has(t))
    : null;
  return deepFreeze({
    planetChance: finiteClamped(source.planetChance, DEFAULT_BACKGROUND_COMPOSITION.planetChance, 0, 1),
    wormholeChance: finiteClamped(source.wormholeChance, DEFAULT_BACKGROUND_COMPOSITION.wormholeChance, 0, 1),
    ringChance: finiteClamped(source.ringChance, DEFAULT_BACKGROUND_COMPOSITION.ringChance, 0, 1),
    cometInterval: deepFreeze([Math.min(a, b), Math.max(a, b)]),
    signatureHero: signature,
    planetTypes: planetTypes && planetTypes.length ? deepFreeze(planetTypes) : null,
  });
}

/**
 * Plate contribution the fixture compares with the starter muzzle and the engine core.
 * A galaxy profile contributes its spur alpha. A painted plate contributes strength times
 * the background intensity. A deliberately empty sky contributes nothing.
 */
export function skyPlateLuminance(profile) {
  if (!profile || !profile.background) return 0;
  if (profile.galaxyPlate === true) {
    return resolveBackgroundStructure(profile).l1Alpha;
  }
  const paint = resolveBackgroundPaintedSky(profile);
  if (!paint) return 0;
  const intensity = Number.isFinite(profile.background.intensity) ? profile.background.intensity : 1;
  return paint.strength * intensity;
}

/**
 * The region's painted far-sky plate, or null when the region is deliberately plateless.
 *
 * `plate` names an entry in src/render/deepSkyPlates.js, which the offline bake manifest pins. The
 * strength is clamped hard: this layer is mixed across the whole frame, so an accidental 0.8 would
 * be the full-field wash earlier review rejected, not a bolder sky.
 */
export function resolveBackgroundPaintedSky(profile) {
  const source = profile && profile.background && profile.background.paintedSky;
  if (!source || typeof source.plate !== 'string' || !source.plate) return null;
  return deepFreeze({
    plate: source.plate,
    strength: finiteClamped(source.strength, 0.14, 0, 0.35),
    parallax: finiteClamped(source.parallax, 0.003, 0, 0.02),
    // 1 keeps the baked plate's authored color; <1 desaturates it toward its own luminance so the
    // far sky sits behind play instead of competing with hull paint.
    saturation: finiteClamped(source.saturation, 1, 0, 1),
  });
}

/**
 * The region's baked sky backdrop (§22.5 C6, vm-drop/sector-skies), or null for a region that
 * keeps the procedural void base. `plate` names a `sky-*` entry in src/render/deepSkyPlates.js;
 * the renderer's second bounded residency loads it and the composite substitutes it for the
 * procedural base UNDER the paintedSky accent plate and the live star/body draws.
 *
 * Unlike the accent-plate strength clamp, `strength` here may reach 1.0: the backdrop replaces
 * the composite base rather than tinting it, and the drop's bake keeps the image at ~0.013-0.017
 * mean luminance so action still reads brighter than the sky.
 */
export function resolveBackgroundSky(profile) {
  const source = profile && profile.background && profile.background.sky;
  if (!source || typeof source.plate !== 'string' || !source.plate) return null;
  return deepFreeze({
    plate: source.plate,
    strength: finiteClamped(source.strength, 1.0, 0, 1),
    parallax: finiteClamped(source.parallax, 0.002, 0, 0.02),
  });
}

export function resolveBackgroundStructure(profile) {
  const source = profile && profile.background && profile.background.structure || {};
  const kinds = new Set(['void', 'sparse_wisps', 'galactic_band', 'ion_filaments', 'dust_lanes']);
  return deepFreeze({
    recipeId: typeof source.recipeId === 'string' && source.recipeId.length <= 80
      ? source.recipeId
      : DEFAULT_STRUCTURE.recipeId,
    starDensity: finiteClamped(source.starDensity, DEFAULT_STRUCTURE.starDensity, 0.2, 2.5),
    clusterCount: Math.round(finiteClamped(source.clusterCount, DEFAULT_STRUCTURE.clusterCount, 1, 12)),
    clusterStrength: finiteClamped(source.clusterStrength, DEFAULT_STRUCTURE.clusterStrength, 0.2, 2.5),
    voidFloor: finiteClamped(source.voidFloor, DEFAULT_STRUCTURE.voidFloor, 0.0, 0.4),
    flareDensity: finiteClamped(source.flareDensity, DEFAULT_STRUCTURE.flareDensity, 0.2, 2.0),
    structureKind: kinds.has(source.structureKind) ? source.structureKind : DEFAULT_STRUCTURE.structureKind,
    maxCoverage: finiteClamped(source.maxCoverage, DEFAULT_STRUCTURE.maxCoverage, 0.0, 0.35),
    regionLo: finiteClamped(source.regionLo, DEFAULT_STRUCTURE.regionLo, 0.2, 0.95),
    regionHi: finiteClamped(source.regionHi, DEFAULT_STRUCTURE.regionHi, 0.25, 0.99),
    warp: finiteClamped(source.warp, DEFAULT_STRUCTURE.warp, 0.05, 0.8),
    dustAmt: finiteClamped(source.dustAmt, DEFAULT_STRUCTURE.dustAmt, 0.0, 1.0),
    l1Alpha: finiteClamped(source.l1Alpha, DEFAULT_STRUCTURE.l1Alpha, 0.0, 0.8),
    l2Alpha: finiteClamped(source.l2Alpha, DEFAULT_STRUCTURE.l2Alpha, 0.0, 0.4),
    bandCenter: finiteClamped(source.bandCenter, DEFAULT_STRUCTURE.bandCenter, 0.1, 0.9),
    bandWidth: finiteClamped(source.bandWidth, DEFAULT_STRUCTURE.bandWidth, 0.04, 0.4),
    bandAngle: finiteClamped(source.bandAngle, DEFAULT_STRUCTURE.bandAngle, -Math.PI, Math.PI),
    landmarkBias: ['planet', 'wormhole', 'flare', 'none'].includes(source.landmarkBias)
      ? source.landmarkBias
      : DEFAULT_STRUCTURE.landmarkBias,
  });
}

export function estimatePhenomenonCoverage(structure) {
  const s = structure || DEFAULT_STRUCTURE;
  if (s.structureKind === 'void') return Math.min(s.maxCoverage, 0.05);
  const regionSpan = Math.max(0.01, s.regionHi - s.regionLo);
  const kindFactor = s.structureKind === 'galactic_band' ? 0.85
    : s.structureKind === 'ion_filaments' ? 0.75
      : s.structureKind === 'dust_lanes' ? 0.7
        : 0.55;
  const raw = regionSpan * s.l1Alpha * kindFactor * 1.8;
  return Math.min(s.maxCoverage, Math.max(0, raw));
}
