#!/usr/bin/env node
// Regenerate the three photographic views and Swarm's one-weapon variants directly
// from the released and fitted flight models. No modelling application is needed.
//
// node scripts/fleet/game-lock.mjs run -- node tools/art/render_hull_posters.mjs [ship_mule ...]
//   --out=folder        render to a proof folder and leave the published art alone
//   --hud-only          regenerate the flight schematics from the release GLBs
//   --jig-only          regenerate the Adventure refit outlines
//   --holo-only         regenerate the phosphor glyphs from the top photographs
//   --write-posters-js  rewrite the list of available views when adding a new hull
//
import { execFileSync } from 'node:child_process';
import { startBenchServer } from '../../scripts/lib/benchServer.mjs';
import { loadPlaywright } from '../../scripts/lib/load-playwright.mjs';
import { swarmFitFile } from '../../src/ui/swarmHullPoster.js';
import { swarmOpeningGuns } from '../../src/data/survivalDraft.js';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
import { ordinaryWholeShipVisualForEntity, WHOLE_SHIP_FILE_BY_DEF_ID } from '../../src/data/wholeShipVisualIdentity.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PUBLISHED = path.join(ROOT, 'assets/ui/renders/hulls');
const destination = process.argv.find(a => a.startsWith('--out='));
const OUT = destination ? path.resolve(destination.slice(6)) : PUBLISHED;
const TMP = process.env.SF_POSTER_TMP || path.join(os.tmpdir(), 'sf-hull-posters');
const MANIFEST = path.join(OUT, 'manifest.json');
const POSTERS_JS = path.join(ROOT, 'src/ui/hullPosters.js');
const releaseIO = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

export const PLAYER_HULLS = {
  ship_kestrel: 'kestrel', ship_pelican: 'pelican_production_v1', ship_wasp: 'wasp_production_v1',
  ship_hornet: 'hornet_production_v1', ship_mule: 'mule_production_v1', ship_drifter: 'drifter_production_v1',
  ship_ironback: 'ironback_production_v1', ship_hawser: 'yard_tug', ship_bastion: 'bastion_production_v1',
  ship_atlas: 'atlas_production_v1', ship_ranger: 'ranger_production_v1', ship_warden: 'warden_production_v1',
  ship_colossus: 'colossus_production_v1', ship_leviathan: 'leviathan_production_v1',
  ship_saucer: 'saucer_production_v1',
};
const VIEWS = { hero: [2400, 1350], side: [2400, 1100], top: [1024, 1024] };

const BLENDER = process.env.BLENDER || 'blender';
const PYTHON = process.env.PYTHON || 'python3';
// Windows indexers/AV briefly lock a just-written file (errno -4094 UNKNOWN); a lost manifest write
// throws away a six-minute render, so retry the write a few times before giving up.
function writeRetry(file, text, tries = 6) {
  for (let i = 0; ; i += 1) {
    try { return writeFileSync(file, text); } catch (err) {
      if (i >= tries - 1) throw err;
      const until = Date.now() + 500 * (i + 1);
      while (Date.now() < until) { /* spin: the script is synchronous */ }
    }
  }
}
const run = (cmd, args) => execFileSync(cmd, args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 26 }).toString();

async function renderHudPlan(id, file) {
  const glb = path.join(ROOT, 'assets/ships/release/parts', file);
  const unpacked = path.join(TMP, `${id}.hud.glb`);
  const raw = path.join(TMP, `${id}.hudraw.png`);
  // Blender's glTF importer cannot read the released meshopt payload. Decode the model and
  // discard texture encodings, keeping geometry, metadata and material names for the line pass.
  await MeshoptDecoder.ready;
  const model = await releaseIO.read(glb);
  for (const texture of model.getRoot().listTextures()) texture.dispose();
  for (const extension of model.getRoot().listExtensionsUsed()) {
    if (extension.extensionName === 'EXT_meshopt_compression' || extension.extensionName === 'KHR_texture_basisu') {
      extension.dispose();
    }
  }
  await releaseIO.write(unpacked, model);
  try {
    const log = run(BLENDER, ['-b', '-t', '4', '-P', 'tools/art/render_jig.py', '--', unpacked, raw, '512', '--hud']);
    if (!/JIG_DONE/.test(log)) throw new Error(`${id} HUD plan render failed:\n${log.slice(-1000)}`);
  } finally {
    rmSync(unpacked, { force: true });
  }
  run(PYTHON, ['tools/art/jig_glyph.py', raw, path.join(OUT, `${id}.hud.webp`), '--hud']);
  process.stdout.write(`  ${id} HUD plan ok\n`);
}

