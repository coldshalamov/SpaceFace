#!/usr/bin/env node
// Forge publish: one command from forge ship files to live, packaged game bodies.
//   node tools/blender/forge/publish.mjs hornet [--skip-blender]
//   node tools/blender/forge/publish.mjs hornet,kestrel,place_cargo_pod_standard [--skip-blender]
//   node tools/blender/forge/publish.mjs hornet kestrel [--skip-blender]
//   node tools/blender/forge/publish.mjs atlas --skip-census      # LOD/texture/material-only work
//   node tools/blender/forge/publish.mjs var_station_kit_choir_v01 --keep-station-finish --skip-census
//
// Per body: 1. Blender builds the ship and exports the contract GLB(s) into assets/ships/parts/*
//           1b. when the checkout's body was the material-collapse cook, cook the fresh export again
//           2. parts_manifest row: forge material names, drive hook, note; then --sync
//           3. release build (KTX2 + meshopt) for exactly that body's files
// Once per run: 4. render-package pilots: refresh release hashes, mark forge hooks dynamic,
//                  rebuild those bodies' packages
//               5. model-truth census regenerated (test/model-truth-census.test.mjs requires the
//                  committed census to equal a fresh run, so the whole file is kept)
//                  --skip-census leaves it alone: the census holds the measured sizes the
//                  simulation collides with, so a pass that changes only lower tiers, textures or
//                  materials must not move it. The lead re-measures it in its own commit.
// Batch mode exists because steps 4-5 dominate: publish everything first, pay them once.
// Every step is the repo's own tooling; this script only sequences it.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { sealCookedRig } from './sealCookedRig.mjs';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const FLEET = JSON.parse(readFileSync(join(ROOT, 'tools/blender/forge/fleet.json'), 'utf8'));
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const shipIds = args.flatMap((a) => a.split(',')).map((s) => s.trim()).filter(Boolean);
if (!shipIds.length) throw new Error('usage: publish.mjs <id>[,<id>...] [--skip-blender]');
for (const id of shipIds) {
  if (!FLEET.ships[id]) throw new Error(`unknown forge ship ${id}; known: ${Object.keys(FLEET.ships).join(', ')}`);
}

const BLENDER = process.env.BLENDER || 'blender';
const run = (cmd, args, opts = {}) => {
  console.log(`[publish] ${cmd} ${args.join(' ')}`);
  try {
    return execFileSync(cmd, args, { cwd: ROOT, stdio: opts.quiet ? 'pipe' : 'inherit', encoding: 'utf8', maxBuffer: 1 << 28 });
  } catch (error) {
    if (error.stdout) process.stdout.write(error.stdout);
    if (error.stderr) process.stderr.write(error.stderr);
    throw error;
  }
};

