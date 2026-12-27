import { resolveSurfaceDescriptor } from './materials/registry.js';
import { clampNumber } from '../core/math.js';
// Shared Lacquer & Starlight finishes. Roles cover the fleet; exact material names
// refine special machinery, markings and light sources. Authored maps remain intact.
// Response factors are applied once at admission from an immutable baseline, with no
// material clones, shader variants, per-frame traversal or additional texture reads.
const BASE_STAMP = 'sfIndustrialBase';
const FAMILY_STAMP = 'sfIndustrialFamily';

// The Forge and the everyday kit share tiles, but the top material varies.
// These are factors for the existing map channels, not replacement maps.
// In particular, the stock gunmetal and polished bearings used to hit the
// same gloss floor. Keep the narrowest reflection on exposed moving parts.
//                   roughness, metalness
const enamel        = [.56, .075];
const safetyPaint   = [.63, .045];
const bearing       = [.46, .88];
const gunmetal      = [.59, .79];
const blackOxide    = [.71, .55];
const wornPlate     = [.65, .54];
const fieldRepair   = [.69, .29];
const chalk         = [.76, .08];
const burnt         = [.89, .015];
const refractory    = [.82, .025];
// The large quarry shoulders have their own UVs and packed stone maps.
// The old bands used the very same pigment as the shadowed bed underneath.
// Keep exposed calcareous seams pale through the damp blue light at Ceres.
//                         pigment, roughness, relief
const quarryStone = {
  stone:          [0x635c54, .87, 1.16],
  'stone.deep':   [0x343940, .96, 1.28],
  'stone.strata': [0x938976, .73,  .76],
  'stone.quarry': [0x807060, .93,  .92],
};
const stock = {
  gunmetal, dark: blackOxide, bare: bearing, paint2: enamel, hazard: safetyPaint,
  'paint.deck': wornPlate, 'paint2.frame': wornPlate, 'paint2.torn': fieldRepair,
  'paint.aged': chalk, 'paint.patch': fieldRepair, 'paint.rust': chalk,
  'paint.scorch': burnt, 'dark.scorch': burnt, 'bare.scrap': wornPlate,
  'paint.scrap': fieldRepair, 'paint.scrapb': fieldRepair,
  deadmetal: wornPlate, 'deadmetal.rust': [.86,.075], 'deadmetal.faded': chalk,
  'deadmetal.faded2': chalk, 'deadmetal.deep': blackOxide, 'deadmetal.recess': blackOxide,
  wk_torn: bearing, wk_cut: bearing, wk_frame: wornPlate,
  wk_scorch: burnt, wk_scorch_edge: [.67,.095],
  ceramic: refractory, 'ceramic.ore': [.94,.02], 'ceramic.ore2': [.86,.06],
  // A polished vein, a frosted fracture and living tissue are all exported
  // as geology. Keep their own response without changing the rock shader.
  'stone.amethyst': [.34,0], 'stone.frozen': [.48,0],
  'stone.moss': [.58,0], 'stone.mossDeep': [.41,0],
  esk_bare_steel: bearing, esk_struct_alloy: gunmetal, esk_pipe_steel: bearing,
  esk_truss_galv: [.60,.69], esk_deck_grate: wornPlate, esk_tank_shell: enamel,
  esk_tank_insulation: [.85,.01], esk_scorch: burnt, esk_patch_plate: fieldRepair,
  esk_armor_plate: wornPlate, esk_paint_rust: chalk, esk_ore_raw: [.91,.055],
  esk_paint_logistics_teal: enamel, esk_paint_industrial_ochre: enamel,
  esk_paint_authority_navy: [.49,.1], esk_paint_civic_bone: safetyPaint,
  Material_Insulation: [.89,0], Material_Armor_Scorched: [.97,.88],
  Material_Conduit_Copper: [.85,.97], Material_Interior_ExposedAlloy: [.94,.89],
  Material_Mechanical_Exposed: [.89,.94],
};

