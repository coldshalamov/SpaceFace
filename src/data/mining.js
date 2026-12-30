// src/data/mining.js – consolidated mining data.
// Exports: ORES (27 items), ASTEROIDS (6 types), BEAMS (4 tiers),
//          RECIPES (4 refine/craft chains), FIELDS (5 tier params).
// Ore IDs use cmdty_ prefix per ARCHITECTURE §0.4.
//
// SINGLE SOURCE OF PRICE/MASS/VOLUME/NAME: every ORES row is an EXTRACTION-facing view over the
// canonical commodity record in commodities.js. It carries only the fields the extraction layer
// owns — `category` (ore chain stage), `tier` (tierCap roll gating) and `tags` (seam/scan flavour).
// `name`, `baseValue`, `mass` and `vol` are merged in from COMMODITIES below, exactly the way
// commodities.js merges COMMODITY_FLAVOR and COMMODITY_MORAL_TAGS onto itself.
//
// This used to be a hand-maintained duplicate and it had drifted badly: iron read 12 cr here and
// 28 cr in the market, `cmdty_refined_metals` was called "Iron Ingot" here and "Refined Metals"
// there, and the codex ore table (src/ui/screens/help.js) renders THIS table — so the help screen
// told new players prices the game does not honour. See PHYSICAL_PLAY_GRAMMAR §9.5.5.
import { COMMODITIES , COMMODITY_BY_ID } from './commodities.js';
import { hash32 } from '../core/rng.js';

const TAU = Math.PI * 2;

function fallbackHash32(...args) {
  return hash32(args.join('|'));
}

function fallbackMulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function round6(n) {
  return Math.round((Number(n) || 0) * 1e6) / 1e6;
}

/**
 * What seams, rich cores and volatile pockets are rolled from. An entity id changes every time a
 * sector is left and re-entered; a rock's field and slot do not. Loose chunks own no slot.
 */
export function rockIdentityKey(rock) {
  const d = rock.data;
  return d && d.fieldId != null && d.asteroidSlotId != null ? `${d.fieldId}:${d.asteroidSlotId}` : rock.id;
}

export function deriveAsteroidSeams(seed, rockKey, radius, opts = {}) {
  const hash32 = opts.hash32 || fallbackHash32;
  const mulberry32 = opts.mulberry32 || fallbackMulberry32;
  const rng = mulberry32(hash32(seed, rockKey));
  const requested = Number.isInteger(opts.count) ? opts.count : 1 + Math.floor(rng() * 4);
  const count = Math.max(0, Math.min(4, requested));
  const r = Math.max(1, Number(radius) || 1);
  const seams = [];
  for (let i = 0; i < count; i++) {
    const angle = rng() * TAU;
    const radial = r * (0.35 + rng() * 0.55);
    seams.push({
      angle: round6(angle),
      localOffset: {
        x: round6(Math.cos(angle) * radial),
        z: round6(Math.sin(angle) * radial),
      },
    });
  }
  return seams;
}

// The drill and the marker must agree, including on legacy radial records.
// Old material fractures sometimes copied a parent's targets outside the
// child's body. Bring just those outliers back onto the same bearing.
export function seamWorldPoint(ast, seam, out = {}, c = Math.cos(ast.rot || 0), s = Math.sin(ast.rot || 0)) {
  const local = seam?.localOffset;
  let x = local?.x ?? 0, z = local?.z ?? 0;
  if (!local && Number.isFinite(seam?.offset)) {
    const angle = Number.isFinite(seam.angle) ? seam.angle : 0;
    x = Math.cos(angle) * seam.offset;
    z = Math.sin(angle) * seam.offset;
  }
  if (ast.data?.materialFragment && ast.radius > 0 && x * x + z * z > ast.radius * ast.radius) {
    const fit = 0.65 * ast.radius / Math.sqrt(x * x + z * z);
    x *= fit;
    z *= fit;
  }
  out.x = ast.pos.x + x * c - z * s;
  out.z = ast.pos.z + x * s + z * c;
  return out;
}