async function renderFlightPlans(id) {
  await renderHudPlan(id, WHOLE_SHIP_FILE_BY_DEF_ID[id]);
  if (id === 'ship_hornet') {
    const cutter = ordinaryWholeShipVisualForEntity({
      isPlayer: true, data: { defId: id, appearance: { variantId: 'customs_cutter' } },
    });
    await renderHudPlan('ship_hornet_customs_cutter', cutter.file);
  }
}

// The release loader needs the same isolation and import map as a game frame.
// A fresh page per hull retires its texture decoders, buffers and preview context together.
async function photographHulls(ids, manifest) {
  const map = readFileSync(path.join(ROOT, 'scripts/engine/world-stills/host.html'), 'utf8').split('</script>')[0] + '</script>';
  const server = await startBenchServer();
  let browser;
  try {
    const pw = await loadPlaywright();
    browser = await pw.chromium.launch({
      headless: true,
      args: ['--enable-gpu', '--ignore-gpu-blocklist', '--force-color-profile=srgb',
        ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])],
    });
    for (const id of ids) {
      const page = await browser.newPage();
      try {
        const failures = [];
        page.on('pageerror', e => failures.push(e.message));
        page.on('console', m => { if (m.type() === 'error') failures.push(m.text()); });
        await page.route('**/studio.html', route => route.fulfill({
          contentType: 'text/html',
          headers: { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' },
          body: map + '</head><body></body></html>',
        }));
        await page.goto(server.baseUrl + '/studio.html');
        await page.evaluate(async hullId => {
          const { createHullStudio } = await import('/tools/art/fittedHullStudio.js');
          window.photograph = await createHullStudio(hullId);
        }, id);
        manifest.hulls[id] = await takeViews(page, id, failures);
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser?.close();
    await server.close();
  }
}

async function takeViews(page, id, failures) {
  const sourceGlb = 'assets/ships/release/parts/' + WHOLE_SHIP_FILE_BY_DEF_ID[id];
  const entry = { sourceGlb, sourceGlbSha256: createHash('sha256').update(readFileSync(path.join(ROOT, sourceGlb))).digest('hex').toUpperCase() };
  const shots = Object.entries(VIEWS).map(([view, [width, height]]) => ({ file: id + '.' + view + '.webp', view, width, height }));
  entry.startingGuns = {};
  for (const { defId } of swarmOpeningGuns(id)) {
    const file = swarmFitFile(id, defId);
    if (file) {
      shots.push({ gun: defId, view: 'hero', width: 1440, height: 810, file });
      shots.push({ gun: defId, view: 'top', width: 384, height: 384, file: swarmFitFile(id, defId, 'top') });
    }
    entry.startingGuns[defId] = file || id + '.hero.webp';
  }
  for (const shot of shots) {
    const { width, height, file, view, gun } = shot;
    const { png, marks, hullSize } = await page.evaluate(s => window.photograph(s), shot);
    if (failures.length) throw new Error(id + ': ' + failures.join('\n'));
    const film = sharp(Buffer.from(png, 'base64'));
    const { channels } = await film.stats();
    if (channels[3]?.min !== 0 || channels[3]?.max !== 255) throw new Error('Missing transparent silhouette ' + file);
    const { size } = await film.webp({ quality: 89, alphaQuality: 94, effort: 4 }).toFile(path.join(OUT, file));
    if (!gun) entry[view] = { file, width, height, bytes: size, hullSize, longAxis: 0, marks };
  }
  console.log(id, shots.length, 'views,', Object.keys(entry.top.marks).length, 'projected hooks');
  return entry;
}

function writePostersJs(ids) {
  const src = readFileSync(POSTERS_JS, 'utf8');
  const start = src.indexOf('export const HULL_POSTERS = Object.freeze({');
  const end = src.indexOf('});', start) + 3;
  const rows = ids.map((id) => `  ${id}: Object.freeze({ hero: '${id}.hero.webp', side: '${id}.side.webp', top: '${id}.top.webp', holo: '${id}.holo.webp', jig: '${id}.jig.webp' }),`);
  writeFileSync(POSTERS_JS, `${src.slice(0, start)}export const HULL_POSTERS = Object.freeze({\n${rows.join('\n')}\n});${src.slice(end)}`);
}

async function main() {
  mkdirSync(TMP, { recursive: true });
  const want = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const ids = want.length ? want : Object.keys(PLAYER_HULLS);
  for (const id of ids) if (!PLAYER_HULLS[id]) throw new Error(`unknown hull ${id}`);
  if (process.argv.includes('--jig-only')) {
    for (const id of ids) {
      const glb = path.join(ROOT, 'assets/ships/parts/wholeships/' + PLAYER_HULLS[id] + '.glb');
      const raw = path.join(TMP, id + '.jigraw.png');
      run(BLENDER, ['-b', '-P', 'tools/art/render_jig.py', '--', glb, raw, '1024']);
      run(PYTHON, ['tools/art/jig_glyph.py', raw, path.join(OUT, id + '.jig.webp')]);
    }
    return;
  }
  if (process.argv.includes('--hud-only')) {
    for (const id of ids) await renderFlightPlans(id);
    return;
  }
  if (process.argv.includes('--holo-only')) {
    // the published plan render is already nose up, so the glyph is cut from it unturned
    for (const id of ids) {
      const top = path.join(OUT, `${id}.top.webp`);
      if (!statSync(top, { throwIfNoEntry: false })) continue;
      run(PYTHON, ['tools/art/holo_glyph.py', top, path.join(OUT, `${id}.holo.webp`), '0']);
      rmSync(path.join(OUT, `${id}.holo_prev.jpg`), { force: true }); // holo_glyph.py's review preview
      process.stdout.write(`  ${id} holo ok\n`);
    }
    return;
  }
  mkdirSync(path.join(OUT, 'rig'), { recursive: true });
  const manifest = JSON.parse(readFileSync(path.join(PUBLISHED, 'manifest.json'), 'utf8'));
  manifest.script = 'tools/art/render_hull_posters.mjs and fittedHullStudio.js';
  manifest.renderer = 'SpaceFace release assemblies, Three.js, four-sample linear HDR, contact shading and transparent lamp glow';
  manifest.lighting = 'Cold overhead strips, steel fill and amber loading ramp';
  manifest.views.hero = 'Perspective three-quarter port bow, 2400 x 1350. Alternate starting guns share the camera at 1440 x 810.';
  manifest.views.top = 'Orthographic plan, nose up, 1024 x 1024. Coordinates from the assembled sockets.';
  manifest.views.side = 'Orthographic elevation, nose right, 2400 x 1100.';
  await photographHulls(ids, manifest);
  writeRetry(MANIFEST, JSON.stringify(manifest, null, 1) + '\n');
  const published = Object.keys(PLAYER_HULLS).filter((id) => manifest.hulls[id]);
  if (process.argv.includes('--write-posters-js')) writePostersJs(published);
  process.stdout.write(`done: ${ids.length} hull(s); ${published.length} published\n`);
}

main().catch((err) => { console.error(err); process.exit(1); });