export function finishIndustrialStock(material) {
  const data = material.userData;
  if (data.spacefaceMaterialRole === 'signal' || data.spacefaceMaterialRole === 'drive'
    || data.spacefaceMaterialRole === 'glass' || data.spacefaceProgramCanonExempt) return;
  const name = data.forgeKey || data.spacefaceAuthoredMaterialName;
  if (data.spacefaceMaterialRole === 'geology' && material.map
    && /^place_asteroid_rock_[abc]$/.test(data.forgeShip) && Object.hasOwn(quarryStone, name)) {
    const [pigment, roughness, relief] = quarryStone[name];
    material.color.setHex(pigment);
    material.roughness = roughness;
    material.metalness = 0;
    if (material.normalMap) material.normalScale.set(relief, material.normalScale.y < 0 ? -relief : relief);
    return;
  }
  // These four names are also used on older ships with different ORM packing.
  if (name?.startsWith('Material_') && name !== 'Material_Insulation'
    && data.spacefaceSourceAsset !== 'place_landmark_wreck_cathedral') return;
  const finish = Object.hasOwn(stock, name) ? stock[name] :
    name === 'paint' && data.forgeShip === 'wasp' ? enamel : null;
  if (!finish) return;
  [material.roughness, material.metalness] = finish;
}

// Fleet-wide finish, applied at material admission. Asset-specific mappings below refine this
// vocabulary; they no longer form an exclusive club that leaves the rest of Helios unstyled.
const ROLE_FAMILIES = Object.freeze({
  hull: 'painted_shell', accent: 'painted_shell', repair: 'painted_shell_worn',
  service: 'painted_shell_worn', mechanical: 'worn_tool_metal', docking: 'bare_structure',
  radiator: 'radiator_fin', ceramic: 'thermal_ceramic', rubber: 'matte_seal',
  engine_ceramic: 'thermal_ceramic',
  glass: 'controlled_glass', warning: 'industrial_marking',
});

export function applyIllustratedMaterialResponse(material, role) {
  const name = String(material?.userData?.spacefaceAuthoredMaterialName || material?.name || '');
  // Printed paint and dark exposed armour must retain their distinction after shared-material
  // batching replaces names with shader-family names.
  const family = /decal|stencil|marking/i.test(name) ? 'industrial_marking'
    : /armor.?dark|armour.?dark|bare.?plate/i.test(name) ? 'bare_structure'
    : ROLE_FAMILIES[role];
  return family ? applyMaterialFamily(material, family) : false;
}