// Both a mining cut and a physical fracture make smaller, independently
// rotating bodies. Keep the bearings but seat each seam inside its own face.
export function inheritChunkSeams(parentSeams, count, radius, chunkIndex) {
  if (!Array.isArray(parentSeams) || !parentSeams.length || count <= 0) return [];
  const seams = [];
  for (let i = 0; i < count; i++) {
    const src = parentSeams[(chunkIndex + i) % parentSeams.length] || {};
    const angle = Number.isFinite(src.angle) ? src.angle : Math.atan2(src.localOffset?.z || 0, src.localOffset?.x || 0);
    const radial = radius * (0.45 + 0.1 * ((chunkIndex + i) % 3));
    seams.push({
      angle,
      localOffset: {
        x: Math.round(Math.cos(angle) * radial * 1e6) / 1e6,
        z: Math.round(Math.sin(angle) * radial * 1e6) / 1e6,
      },
    });
  }
  return seams;
}

export const MINING_NOISE_DANGER = 70;

export const ORES = [
  // --- RAW extraction outputs ---
  { id: 'cmdty_silicate',            category: 'raw',       tier: 0, tags: ['common'] },
  { id: 'cmdty_ore_iron',            category: 'raw',       tier: 0, tags: ['metal'] },
  { id: 'cmdty_ore_copper',          category: 'raw',       tier: 1, tags: ['metal'] },
  { id: 'cmdty_ore_titanium',        category: 'raw',       tier: 2, tags: ['metal'] },
  { id: 'cmdty_ice_water',           category: 'raw',       tier: 0, tags: ['ice','bulky'] },
  { id: 'cmdty_volatiles',           category: 'raw',       tier: 1, tags: ['ice','bulky'] },
  { id: 'cmdty_gas_hydrogen',        category: 'raw',       tier: 0, tags: ['gas','bulky'] },
  { id: 'cmdty_gas_helium3',         category: 'raw',       tier: 2, tags: ['gas','bulky'] },
  { id: 'cmdty_crystal_silica',      category: 'raw',       tier: 1, tags: ['crystal'] },
  { id: 'cmdty_crystal_lumin',       category: 'raw',       tier: 2, tags: ['crystal','glow'] },
  { id: 'cmdty_ore_platinoid',       category: 'raw',       tier: 3, tags: ['metal','rare'] },
  { id: 'cmdty_exotic_xenium',       category: 'raw',       tier: 4, tags: ['exotic','rare'] },
  { id: 'cmdty_ore_bronzium',        category: 'raw',       tier: 1, tags: ['metal'] },
  { id: 'cmdty_ore_silverium',       category: 'raw',       tier: 2, tags: ['metal'] },
  { id: 'cmdty_ore_goldium',         category: 'raw',       tier: 2, tags: ['metal'] },
  { id: 'cmdty_ore_platinium',       category: 'raw',       tier: 3, tags: ['metal','rare'] },
  { id: 'cmdty_ore_einsteinium',     category: 'raw',       tier: 3, tags: ['metal','rare'] },
  { id: 'cmdty_gem_emerald',         category: 'raw',       tier: 3, tags: ['crystal','rare'] },
  { id: 'cmdty_gem_ruby',            category: 'raw',       tier: 4, tags: ['crystal','rare'] },
  { id: 'cmdty_gem_diamond',         category: 'raw',       tier: 4, tags: ['crystal','rare'] },
  { id: 'cmdty_exotic_amazonite',    category: 'raw',       tier: 4, tags: ['exotic','rare'] },

  // --- Refined outputs (volume-compressed) ---
  { id: 'cmdty_refined_metals',      category: 'refined',   tier: 1, tags: ['metal','refined'] },
  { id: 'cmdty_alloys',              category: 'refined',   tier: 2, tags: ['metal','refined'] },

  // --- Crafted ship components ---
  { id: 'cmdty_comp_hullplate',      category: 'component', tier: 2, tags: ['component'] },
  { id: 'cmdty_comp_circuitry',      category: 'component', tier: 3, tags: ['component'] },

  // --- Salvage (from wrecks) ---
  { id: 'cmdty_scrap_metal',         category: 'salvage',   tier: 0, tags: ['salvage'] },
  { id: 'cmdty_salvage_electronics', category: 'salvage',   tier: 1, tags: ['salvage'] },
];

