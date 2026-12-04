// Recover Codex's stranded generated textures into a durable, catalogued texture library.
//
// 53 images were generated for this graphics pass; only 8 reached the repository. This script
// copies the source images into assets/incubator/texture_library/source/ under descriptive names
// derived from their recovered generation prompts, and writes a manifest that records the exact
// prompt, hash and size. Later additions to the library survive a recovery run.
//
//   node scripts/recover-texture-library.mjs --dry-run
//   node scripts/recover-texture-library.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const ROOT = process.cwd();
const GEN_DIR = 'C:/Users/93rob/.codex/generated_images/01a2160e-0da1-7d72-af92-f8c3fc102241';
const LIB = 'assets/incubator/texture_library';
const DRY = process.argv.includes('--dry-run');

// Curated names, derived from each generation prompt. `usage` records what is already wired.
// family groups textures that a material role can pick from.
const CATALOG = {
  'exec-525f47b0-83c0-4fe0-8c0e-d971963c6bdd': ['foundry_deck_charcoal_dark', 'deck', 'Swarm foundry deck: dark charcoal seamless steel, fine mottling, restrained grime.'],
  'exec-62673043-8a41-4a7a-89ac-ef933297a7ff': ['foundry_deck_light_worn', 'deck', 'Foundry deck: light grey worn steel plate, broad industrial abrasion readable at distance.'],
  'exec-9a05c2ac-0273-496f-92e3-25da8c981f9c': ['painted_ochre_industrial_worn', 'paint', 'Muted warm ochre painted steel, rubbed paint and dark scuffs (industrial machines).'],
  'exec-d3488dbe-13af-49dc-b02f-132b18bb4105': ['painted_navy_alloy_worn', 'paint', 'Dark desaturated navy painted alloy, restrained abrasion (customs pylon).'],
  'exec-d7840cb7-84f2-4040-9d15-90db526db547': ['hull_sheet_edit_panel_preserved_a', 'hull', 'Edited 256 hull sheet: wear added, panel seams and rivets preserved.'],
  'exec-56259644-a1b3-437a-bbf3-511564efc2b4': ['hull_sheet_edit_panel_preserved_b', 'hull', 'Edited hull sheet for dark tints: per-panel value variation, seams preserved.'],
  'exec-4d85aedf-a8c4-4a72-98c0-1360f5d0f35b': ['hull_sheet_edit_panel_interiors', 'hull', 'Edited hull sheet: panel interiors aged, all edges/rivets preserved.'],
  'exec-10481452-2790-432c-8d59-0595982bde6e': ['paint_multiplier_near_white_chips', 'paint', 'Near-white paint multiplier with chipped-metal detail (crusher).'],
  'exec-8bd51255-fd3e-404e-833f-8f5272799140': ['rock_igneous_granular', 'rock', 'Asteroid cross-section: granular igneous rock, mineral grains, subtle fractures.'],
  'exec-7d789a8a-e61d-4afb-b4c3-64c57d50c4d0': ['rock_silicate_low_contrast', 'rock', 'Silicate asteroid albedo, low contrast, no baked lighting (engine-lit).'],
  'exec-a31ff5bb-8958-43d1-97ac-44e8f9c2e404': ['foundry_deck_charcoal_oxidised', 'deck', 'Foundry floor: dark charcoal steel, scuffs, pitting, tiny warm oxidised flecks.'],
  'exec-643c24fb-7fad-4f17-9030-b04431e97148': ['hull_panel_multiplier_neutral', 'hull', 'Neutral grey hull-plate multiplier: rubbed paint, scuffs, chips, subtle streaks.'],
  'exec-629592a1-a45c-4421-87f0-c6764e097850': ['hull_multiplier_near_white_235', 'hull', 'Near-white (RGB 235) worn-metal multiplier, visible under colour tints.'],
  'exec-8a1b9baf-d7ca-4f6c-8364-1cbc665ef45d': ['solar_cells_fine_grid', 'tech', 'Solar panel: navy-black silicon cells, fine grid, silver busbars, space scuffs.'],
  'exec-a27ea913-d6a4-4778-b8bf-984489d2e0dd': ['solar_cells_4x4_cobalt', 'tech', 'Solar panel: 4x4 rich cobalt/navy cells, crisp pale conductive lines.'],
  'exec-8ce25be9-f680-4fe2-9864-c269123e85c6': ['maintenance_walkway_grating', 'deck', 'Industrial walkway deck: cool grey plates, regular small dark grate slots.'],
  'exec-593c459f-ed9f-4a7b-ba2c-24fe81b96374': ['authority_panels_multiplier', 'paint', 'Near-white authority-equipment multiplier: broad panel grid seams, fine detail.'],
  'exec-f017a295-e0ae-420b-a9a5-0377d41ec7bb': ['foundry_deck_scuffed_grey', 'deck', 'Heavy foundry floor: light grey, broad scuffs, scrape streaks, soot.'],
  'exec-5a70056f-635f-4bfb-bfcd-36360eaf9264': ['cargo_container_corrugated', 'container', 'Cargo container multiplier: vertical corrugated ribs, near-white paint, scratches.'],
  'exec-1b549458-8636-4e0c-a292-15e6abddd8b0': ['comms_dish_parabolic', 'tech', 'Circular parabolic comms dish surface, radial segments, centred for UV mapping.'],
  'exec-a1861966-799a-467b-b738-05ebc00165cd': ['weapon_housing_ceramic_grey', 'weapon', 'Weapon housing: warm light grey ceramic metal, machined rectangular detail.'],
  'exec-236f464e-3b10-4b85-a3e4-f8a5571bcfbf': ['salvage_steel_rusted', 'metal', 'Worn steel plating for salvage machines: grey with restrained rust patches.'],
  'exec-87d3a1a0-e45f-4d1f-835b-49b4b0fd0061': ['monolith_carved_stone', 'rock', 'Ancient carved monolith: cool mid-grey basalt, engraved geometric channels. [LIVE]'],
  'exec-eeea1c77-bc82-4754-bb87-fea8e09ec4e7': ['fungal_membrane_pale', 'organic', 'Dry pale fungal membrane: fibres and folded lamellae on an alien relay organ.'],
  'exec-690f3f81-4bb2-4b58-80d0-3bd6f5a07fc3': ['atlas_edit_bluish_islands', 'atlas', 'Edited station atlas: detail inside bluish-grey islands, UV layout preserved.'],
  'exec-abd097e5-a93a-4e8b-a7f9-ede008d19388': ['atlas_edit_station_1024', 'atlas', 'Edited 1024 station atlas: islands and black/gold/orange detail preserved.'],
  'exec-0d93b1f1-7f4b-43b5-85c8-96a69251634a': ['hull_torn_cross_section', 'wreck', 'Ship hull cross-section: heat-scorched charcoal, torn layered fibres, soot.'],
  'exec-af26caa0-e59e-49df-82a7-16519a2e223e': ['ringworld_inhabited_surface', 'landmark', 'Ringworld inhabited surface: miniature industrial city blocks from above.'],
  'exec-5145490d-c503-4ff2-83d0-8d463347dc5a': ['hangar_floor_plate_grey', 'deck', 'Hangar floor plate: neutral light grey, brushed grain, small scuffs.'],
  'exec-730d566e-b9c0-4e06-a662-b57056146449': ['brushed_steel_pale_silver', 'metal', 'Brushed steel edited to pale silver near-white, scratches preserved.'],
  'exec-8251f51a-da71-4bbd-94a2-26f97c72d98d': ['rescue_capsule_hatch', 'detail', 'Rescue capsule end hatch: octagonal recessed pressure hatch, graphite metal.'],
  'exec-088fc5da-12d7-4849-8d2e-8446328e138c': ['engine_trim_cyan_stripes', 'engine', 'Engine trim sheet: cyan stripes kept, graphite palette, service wear added.'],
  'exec-9722e6a2-ae12-4c9f-bd26-01106429c302': ['engine_trim_graphite_grid', 'engine', 'Engine trim sheet: graphite panel grid, grain and seam detail added.'],
  'exec-e3f81fab-e18c-40b0-a21b-fed48de7737f': ['foundry_deck_brushed_weld', 'deck', 'Foundry floor: light grey brushed steel, irregular scuffs, weld and file marks.'],
  'exec-0a697af8-de6b-4156-9d7e-c30a0f2bcd15': ['foundry_deck_pale_230', 'deck', 'Foundry deck at RGB 230 for shader multiplication; pale silver.'],
  'exec-167cf6c2-ec7e-4f92-a314-50b7c9d4e7a5': ['foundry_deck_plate_pale_worn', 'deck', 'Single foundry floor plate: pale near-white, large-scale grey wear.'],
  'exec-5afc513b-b0f0-4ca9-ab69-21718113ae8e': ['scrap_metal_multiplier_orange', 'scrap', 'Scrap metal sheet as bright multiplier for an orange material (225-245).'],
  'exec-f9348124-69d2-427a-b3c9-b14ede119856': ['painted_charcoal_mining_machine', 'paint', 'Dark charcoal painted steel for a compact mining machine; subtle scuffs.'],
  'exec-766e679e-a29a-4d64-88d1-558fc60ac119': ['painted_charcoal_chips_silver', 'paint', 'Charcoal paint with chips exposing silver metal; hairline scratches. [LIVE]'],
  'exec-70c7c7e2-d1af-453a-a429-d5700f93811e': ['painted_cool_grey_mining_worn', 'paint', 'Light cool grey mining-machine paint: rubbed scuffs, thin scratches. [LIVE]'],
  'exec-94866c36-954a-4e40-babd-30fe0ac973c7': ['painted_dark_brown_rubbed', 'paint', 'Dark brown charcoal machinery paint: large rubbed patches, pale chips.'],
  'exec-a5beeb20-55f9-40f2-954d-8e13f2316614': ['bulkhead_fractured_burnt', 'wreck', 'Fractured freighter bulkhead: burnt charcoal/brown, torn sheet layers. [LIVE]'],
  'exec-355daf02-6d0f-4ff3-a8fb-a8d06b0f1127': ['paint_multiplier_light_grey_subtle', 'paint', 'Very light grey multiplier: subtle scuffs, chips, mottled paint, brushed grain.'],
  'exec-db094dd7-e6c9-475e-89d0-560c52b3ed08': ['paint_overlay_patches_chipped', 'paint', 'Pale grey overlay: larger chipped-paint patches and rubbed abrasion.'],
  'exec-1aa461ea-03f9-497e-990b-de5d4c7ffd42': ['hull_plating_scorched_bronze', 'wreck', 'Damaged hull plating: deep charcoal brown, scorched paint, soot, small pitting.'],
  'exec-1cd69c1a-7d67-44dd-9a07-785029dc051d': ['fungal_mycelium_ivory', 'organic', 'Ivory fungal mycelium and papery gills, branching fibrous ridges. [LIVE]'],
  'exec-4a825850-df74-4e39-9b43-164e9d9e0f2f': ['atlas_edit_orange_stripes', 'atlas', 'Edited atlas: orange diagonal stripes and grid lines preserved, detail added.'],
  'exec-8e46a914-d655-4acf-946c-2dbb0ab52fdf': ['paint_wear_neutral_pale', 'paint', 'Pale neutral paint wear: small scuffs, hairline scratches, even wear. [LIVE x2]'],
  'exec-b51b2118-0ae2-4065-864c-1d98a1ff4a40': ['hull_panels_cool_blue_grey', 'hull', 'Cool blue-grey hull: legible panel seams, access hatches, fasteners, scuffs. [LIVE]'],
  'exec-1b1c13f3-7817-4218-89eb-af3462653f0b': ['rock_fractured_slate', 'rock', 'Freshly fractured asteroid rock: warm slate/brown strata, angular flecks.'],
  'exec-b85a059b-ee28-4d24-b335-bc3d1c0f98c7': ['cargo_container_teal_ribbed', 'container', 'Teal cargo container: ribbed steel panels, bolted seams, chipped edges.'],
  'exec-71dc805c-1c31-45db-b5e0-2c20578410a6': ['armor_ceramic_offwhite', 'armor', 'Intact armour: warm off-white ceramic composite panels, recessed seams, fasteners.'],
  'exec-d14e1184-0eef-4bde-b755-451c59ffffcf': ['engine_housing_graphite_soot', 'engine', 'Engine housing: dark graphite gunmetal, brushed grain, heat staining and soot.'],
};