/** Coatings carry colour, bare mechanisms catch highlights, ceramics and seals stay dry. */
export const MATERIAL_FAMILIES = Object.freeze({
  // Intact coating over plate. The coating is dielectric, so metalness is pulled well down and the
  // surface reads as a satin colour mass instead of a mirror wearing a hull texture. The
  // rusty_painted_metal scan measures 0.75-1.00 (mean 0.82): a maintained coating sits at the
  // scan's low edge — satin, never glossy.
  painted_shell: Object.freeze({
    grain: Object.freeze([3.4, 4, 0.13]),
    id: 'painted_shell', substance: 'coating-over-metal', env: 1.40, roughness: 0.72, metalness: 0.30,
  }),
  // Coating partly lost — field repair, service panels, a scavenger's plate. Still dielectric, but
  // the exposed metal underneath earns some of its reflection back. Roughness rides the rusted
  // end of the same scan so worn paint never reads smoother than intact.
  painted_shell_worn: Object.freeze({
    grain: Object.freeze([6.5, 4.5, 0.26]),
    id: 'painted_shell_worn', substance: 'worn-coating', env: 1.45, roughness: 0.85, metalness: 0.64,
  }),
  // Bare armour and salvage plate: metallic, but structural mass is never glossy.
  bare_structure: Object.freeze({
    grain: Object.freeze([2.5, 11, 0.18]),
    id: 'bare_structure', substance: 'bare-plate', env: 1.95, roughness: 0.88, metalness: 1.00,
  }),
  // Machinery, brushed steel, fasteners, exposed hardware. THIS is where the controlled highlight
  // lives — worn tool edges catch the light that the painted mass no longer does.
  worn_tool_metal: Object.freeze({
    grain: Object.freeze([3, 20, 0.25]),
    id: 'worn_tool_metal', substance: 'machined-steel', env: 2.55, roughness: 0.70, metalness: 1.00,
  }),
  // Refractory liner: non-metal and dry. It must not pick up an environment sheen.
  thermal_ceramic: Object.freeze({
    grain: Object.freeze([8, 8, 0.09]),
    id: 'thermal_ceramic', substance: 'refractory', env: 0.85, roughness: 1.08, metalness: 0.30,
  }),
  radiator_fin: Object.freeze({
    grain: Object.freeze([16, 2.5, 0.17]),
    id: 'radiator_fin', substance: 'thermal-fin', env: 1.70, roughness: 0.94, metalness: 1.00,
  }),
  // Elastomer gasket and seal stock: the Rubber004 scan measures mean roughness 0.59
  // (range 0.40-0.82) — satin, not dead-matte. A multiplier near the scan lets seals
  // pick up a soft sheen under service lighting instead of reading as dry chalk.
  matte_seal: Object.freeze({
    id: 'matte_seal', substance: 'elastomer', env: 0.55, roughness: 0.62, metalness: 0.15,
  }),
  // Printed markings do not shine. Today they carry the same 2.1 as the plate they sit on, which is
  // motivates a separate response for printed markings.
  industrial_marking: Object.freeze({
    id: 'industrial_marking', substance: 'printed-marking', env: 0.60, roughness: 1.05, metalness: 0.35,
  }),
  // Glass keeps its authored smoothness and gets a real, bounded highlight.
  controlled_glass: Object.freeze({
    id: 'controlled_glass', substance: 'glass', env: 1.60, roughness: 1.00, metalness: 1.00,
  }),
  // ---- emissive lanes: three attention levels allocated by state, not permanent equal glow ----
  // Today the Kestrel's always-on trim sits at 2.2 and its drive core at 3.2 — a 1.45x separation
  // between "nav light" and "the drive currently making force". Lowering the trim buys the primary
  // event headroom without darkening anything: the drive's peak is untouched.
  // Only emissiveIntensity moves. No authored emissive HUE is changed anywhere, including
  // ashline_rig's misleadingly named warm-red `Material_Cyan` and the station's cool-blue window.
  state_emission_drive: Object.freeze({
    id: 'state_emission_drive', substance: 'drive-radiance', attention: 'primary', emissiveIntensity: 3.20,
  }),
  state_emission_trim: Object.freeze({
    id: 'state_emission_trim', substance: 'signal-trim', attention: 'secondary', emissiveIntensity: 1.15,
  }),
  state_emission_window: Object.freeze({
    id: 'state_emission_window', substance: 'occupied-window', attention: 'atmosphere', emissiveIntensity: 1.45,
  }),
  state_emission_structure: Object.freeze({
    id: 'state_emission_structure', substance: 'work-light', attention: 'atmosphere', emissiveIntensity: 1.30,
  }),
  state_emission_warm: Object.freeze({
    id: 'state_emission_warm', substance: 'warm-state-surface', attention: 'state', emissiveIntensity: 1.95,
  }),
  state_emission_cool: Object.freeze({
    id: 'state_emission_cool', substance: 'cool-state-surface', attention: 'state', emissiveIntensity: 1.85,
  }),
});