// Merge the canonical trade record onto each ore row at module load. Deliberately NOT a spread of
// the whole commodity: extraction only needs the four fields it used to duplicate, and pulling in
// `producedBy`/`elasticity`/`legality` would make ORES a second market table by accident.
// An id absent from COMMODITIES would be a data bug, so it is left with no price rather than a
// silently invented one — check-data-refs.mjs already fails on an unresolvable cmdty_ id.
for (const ore of ORES) {
  const cmdty = COMMODITY_BY_ID.get(ore.id);
  if (!cmdty) continue;
  ore.name = cmdty.name;
  ore.baseValue = cmdty.basePrice;
  ore.mass = cmdty.massPerU;
  ore.vol = cmdty.volPerU;
}

// 6 asteroid types. hp[small,large] = ore-HP endpoints; yieldU[small,large] = units released.
// oreTable weights use cmdty_ ore IDs; tierCap gates eligibility. Surface cut
// profiles give the pilot a seam width (fraction of radius) and shell penalties.
export const ASTEROIDS = [
  {
    id: 'ast_common_rock', hp: [120, 520], yieldU: [8, 22], spawnWeight: 45, sizeRange: [6, 14], tierCap: 0,
    signature: Object.freeze({ id: 'fractured_shell', label: 'Fractured Shell', hint: 'Steady seams, predictable cut', coolMult: 1, volatileChance: 0 }),
    oreTable: { cmdty_silicate: 0.7, cmdty_ore_iron: 0.3 },
    surfaceCut: { seamWidth: 0.22, shellYield: 0.35, shellSpeed: 0.7 },
    authoredPlaceId: 'place_asteroid_seamed',
    look: 'grey lumpy icosphere',
  },
  {
    id: 'ast_metallic', hp: [320, 900], yieldU: [14, 32], spawnWeight: 22, sizeRange: [7, 16], tierCap: 2,
    signature: Object.freeze({ id: 'dense_veins', label: 'Dense Veins', hint: 'Tight seams, heavy payout on line', coolMult: 0.92, volatileChance: 0.25 }),
    oreTable: { cmdty_ore_iron: 0.45, cmdty_ore_copper: 0.35, cmdty_ore_titanium: 0.20 },
    surfaceCut: { seamWidth: 0.17, shellYield: 0.30, shellSpeed: 0.65 },
    authoredPlaceId: 'place_asteroid_rock_a',
    look: 'dark metallic specular veins',
  },
  {
    id: 'ast_icy', hp: [180, 640], yieldU: [12, 26], spawnWeight: 14, sizeRange: [8, 18], tierCap: 1,
    signature: Object.freeze({ id: 'cryo_crust', label: 'Cryo Crust', hint: 'Wide seams, cools beam faster', coolMult: 1.25, volatileChance: 0.40 }),
    oreTable: { cmdty_ice_water: 0.75, cmdty_volatiles: 0.25 },
    surfaceCut: { seamWidth: 0.26, shellYield: 0.42, shellSpeed: 0.8 },
    authoredPlaceId: 'place_asteroid_rock_b',
    look: 'translucent blue emissive rim',
  },
  {
    id: 'ast_crystalline', hp: [260, 720], yieldU: [9, 20], spawnWeight: 9, sizeRange: [5, 12], tierCap: 2,
    signature: Object.freeze({ id: 'resonant_lattice', label: 'Resonant Lattice', hint: 'Crisp seams, rich vent bursts', coolMult: 1, volatileChance: 0.50 }),
    oreTable: { cmdty_crystal_silica: 0.7, cmdty_crystal_lumin: 0.3 },
    surfaceCut: { seamWidth: 0.16, shellYield: 0.28, shellSpeed: 0.68 },
    authoredPlaceId: 'place_asteroid_rock_c',
    look: 'sharp emissive crystal cluster',
  },
  {
    id: 'ast_gas_cloud', hp: [90, 300], yieldU: [16, 30], spawnWeight: 7, sizeRange: [14, 30], tierCap: 2,
    signature: Object.freeze({ id: 'pressurized_plume', label: 'Pressurized Plume', hint: 'Soft cut, volatile pockets flare hot', coolMult: 1.1, volatileChance: 0.55 }),
    oreTable: { cmdty_gas_hydrogen: 0.75, cmdty_gas_helium3: 0.25 },
    surfaceCut: { seamWidth: 0.32, shellYield: 0.55, shellSpeed: 0.9 },
    look: 'soft additive billboard puff, no hard mesh',
  },
  {
    id: 'ast_rare_exotic', hp: [480, 1200], yieldU: [7, 18], spawnWeight: 3, sizeRange: [6, 13], tierCap: 4,
    signature: Object.freeze({ id: 'exotic_core', label: 'Exotic Core', hint: 'Razor seams, high-yield pockets', coolMult: 0.85, volatileChance: 0.65 }),
    oreTable: { cmdty_ore_platinoid: 0.6, cmdty_crystal_lumin: 0.25, cmdty_exotic_xenium: 0.15 },
    surfaceCut: { seamWidth: 0.13, shellYield: 0.15, shellSpeed: 0.58 },
    look: 'dark dense rock, slow xenium glow',
  },
];