const rows = JSON.parse(fs.readFileSync(path.join(ROOT, '.devshots/zcode-mine/library-raw.json'), 'utf8'));
const outDir = path.join(ROOT, LIB, 'source');
if (!DRY) fs.mkdirSync(outDir, { recursive: true });

const manifest = [];
const missing = [];
for (const r of rows) {
  const entry = CATALOG[r.file.replace('.png', '')];
  if (!entry) { missing.push(r.file); continue; }
  const [name, family, purpose] = entry;
  const src = path.join(GEN_DIR, r.file);
  if (!fs.existsSync(src)) { missing.push(r.file); continue; }
  const dst = path.join(outDir, `${name}.png`);
  const bytes = fs.readFileSync(src);
  if (!DRY) fs.writeFileSync(dst, bytes);
  manifest.push({
    name,
    family,
    file: `${LIB}/source/${name}.png`,
    purpose,
    prompt: r.prompt,
    bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    sourceGenerationId: r.file.replace('.png', ''),
  });
}

if (!DRY) {
  const manifestPath = path.join(ROOT, LIB, 'manifest.json');
  const existing = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : {};
  const textures = new Map((existing.textures || []).map((entry) => [entry.name, entry]));
  for (const entry of manifest) textures.set(entry.name, { ...textures.get(entry.name), ...entry });
  const allTextures = [...textures.values()];
  fs.writeFileSync(manifestPath, JSON.stringify({
    ...existing,
    about: 'Recovered generated texture library. Source images are full resolution; derive sized/compressed '
      + 'release textures from these rather than loading them directly. Every entry records its exact '
      + 'generation prompt so the look can be reproduced or extended.',
    recoveredFrom: 'Codex thread 01a2160e-0da1-7d72-af92-f8c3fc102241, 2026-11-25/28',
    recoveredOn: '2026-11-28',
    count: allTextures.length,
    families: [...new Set(allTextures.map((m) => m.family))].sort(),
    textures: allTextures,
  }, null, 2) + '\n');
}

const byFamily = new Map();
for (const m of manifest) byFamily.set(m.family, (byFamily.get(m.family) || 0) + 1);
console.log(`${DRY ? 'would recover' : 'recovered'} ${manifest.length} textures into ${LIB}/source/`);
console.log('families:', [...byFamily.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${v}`).join(' '));
if (missing.length) console.log('UNCATALOGUED:', missing);