/** Precise authored-name overrides, with semantic-role fallbacks for legacy materials. */
export const INDUSTRIAL_ASSET_SURFACING = Object.freeze({
  // ---- 1. the starter -------------------------------------------------------------------------
  kestrel: Object.freeze({
    source: 'assets/ships/release/parts/wholeships/kestrel.glb',
    byMaterialName: Object.freeze({
      Material_Hull: 'painted_shell',
      Material_Accent_FrontierCyan: 'painted_shell',
      Material_Accent_WarningOrange: 'painted_shell',
      Material_ArmorDark: 'bare_structure',
      Material_RepairGreen: 'painted_shell_worn',
      Material_BrushedMetal: 'worn_tool_metal',
      Material_Mechanical: 'worn_tool_metal',
      Material_Radiator: 'radiator_fin',
      Material_EngineCeramic: 'thermal_ceramic',
      Material_Rubber: 'matte_seal',
      Material_Decal_Hazard: 'industrial_marking',
      Material_Decal_Stencils: 'industrial_marking',
      Material_V6_MarkingIvory: 'industrial_marking',
      Material_Glass_Canopy: 'controlled_glass',
      // The drive core keeps its peak; the always-on nav and hazard trim step back so the primary
      // event has somewhere to go. Authored hues are untouched.
      Material_Emissive_DriveCore: 'state_emission_drive',
      Material_Emissive_Cyan: 'state_emission_trim',
      Material_Emissive_Orange: 'state_emission_trim',
    }),
    // Original names survive batching; roles remain a fallback for old compiled assets.
    byRole: Object.freeze({
      hull: 'painted_shell',
      accent: 'painted_shell',
      warning: 'painted_shell',
      repair: 'painted_shell_worn',
      mechanical: 'worn_tool_metal',
      radiator: 'radiator_fin',
      ceramic: 'thermal_ceramic',
      rubber: 'matte_seal',
      glass: 'controlled_glass',
      drive: 'state_emission_drive',
      signal: 'state_emission_trim',
    }),
  }),

  // ---- 2. the contrasting enemy ---------------------------------------------------------------
  // A scavenger rig, not a maintained frontier ship: its hull is salvage plate whose coating is
  // long gone, so it takes `bare_structure` where the Kestrel takes `painted_shell`. That is the
  // contrast this leaf exists to prove, and it costs no texture change on either ship.
  //
  // `Material_Cyan` is NOT corrected. Its authored emission is [1, 0.07, 0.04] — warm red, despite
  // the name. That warm identity against the Kestrel's cool cyan drive IS the warm/cool separation
  // the direction asks for; re-hueing it to match its label would delete the thing being proved.
  ashline_rig: Object.freeze({
    source: 'assets/ships/release/parts/wholeships/ashline_rig.glb',
    byMaterialName: Object.freeze({
      Material_Hull: 'bare_structure',
      Material_Mechanical: 'worn_tool_metal',
      Material_Glass: 'controlled_glass',
      Material_Cyan: 'state_emission_warm',
      Material_Warm: 'state_emission_warm',
    }),
    byRole: Object.freeze({
      hull: 'bare_structure',
      mechanical: 'worn_tool_metal',
      glass: 'controlled_glass',
      signal: 'state_emission_warm',
      drive: 'state_emission_warm',
    }),
  }),

  // ---- 3. the useful solid object -------------------------------------------------------------
  // The frame ships `metalness 0.82, roughness 1.00` with NO maps: a metal with no reflection at
  // all, which is why the pod reads as a flat dark box rather than something with mass you could
  // pick up. `worn_tool_metal` gives its fittings a controlled highlight.
  pod_cargo_container: Object.freeze({
    source: 'assets/ships/release/parts/pods/pod_cargo_container.glb',
    byMaterialName: Object.freeze({
      Material_Hull: 'painted_shell',
      Material_Accent: 'painted_shell',
      Material_Mechanical: 'worn_tool_metal',
    }),
    byRole: Object.freeze({
      hull: 'painted_shell',
      accent: 'painted_shell',
      mechanical: 'worn_tool_metal',
    }),
  }),

  // ---- 4. the landmark ------------------------------------------------------------------------
  place_station_trade_hub: Object.freeze({
    source: 'assets/ships/release/parts/places/place_station_trade_hub.glb',
    byMaterialName: Object.freeze({
      SF_HullDark_K0PBR: 'painted_shell',
      SF_HullMid_K0PBR: 'painted_shell',
      SF_Armor_K0PBR: 'bare_structure',
      SF_ServiceAccess_PBR: 'painted_shell_worn',
      SF_Machinery_K0PBR: 'worn_tool_metal',
      SF_DockingContact_PBR: 'worn_tool_metal',
      SF_Radiator_PBR: 'radiator_fin',
      SF_IndustrialMarking_PBR: 'industrial_marking',
      SF_Window_PBR: 'state_emission_window',
      SF_StructuralLight_PBR: 'state_emission_structure',
      SF_AmberEmission: 'state_emission_warm',
      SF_CyanEmission: 'state_emission_cool',
    }),
    byRole: Object.freeze({
      hull: 'painted_shell',
      service: 'painted_shell_worn',
      mechanical: 'worn_tool_metal',
      docking: 'worn_tool_metal',
      radiator: 'radiator_fin',
      glass: 'state_emission_window',
    }),
  }),

  // ---- 5. the industrial machine --------------------------------------------------------------
  // DELIBERATELY EMPTY. `worksPartLoader.js`'s own header states "Never mutate blueprint materials
  // or geometry", and `cloneMaterialForInstance` enforces it by returning the SHARED material for
  // every `LOD[01]_refinery` primitive — the furnace jacket, stack and tank are permanent structural
  // surfacing on purpose. Giving them per-instance clones to carry a family would defeat atlas
  // sharing and invite exactly the live-update-drifts-into-static-surfacing failure that rule exists
  // to prevent. So the Refinery body keeps its authored response, and this asset's contribution to
  // the slice is the furnace HEAT below — a surface that is already instance-owned, already driven
  // by machine state, and has never actually radiated. See `applyWorksFurnaceHeat`.
  place_works_refinery: Object.freeze({
    source: 'assets/ships/release/parts/works/place_works_refinery.glb',
    byMaterialName: Object.freeze({}),
    byRole: Object.freeze({}),
  }),
  // PQ-195.00: explicitly-empty blockout entries so the stem-key ⇒ table-entry
  // invariant holds (resolveIndustrialAssetKey already resolves these stems).
  // Empty maps apply nothing; the surfacing pass defines the real families.
  place_breakaway_sp07: Object.freeze({
    source: 'assets/ships/release/parts/places/place_breakaway_sp07.glb',
    byMaterialName: Object.freeze({}),
    byRole: Object.freeze({}),
  }),
  place_breakaway_fork: Object.freeze({
    source: 'assets/ships/release/parts/places/place_breakaway_fork.glb',
    byMaterialName: Object.freeze({}),
    byRole: Object.freeze({}),
  }),
});