// 4 mining beam tiers. dps = ore-HP/s per ARCHITECTURE §0.10 (beam_mk1 = 18).
//
// heatMax/heatRate/coolRate drive the pulse-timing rhythm in systems/mining.js: heat climbs while
// the beam bites, the amber vent band opens near the top, releasing inside it pays a real ore
// bonus. At the peg the beam still cuts, but the pulse stops banking bonus ore.
// Mk1 runs ~4.5 s cold-to-peg and dumps in ~1.8 s. Higher tiers hold more heat and vent
// faster, which is what a beam upgrade should FEEL like on top of raw dps.
export const BEAMS = [
  { id: 'beam_mk1',        dps: 18, range: 240, energyDraw: 4,  tier: 1, heatMax: 100, heatRate: 22, coolRate: 55 },
  { id: 'beam_mk2',        dps: 30, range: 300, energyDraw: 8,  tier: 2, heatMax: 110, heatRate: 22, coolRate: 60 },
  { id: 'beam_mk3',        dps: 48, range: 360, energyDraw: 16, tier: 3, heatMax: 120, heatRate: 21, coolRate: 66 },
  { id: 'beam_industrial', dps: 70, range: 420, energyDraw: 20, tier: 4, heatMax: 140, heatRate: 20, coolRate: 74 },
];

// Refining and crafting chains (run at stations with matching service tier).
// Input/output keys use cmdty_ IDs.
export const RECIPES = [
  {
    id: 'recipe_refine_iron',
    inputs: { cmdty_ore_iron: 2 },
    output: { cmdty_refined_metals: 1 },
    fee: 6, timeS: 8, stationTier: 1,
  },
  {
    id: 'recipe_refine_titanium',
    inputs: { cmdty_ore_titanium: 3, cmdty_refined_metals: 1 },
    output: { cmdty_alloys: 1 },
    fee: 20, timeS: 14, stationTier: 2,
  },
  {
    id: 'recipe_craft_hullplate',
    inputs: { cmdty_refined_metals: 2, cmdty_alloys: 1 },
    output: { cmdty_comp_hullplate: 1 },
    fee: 40, timeS: 20, stationTier: 2,
  },
  {
    id: 'recipe_craft_circuitry',
    inputs: { cmdty_crystal_lumin: 2, cmdty_salvage_electronics: 1, cmdty_ore_copper: 1 },
    output: { cmdty_comp_circuitry: 1 },
    fee: 60, timeS: 25, stationTier: 3,
  },
];

// One chart language for every surface that names a rock. The lock already says
// "Silicate Asteroid" / "Exotic Asteroid". A scan used to stamp a different token:
// common rock fell through to "Ore", and platinoid matched the substring "ore" so a
// rare rock read as iron. The type glyph and the dominant-commodity glyph agree.
export const ASTEROID_SCAN_GLYPH_BY_TYPE = Object.freeze({
  ast_common_rock: 'Si',
  ast_metallic: 'Fe',
  ast_icy: 'H₂O',
  ast_crystalline: 'Cr',
  ast_gas_cloud: 'Gas',
  ast_rare_exotic: 'Xe',
});

const COMMODITY_SCAN_GLYPH = Object.freeze({
  cmdty_silicate: 'Si',
  cmdty_ore_iron: 'Fe',
  cmdty_ice_water: 'H₂O',
  cmdty_crystal_silica: 'Cr',
  cmdty_crystal_lumin: 'Cr',
  cmdty_gas_hydrogen: 'Gas',
  cmdty_gas_helium3: 'Gas',
  cmdty_ore_platinoid: 'Xe',
  cmdty_exotic_xenium: 'Xe',
});

export function asteroidScanGlyph(typeId) {
  return ASTEROID_SCAN_GLYPH_BY_TYPE[typeId] || 'Ore';
}