const pilotsDoc = JSON.parse(readFileSync(join(ROOT, 'assets/ships/render-packages/pilots.json'), 'utf8'));
const pilotKeys = new Set();
const releaseIds = new Set();
const placeIds = new Set();
const manifestPath = join(ROOT, 'assets/ships/parts/parts_manifest.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
let manifestTouched = false;

// Some shipped hulls are the material-collapse cook of the Forge export (`scripts/cook-collapse-
// materials.mjs`: same-texture paints folded into one vertex-tinted material, steady emissives into
// one palette). Blender knows nothing about it, so a plain re-export used to revert such a hull to
// its raw export (Atlas: 9 materials -> 16, 2026-12-04). Publish reads the cook off the body the
// checkout already has and re-applies it after every export.
function cookedState(dir, files) {
  let collapse = false;
  let retro = false;
  for (const f of files) {
    const path = join(ROOT, 'assets/ships/parts', dir, `${f}.glb`);
    if (!existsSync(path)) return null;
    const glb = readFileSync(path);
    const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8'));
    const imageOf = (texture) => json.images?.[texture?.extensions?.KHR_texture_basisu?.source ?? texture?.source];
    collapse = collapse || (json.textures || []).some((texture) => /signal_palette_emissive/i.test(imageOf(texture)?.name || ''));
    // A body with no steady emissives to fold has no palette; its vertex tint is the cook's other mark.
    collapse = collapse || (json.meshes || []).some((mesh) => mesh.primitives.some((prim) => prim.attributes.COLOR_0 !== undefined));
    retro = retro || (json.nodes || []).some((node) => /^SOCKET_Retro_/.test(node.name || ''));
  }
  return { collapse, retro };
}

const fixedFoils = new Set([
  'wasp_free_militia', 'wasp_scn_patrol', 'wasp_quiet_ghost', 'wasp_mts_escort',
  'hornet_scn_interdictor',
]);
const sharedSteel = new Set(['ashline_rig_quiet', 'ashline_dart_choir', 'ashline_lode_vael']);

const runBlender = !process.argv.includes('--skip-blender');
for (const shipId of shipIds) {
  const entry = FLEET.ships[shipId];
  const place = entry.layout === 'place';
  const dir = place ? (entry.parts_dir || 'places') : 'wholeships';
  const files = entry.layout === 'player' || entry.separate_lods || shipId === 'sable_patchwork'
    ? [entry.file, `${entry.file}_lod1`, `${entry.file}_lod2`]
    : [entry.file];
  const cook = runBlender && !place ? cookedState(dir, files) : null;
  if (runBlender) {
    const kit = /^var_station_kit_.*_v01$/.test(shipId);
    const path = join(ROOT, 'assets/ships/parts', dir, entry.file + '.glb');
    const finish = kit && process.argv.includes('--keep-station-finish') ? readFileSync(path) : null;
    run(BLENDER, ['-b', '--python', `tools/blender/forge/ships/${shipId}.py`, '--', '--live'], { quiet: true });
    if (kit) {
      const { textureStationKit } = await import('../../../scripts/texture-station-kit.mjs');
      await textureStationKit(path, path, finish);
    }
  }
  if (cook?.collapse) {
    run('node', ['scripts/cook-collapse-materials.mjs', `--files=${files.map((f) => `assets/ships/parts/${dir}/${f}.glb`).join(',')}`,
      '--in-place', ...(cook.retro ? ['--bake-retro'] : []),
      // These NPCs shipped with their small pivots or steel surfaces
      // folded into the chassis. Leave the animated player hulls alone.
      ...(fixedFoils.has(shipId) ? ['--bake-micro-motion'] : []),
      ...(sharedSteel.has(shipId) ? ['--merge-brushed-metal'] : [])]);
  }

  sealCookedRig(ROOT, entry, files);

  // manifest row. Some families (Drifter) are released from build-sg04's WHOLE_SHIP_FILES list,
  // not a manifest row.
  const row = manifest.parts.find((r) => r.id === (place ? entry.file : `wholeship_${entry.file}`)) || null;
  // Only 'places'/'works' manifest categories go through the place release pipeline (D94);
  // other place-layout bodies (e.g. pods/) release via sg04 under their manifest part id.
  const placeOwned = place && row != null && (row.category === 'places' || row.category === 'works');
  for (const f of files) {
    if (placeOwned) placeIds.add(f);
    else if (place && row) releaseIds.add(row.id);
    else releaseIds.add(`wholeship_${f}`);
  }
  // Pilot keys are found by the release file they package (Wasp's LOD0 pilot is plain 'wasp').
  for (const f of files) {
    const hit = pilotsDoc.pilots.find((p) => p.sourceUrl === `assets/ships/release/parts/${dir}/${f}.glb`);
    if (!hit) throw new Error(`no render-package pilot packages ${dir}/${f}.glb`);
    pilotKeys.add(hit.key);
  }

  if (row) {
    // Tint slots name only materials this body actually carries (a ship without a livery stripe has
    // no Material_Accent).
    const glb = readFileSync(join(ROOT, 'assets/ships/parts', dir, `${entry.file}.glb`));
    const glbJson = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8'));
    const present = new Set((glbJson.materials || []).map((m) => m.name));
    row.tintable = Object.fromEntries(Object.entries({
      hull: 'Material_Hull', dark: 'Material_Armor', mechanical: 'Material_Mechanical',
      accent: 'Material_Accent', canopy: 'Material_Canopy', thruster: 'Material_Thruster',
    }).filter(([, name]) => present.has(name)));
    row.hooks = place ? [] : ['HOOK_DRIVE_CORE'];
    if (entry.note) row.note = entry.note;
    manifestTouched = true;
  }
}
if (manifestTouched) writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
run('node', ['scripts/check-parts-manifest.mjs', '--sync'], { quiet: true });

// 3. release (place assets are owned by the place release pipeline since D94)
if (releaseIds.size) {
  run('node', ['scripts/build-sg04-release-assets.mjs', '--no-clean', '--only', [...releaseIds].join(',')], { quiet: true });
}
if (placeIds.size) {
  run('node', ['scripts/build-place-release-assets.mjs', '--ids', [...placeIds].join(',')], { quiet: true });
}

// 4. packages
const pilotsPath = join(ROOT, 'assets/ships/render-packages/pilots.json');
const pilots = JSON.parse(readFileSync(pilotsPath, 'utf8'));
const list = Array.isArray(pilots) ? pilots : (pilots.pilots || pilots.packages);
// Flight-static packages are fully merged: their pilots must not carry dynamic-name groups.
const flightStaticKeys = new Set(
  JSON.parse(readFileSync(join(ROOT, 'assets/ships/render-packages/flight-static-v3.json'), 'utf8')).packages || [],
);
for (const key of pilotKeys) {
  const pilot = list.find((p) => p.key === key);
  if (!pilot) throw new Error(`no render-package pilot ${key}`);
  const file = pilot.sourceUrl.split('/').pop().replace('.glb', '');
  // Separate working-ship exports still carry the mechanical pivot at distance.
  const entry = Object.values(FLEET.ships).find(row => row.file === file ||
    (row.separate_lods && row.file === file.replace(/_lod[12]$/, '')));
  pilot.dynamicNameIncludes = entry?.dynamic_name_includes || (flightStaticKeys.has(key)
    ? []
    : ['HOOK_DRIVE', 'HOOK_NAV', 'HOOK_SECONDARY', 'HOOK_SENSOR', 'HOOK_ARMOR']);
}
writeFileSync(pilotsPath, `${JSON.stringify(pilots, null, 2)}\n`);
run('node', ['scripts/refresh-render-package-pilots.mjs', `--only=${[...pilotKeys].join(',')}`], { quiet: true });
// Each package is sealed against its own input descriptor, so only the bodies published here are rebuilt.
run('node', ['scripts/build-render-package-pilots.mjs', `--only=${[...pilotKeys].join(',')}`], { quiet: true });

// 5. census
if (process.argv.includes('--skip-census')) console.log('[publish] census left as committed (--skip-census)');
else run('node', ['scripts/model-truth-census.mjs'], { quiet: true });
console.log(`[publish] ${shipIds.join(', ')}: ${[...releaseIds].join(', ')} live`);