/**
 * The furnace ember. A deep orange with the red channel saturated and a real green shoulder, so the
 * slit reads as radiating metal rather than a flat orange card. The existing state driver supplies
 * the intensity.
 */
export const WORKS_FURNACE_HEAT = Object.freeze({
  familyId: 'works_furnace_ember',
  emberHex: 0xff5a12,
  // The dark floor the live driver uses for a machine that is not running
  // (`asteroidRenderer3d.js`: `hot ? 1.25 + 0.55*sin : 0.08`). Assigned at bind time so the ember
  // starts cold: `bindAuthoredRefinery` also serves the PLACEMENT GHOST, which has no machine state
  // and never runs that driver. Without this the ghost would sit at three's default intensity of 1
  // — a furnace glowing on a machine that is not even built yet, the exact opposite of Law §5.
  darkIntensity: 0.08,
});

const FILE_STEM_TO_ASSET_KEY = Object.freeze({
  kestrel: 'kestrel',
  ashline_rig: 'ashline_rig',
  pod_cargo_container: 'pod_cargo_container',
  place_station_trade_hub: 'place_station_trade_hub',
  place_works_refinery: 'place_works_refinery',
  // PQ-195.00: blockout surfacing entries below are explicitly empty, so
  // applyIndustrialMaterialFamilies stays a no-op until the surfacing pass defines families.
  place_breakaway_sp07: 'place_breakaway_sp07',
  place_breakaway_fork: 'place_breakaway_fork',
});