/** Glyph of the heaviest commodity in an ore table. Ties keep the earlier id. */
export function dominantOreScanGlyph(oreTable) {
  const mix = oreTableByWeight(oreTable);
  return mix.length ? (COMMODITY_SCAN_GLYPH[mix[0].commodityId] || 'Ore') : 'Ore';
}

/**
 * The ore table as an ordered yield mix: heaviest first, ties keeping the earlier id. This is the
 * one ordering rule every surface that reports a body's contents uses, so a lock line, a scan
 * glyph and a chart note can never disagree about what a rock is worth.
 */
export function oreTableByWeight(oreTable) {
  if (!oreTable || typeof oreTable !== 'object') return [];
  const rows = [];
  for (const id of Object.keys(oreTable).sort()) {
    const w = Number(oreTable[id]);
    if (!Number.isFinite(w) || w <= 0) continue;
    rows.push({ commodityId: id, weight: w });
  }
  rows.sort((a, b) => (b.weight - a.weight) || a.commodityId.localeCompare(b.commodityId));
  return rows;
}

/** The authored ore table for an asteroid type id, or null. */
export function oreTableForAsteroidType(typeId) {
  const def = ASTEROIDS.find((row) => row && row.id === typeId);
  return (def && def.oreTable) || null;
}

/** The authored signature for an asteroid type id, or null. */
export function asteroidSignatureFor(typeId) {
  const def = ASTEROIDS.find((row) => row && row.id === typeId);
  return (def && def.signature) || null;
}

// Volatile pockets (WS-F): some rock types carry a pressurized pocket the beam can crack for
// bonus ore — or rupture under an overheated peg, blowing loose ore out and venting the beam.
// The roll is a pure hash of (seed, rockIdentityKey): a given rock in a given world either has the
// pocket or it does not, forever, and the target panel can read the same answer the beam uses.
export function hasVolatilePocket(seed, asteroidId, typeId) {
  const sig = asteroidSignatureFor(typeId);
  if (!sig || !(sig.volatileChance > 0) || asteroidId == null) return false;
  return fallbackHash32(seed || 1, asteroidId, 'volatile_pocket') / 4294967296 < sig.volatileChance;
}

/** A pocket the pilot has not cracked or ruptured yet. */
export function hasLivePocket(seed, rock) {
  return !!rock.data && !rock.data._volatileResolved
    && hasVolatilePocket(seed, rockIdentityKey(rock), rock.data.typeId);
}

/** Aggregate ore weights across a sector's authored fields. Normal fields contribute by
 * countWeight; authored boulders contribute a smaller fixed share so they add their actual
 * ore without dominating the field mix. Returns a Map(commodityId -> weight); empty when
 * the sector has no authored field data (callers fall back to the generic pool). */
export function sectorFieldOreWeights(sector) {
  const weights = new Map();
  const fields = sector && Array.isArray(sector.fields) ? sector.fields : [];
  const addTable = (typeId, share) => {
    const table = oreTableForAsteroidType(typeId);
    if (!table || !(share > 0)) return;
    for (const [oreId, w] of Object.entries(table)) {
      const weight = Number(w) || 0;
      if (weight > 0) weights.set(oreId, (weights.get(oreId) || 0) + weight * share);
    }
  };
  for (const field of fields) {
    if (!field) continue;
    const countWeight = Number(field.countWeight);
    addTable(field.type, countWeight > 0 ? countWeight : 1);
    for (const boulder of field.boulders || []) {
      if (boulder) addTable(boulder.type, 0.3);
    }
  }
  return weights;
}

// Field generation parameters, one row per sector tier. A field's own `type` picks its rock.
// Tier 4 matches tier 3: a different rock budget would re-roll belts that saves already know.
export const FIELDS = {
  0: { astCount: 60,  tierCap: 1, respawnSec: 90,  clusterRadius: 350 },
  1: { astCount: 90,  tierCap: 2, respawnSec: 120, clusterRadius: 450 },
  2: { astCount: 130, tierCap: 3, respawnSec: 150, clusterRadius: 550 },
  3: { astCount: 110, tierCap: 4, respawnSec: 200, clusterRadius: 600 },
  4: { astCount: 110, tierCap: 4, respawnSec: 200, clusterRadius: 600 },
};