function fileStem(value) {
  const token = String(value || '');
  if (!token) return '';
  const tail = token.split(/[\\/]/).pop() || '';
  return tail.replace(/\.glb$/i, '');
}

/**
 * Exact key resolution for the six named things. Returns `null` for everything else, which makes
 * `applyIndustrialMaterialFamilies` a no-op — an unrecognised asset is never touched.
 *
 * The sources are the identities each admission route already publishes:
 *   ships    — `authoredParts` from the `wrapShipWithAuthoredParts` swap payload. That list is
 *              `[...new Set(usedParts)]` where `noteUsed` pushes `record.url`
 *              (`partsLibrary.js:4937-4944`), so its elements are plain URL STRINGS, and the
 *              whole-ship hull record's url is the first of them (`noteUsed('hull', hullRecord)`
 *              at :4951). Record objects are accepted too because the place and station commits
 *              publish `authoredParts: [record.url]` through other shapes.
 *   cargo    — `boundary.userData.authoredPayloadAssetId` (set by `buildAuthoredCargoCapsule`)
 *   station  — `entity.data.archetypeGlb`
 *   works    — the loader's part id
 */
export function resolveIndustrialAssetKey(source = {}) {
  const parts = Array.isArray(source.authoredParts) ? source.authoredParts : null;
  if (parts) {
    for (const part of parts) {
      const url = typeof part === 'string' ? part : (part && (part.url || part.file || part.path));
      const key = FILE_STEM_TO_ASSET_KEY[fileStem(url)];
      if (key) return key;
    }
  }
  const userData = source.userData || null;
  if (userData) {
    const payload = FILE_STEM_TO_ASSET_KEY[fileStem(userData.authoredPayloadAssetId)];
    if (payload) return payload;
  }
  const data = source.entity && source.entity.data ? source.entity.data : null;
  if (data) {
    const archetype = FILE_STEM_TO_ASSET_KEY[fileStem(data.archetypeGlb)];
    if (archetype) return archetype;
    const payload = FILE_STEM_TO_ASSET_KEY[fileStem(data.authoredPayloadAssetId)];
    if (payload) return payload;
  }
  const explicit = FILE_STEM_TO_ASSET_KEY[fileStem(source.assetId || source.partId || source.file)];
  return explicit || null;
}

function authoredBaseline(material) {
  const existing = material.userData && material.userData[BASE_STAMP];
  if (existing) return existing;
  const base = {
    roughness: Number.isFinite(material.roughness) ? material.roughness : null,
    metalness: Number.isFinite(material.metalness) ? material.metalness : null,
    envMapIntensity: Number.isFinite(material.envMapIntensity) ? material.envMapIntensity : null,
    emissiveIntensity: Number.isFinite(material.emissiveIntensity) ? material.emissiveIntensity : null,
    emissiveRgb: material.emissive?.isColor
      ? [material.emissive.r, material.emissive.g, material.emissive.b] : null,
  };
  material.userData = { ...(material.userData || {}), [BASE_STAMP]: base };
  return base;
}

/**
 * Resolution chain, in order:
 *   1. the authored glTF material name, when it survived into the live graph;
 *   2. `userData.spacefaceMaterialRole`, the coarse role `authoredMaterialProfiles.js` derives from
 *      that authored name at load time.
 *
 * Step 2 is required because the ship route renames shared materials:
 * `partsLibrary.js` `sharedMaterialFor` assigns `material.name = authoredMaterialName(...)`, which
 * yields a program-family token such as `SF_Shared_hull_hull`. The semantic role survives in
 * userData and is read by several live sites in `partsLibrary.js`, so it is a durable key — it is
 * simply coarser, and the per-asset `byRole` tables say exactly what that coarseness costs.
 */
export function resolveMaterialFamilyId(material, assetKey) {
  const surfacing = INDUSTRIAL_ASSET_SURFACING[assetKey];
  if (!surfacing || !material) return null;
  const byName = surfacing.byMaterialName[String(material.userData?.spacefaceAuthoredMaterialName || material.name || '')];
  if (byName) return byName;
  const role = String(material.userData?.spacefaceMaterialRole || '').trim().toLowerCase();
  return (role && surfacing.byRole[role]) || null;
}

// UV grain frequency along each axis, then roughness range. All families use
// the same shader. A late owner override retargets the existing uniform.
const grainUniforms = new WeakMap();
const smoothGrain = Object.freeze([1, 1, 0]);
export function industrialGrainUniform(material, scale, amount) {
  let uniform = grainUniforms.get(material);
  if (uniform) return uniform;
  const id = material.userData?.[FAMILY_STAMP];
  const value = id ? MATERIAL_FAMILIES[id]?.grain || smoothGrain : [scale, scale, amount];
  uniform = { value: material.userData?.spacefaceProgramCanonExempt ? smoothGrain : value };
  grainUniforms.set(material, uniform);
  return uniform;
}

function applyMaterialFamily(material, familyId) {
  const family = MATERIAL_FAMILIES[familyId];
  if (!family || material.userData?.spacefaceProgramCanonExempt) {
    restoreAuthoredMaterialResponse(material);
    return false;
  }
  // Standard/physical only: `roughness`/`metalness`/`envMapIntensity` are meaningless elsewhere and
  // a basic or shader material must never be silently reinterpreted.
  if (!material.isMeshStandardMaterial && !material.isMeshPhysicalMaterial) return false;
  authoredBaseline(material);
  const { baseline: base, industrialFamily, substance } = resolveSurfaceDescriptor(material, {
    industrialFamily: familyId, substance: family.substance,
  });
  material.userData[BASE_STAMP] = base;
  material.userData.sfIndustrialSubstance = substance;

  if (Number.isFinite(family.roughness) && base.roughness !== null) {
    material.roughness = clampNumber(base.roughness * family.roughness, 0.02, 1);
  }
  if (Number.isFinite(family.metalness) && base.metalness !== null) {
    material.metalness = clampNumber(base.metalness * family.metalness, 0, 1);
  }
  if (Number.isFinite(family.env) && 'envMapIntensity' in material) {
    material.envMapIntensity = family.env;
  }
  if (Number.isFinite(family.emissiveIntensity)) {
    // Never light something the author left dark. A black emissive means "this surface does not
    // emit", and inventing radiance for it is exactly the permanent-glow failure this leaf exists to
    // avoid. The Refinery furnace slit is the one deliberate exception and has its own entry point.
    if (material.emissive && material.emissive.getHex() !== 0) {
      material.emissiveIntensity = family.emissiveIntensity;
    }
  }
  material.userData[FAMILY_STAMP] = industrialFamily;
  const uniform = grainUniforms.get(material);
  if (uniform) uniform.value = family.grain || smoothGrain;
  return true;
}

/**
 * Apply the asset's family mapping to every material reachable from `root`, once.
 *
 * Shared materials are mutated IN PLACE and identically for every mesh that references them, so
 * `spacefaceBatchKey` grouping stays consistent and no batch is split. Node names, sockets, hooks,
 * transforms, geometry and collision meshes are never read for mutation — the traversal only visits
 * `object.material`.
 */
export function applyIndustrialMaterialFamilies(root, assetKey, options = {}) {
  const summary = {
    assetKey: assetKey || null, applied: 0, preserved: 0, families: {}, preservedNames: [],
  };
  const surfacing = INDUSTRIAL_ASSET_SURFACING[assetKey];
  if (!root || typeof root.traverse !== 'function' || !surfacing) return summary;
  const seen = options.seen instanceof Set ? options.seen : new Set();
  root.traverse((object) => {
    const materials = Array.isArray(object?.material)
      ? object.material
      : (object?.material ? [object.material] : []);
    for (const material of materials) {
      if (!material || seen.has(material)) continue;
      seen.add(material);
      const familyId = resolveMaterialFamilyId(material, assetKey);
      if (!familyId || !applyMaterialFamily(material, familyId)) {
        summary.preserved += 1;
        if (material.name && summary.preservedNames.length < 32) summary.preservedNames.push(material.name);
        continue;
      }
      summary.applied += 1;
      summary.families[familyId] = (summary.families[familyId] || 0) + 1;
    }
  });
  return summary;
}

/**
 * The Refinery furnace slit.
 *
 * `asteroidRenderer3d.js` has always driven this surface by machine state — hot while
 * running/throttled/limited, 0.08 otherwise — through `setFurnaceIntensity`, which sets
 * `emissiveIntensity` and nothing else. But `Material_slit_LOD0/LOD1` ship NO `emissiveFactor`, so
 * `GLTFLoader` leaves `emissive = 0x000000` and every emissive branch in
 * `authoredMaterialProfiles.js` is guarded by `emissive.getHex() !== 0`. The slit has been wired to
 * the sim the whole time and has never radiated: intensity x black is black.
 *
 * This assigns the ember colour the existing driver needs. The STATE MAP IS NOT TOUCHED — Asteroid
 * Works Law §5 (a starved or unpowered machine goes dark; the gold want chip carries the fault;
 * coral is lamp-only) stays exactly as ruled. This colours the heat; it does not re-map the states.
 */
export function applyWorksFurnaceHeat(materials) {
  const rows = Array.isArray(materials) ? materials : (materials ? [materials] : []);
  let lit = 0;
  for (const material of rows) {
    if (!material || !material.emissive || typeof material.emissive.setHex !== 'function') continue;
    if (material.userData?.[FAMILY_STAMP] === WORKS_FURNACE_HEAT.familyId) { lit += 1; continue; }
    authoredBaseline(material);
    material.emissive.setHex(WORKS_FURNACE_HEAT.emberHex);
    // Start cold. A live machine's driver overwrites this every frame; a placement ghost has no
    // driver at all, so the floor is what keeps an unbuilt furnace dark.
    material.emissiveIntensity = WORKS_FURNACE_HEAT.darkIntensity;
    material.userData = {
      ...(material.userData || {}),
      [FAMILY_STAMP]: WORKS_FURNACE_HEAT.familyId,
      sfFurnaceBaseFamily: material.userData[FAMILY_STAMP] ?? null,
      sfFurnaceEmberHex: WORKS_FURNACE_HEAT.emberHex,
    };
    lit += 1;
  }
  return lit;
}

/** Test-only: restore a material to the values it was authored with. */
export function restoreAuthoredMaterialResponse(material) {
  const base = material && material.userData && material.userData[BASE_STAMP];
  if (!base) return false;
  if (base.roughness !== null) material.roughness = base.roughness;
  if (base.metalness !== null) material.metalness = base.metalness;
  if (base.envMapIntensity !== null) material.envMapIntensity = base.envMapIntensity;
  if (base.emissiveIntensity !== null) material.emissiveIntensity = base.emissiveIntensity;
  if (base.emissiveRgb && typeof material.emissive?.setRGB === 'function') {
    material.emissive.setRGB(...base.emissiveRgb);
  }
  if (material.userData[FAMILY_STAMP] === WORKS_FURNACE_HEAT.familyId) {
    delete material.userData.sfFurnaceBaseFamily;
    delete material.userData.sfFurnaceEmberHex;
  }
  const uniform = grainUniforms.get(material);
  if (uniform) uniform.value = smoothGrain;
  delete material.userData[FAMILY_STAMP];
  delete material.userData.sfIndustrialSubstance;
  delete material.userData[BASE_STAMP];
  return true;
}

export const INDUSTRIAL_MATERIAL_BASE_STAMP = BASE_STAMP;
export const INDUSTRIAL_MATERIAL_FAMILY_STAMP = FAMILY_STAMP;

