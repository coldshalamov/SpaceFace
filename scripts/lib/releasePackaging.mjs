import { createHash, randomUUID } from 'node:crypto';
import { copyFile, lstat, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import {
  assertValidRenderPackage,
  computeRenderPackageContentHash,
} from '../../src/contracts/renderPackage.js';
import { assetIndexEntries } from '../../src/render/assetIndex.js';
import { PHYSICS_ASSETS } from '../../src/core/physicsModules.js';
import { buildRuntimeTableForRenderGlb, sealMotionBankRef } from './renderPackageRuntimeTable.mjs';
import { deriveShipTierContract } from '../../src/render/wholeShipLodPolicy.js';

export const RELEASE_BUILD_RECEIPT = 'spaceface.releaseBuild.v2';
export const RELEASE_RECEIPT_FILE = 'spaceface-release-build.json';
export const RENDER_PACKAGE_SOURCE_PROJECTION = 'render-package-sources-v1';

// Windows watchers/antivirus can briefly deny a directory rename after validation. Retry only
// sharing-style failures; the caller still owns path validation, locking and atomic rollback.
export async function renameReleasePathWithRetry(from, to, {
  timeoutMs = 3000,
  retryDelayMs = 100,
  renamePath = rename,
  now = () => performance.now(),
  wait = (ms) => new Promise((resolveWait) => setTimeout(resolveWait, ms)),
} = {}) {
  const deadline = now() + Math.max(0, timeoutMs);
  for (;;) {
    try {
      return await renamePath(from, to);
    } catch (error) {
      const remaining = deadline - now();
      if ((error?.code !== 'EPERM' && error?.code !== 'EBUSY') || remaining <= 0) throw error;
      await wait(Math.min(Math.max(1, retryDelayMs), remaining));
    }
  }
}

const RELEASE_GAMEPLAY_BACKENDS = Object.freeze({
  physics: 'rapier-dynamic',
  ai: 'sg06-tactical',
  flight: 'v3',
});

export const RELEASE_COPY_MAPPINGS = Object.freeze([
  // The page fetches both Wasm assets at the release root, outside esbuild's graph.
  ...Object.values(PHYSICS_ASSETS),
  // The web show build ships only what a player can reach. Style sheets carry two authoring
  // scripts; neither is fetched by any shipped route.
  Object.freeze({
    source: 'styles',
    destination: 'styles',
    exclude: Object.freeze([
      'AGENTS.md',
      'fonts/vendor-kit-font.py',
    ]),
  }),
  Object.freeze({ source: 'assets/cinematics', destination: 'assets/cinematics' }),
  // The release cook includes the level tables and the self-contained places/ sets.
  // build-bundle checks them fresh before bundling; the player build ships them beside the packages they name.
  Object.freeze({ source: 'assets/cooked', destination: 'assets/cooked' }),
  // The Field Hardware kit is an authoring library. Retail now paints every surface with CSS
  // (src/ui/kit/computedMaterial.js) and the browser never requests these source surfaces:
  // measured against the shipped JS/CSS/HTML and the kit's registries, only the arena/mode
  // tiles, the berth-bay backdrop, the icons/marks/logotype URL families and the two kit
  // stylesheets are reachable. The lab pages, Python/Blender tools, contact sheets, unused
  // nine-slices and the rest of the kit source tree are authoring-only. Excludes are
  // fail-closed: rename one of these files and the build names the stale rule.
  Object.freeze({
    source: 'assets/ui',
    destination: 'assets/ui',
    exclude: Object.freeze([
      // Lab pages, authoring docs and the raw kit modules (the game imports src/ui/kit/*,
      // which is bundled; the kit copies are only loaded by kit/kit/index.html and friends).
      'kit/README.md',
      'kit/prompts-p15.md',
      'kit/prompts-p16.md',
      'kit/serve.py',
      'kit/kit-manifest.json',
      'kit/screens/',
      'kit/tools/',
      'kit/tokens/tokens.json',
      'kit/kit/MOTION_SPEC.md',
      'kit/kit/SOUND_SPEC.md',
      'kit/kit/demo-motion.html',
      'kit/kit/demo-sound.html',
      'kit/kit/index.html',
      'kit/kit/fh.js',
      'kit/kit/motion.js',
      'kit/kit/motion.css',
      'kit/kit/sound.js',
      'kit/kit/sound-recipes.js',
      'kit/kit/sound-recipes.json',
      'kit/kit/sprites.js',
      // Authoring contact sheets and generated source sprites (the runtime uses the
      // individual SVG/PNG outputs and the in-bundle glyph path tables).
      'kit/icons/_sheet.png',
      'kit/icons/_sheet-forced-colours.png',
      'kit/icons/_sprite-24.svg',
      'kit/icons/_sprite-32.svg',
      'kit/icons/_sprite-48.svg',
      'kit/icons/glyph-paths.json',
      'kit/marks/_sheet.png',
      'kit/marks/_sheet-forced-colours.png',
      'kit/marks/_sprite.svg',
      'kit/marks/logotype/_explorations.png',
      // Nine-slice families the shipped screens stopped painting when the kit moved to CSS
      // (computedMaterial.js ignores the legacy `file` fields). No shipped JS/CSS/HTML URL
      // names these directories.
      'kit/assets/badges/',
      'kit/assets/controls/',
      'kit/assets/gauges/',
      'kit/assets/keys/',
      'kit/assets/lights/',
      'kit/assets/sockets/',
      'kit/assets/strips/',
      'kit/assets/tapes/',
      'kit/assets/wear/',
      'kit/assets/windows/',
      'kit/assets/radar/_contact-sheet.png',
      'kit/assets/radar/radar-glyphs.svg',
      'kit/assets/radar/radar.bezel.png',
      'kit/assets/radar/radar.bezel@2x.png',
      'kit/assets/radar/radar.face.png',
      'kit/assets/radar/radar.face@2x.png',
      'kit/assets/radar/radar.n-lit.png',
      'kit/assets/radar/radar.n-lit@2x.png',
      'kit/assets/radar/radar.wanted-face.png',
      'kit/assets/radar/radar.wanted-face@2x.png',
      'kit/assets/plates/_contact-sheet.png',
      'kit/assets/plates/plate.backdrop.berth-bay-cold.png',
      'kit/assets/plates/plate.backdrop.berth-bay.png', // authoring source for the lossless WebP
      'kit/assets/plates/plate.backdrop.hangar-wall-cold.png',
      'kit/assets/plates/plate.backdrop.hangar-wall.png',
      'kit/assets/plates/plate.backdrop.workshop-bench-cold.png',
      'kit/assets/plates/plate.backdrop.workshop-bench.png',
      'kit/assets/plates/plate.bench.paper.png',
      'kit/assets/plates/plate.bench.paper@2x.png',
      'kit/assets/plates/plate.bench.primary.png',
      'kit/assets/plates/plate.bench.primary@2x.png',
      'kit/assets/plates/plate.bench.raised.png',
      'kit/assets/plates/plate.bench.raised@2x.png',
      'kit/assets/plates/plate.bench.sunk.png',
      'kit/assets/plates/plate.bench.sunk@2x.png',
      'kit/assets/plates/plate.edge.small.png',
      'kit/assets/plates/plate.edge.small@2x.png',
      'kit/assets/plates/plate.legend.strip-lit.png',
      'kit/assets/plates/plate.legend.strip-lit@2x.png',
      'kit/assets/plates/plate.legend.strip-red.png',
      'kit/assets/plates/plate.legend.strip-red@2x.png',
      'kit/assets/plates/plate.legend.strip-white.png',
      'kit/assets/plates/plate.legend.strip-white@2x.png',
      'kit/assets/plates/plate.legend.strip.png',
      'kit/assets/plates/plate.legend.strip@2x.png',
      'kit/assets/plates/plate.objective.png',
      'kit/assets/plates/plate.objective@2x.png',
      'kit/assets/plates/plate.poster.rail.png',
      'kit/assets/plates/plate.poster.rail@2x.png',
      'kit/assets/plates/plate.row.selected.png',
      'kit/assets/plates/plate.row.selected@2x.png',
      'kit/assets/tiles/_contact-sheet.png',
      // Each high resolution arena picture ships once as WebP for the picker and loading veil.
      'kit/assets/tiles/tile.arena.cinder-sluice@2x.png',
      'kit/assets/tiles/tile.arena.cryo-drift@2x.png',
      'kit/assets/tiles/tile.arena.lagrange-crucible@2x.png',
      'kit/assets/tiles/tile.arena.ricochet-foundry@2x.png',
      'kit/assets/tiles/tile.arena.storm-lattice@2x.png',
      'kit/assets/tiles/tile.arena.cinder-sluice-masked.png',
      'kit/assets/tiles/tile.arena.cinder-sluice-masked@2x.png',
      'kit/assets/tiles/tile.arena.cryo-drift-masked.png',
      'kit/assets/tiles/tile.arena.cryo-drift-masked@2x.png',
      'kit/assets/tiles/tile.arena.lagrange-crucible-masked.png',
      'kit/assets/tiles/tile.arena.lagrange-crucible-masked@2x.png',
      'kit/assets/tiles/tile.arena.ricochet-foundry-masked.png',
      'kit/assets/tiles/tile.arena.ricochet-foundry-masked@2x.png',
      'kit/assets/tiles/tile.arena.storm-lattice-masked.png',
      'kit/assets/tiles/tile.arena.storm-lattice-masked@2x.png',
      'kit/assets/tiles/tile.difficulty.1.png',
      'kit/assets/tiles/tile.difficulty.1@2x.png',
      'kit/assets/tiles/tile.difficulty.2.png',
      'kit/assets/tiles/tile.difficulty.2@2x.png',
      'kit/assets/tiles/tile.difficulty.3.png',
      'kit/assets/tiles/tile.difficulty.3@2x.png',
      'kit/assets/tiles/tile.difficulty.4.png',
      'kit/assets/tiles/tile.difficulty.4@2x.png',
      'kit/assets/tiles/tile.edge.light.png',
      'kit/assets/tiles/tile.edge.light@2x.png',
      'kit/assets/tiles/tile.grain.png',
      'kit/assets/tiles/tile.grain@2x.png',
      'kit/assets/tiles/tile.hazard.stripe-red.png',
      'kit/assets/tiles/tile.hazard.stripe-red@2x.png',
      'kit/assets/tiles/tile.hazard.stripe.png',
      'kit/assets/tiles/tile.hazard.stripe@2x.png',
      // A stale HUD art experiment; the live ship-condition bars are CSS.
      'hud/ship-condition-scout.png',
      // Texture baking scripts; the runtime reads the baked textures beside them.
      'deckplate/tools/',
      // These achievement IDs use the shared medallion with drawn emblems or hidden artwork.
      'generated/achievements/medal-better-than-last-time.webp',
      'generated/achievements/medal-paper-trail.webp',
      'generated/achievements/medal-paperwork-filed.webp',
      'generated/achievements/medal-signed-and-delivered.webp',
      'generated/achievements/medal-six-figures.webp',
      // Help now resolves all four of these hulls through the shared hero poster registry.
      'generated/help/hulls/ship_drifter.hero.webp',
      'generated/help/hulls/ship_hawser.hero.webp',
      'generated/help/hulls/ship_mule.hero.webp',
      'generated/help/hulls/ship_ranger.hero.webp',
    ]),
  }),
  // The IBL ships as deep_space_2k.f16.bin/.f16.json with deep_space_2k.hdr as its fallback
  // (foundryEnvironment.js). The deep_space_2k F32 pair is the superseded Float32 bake: it is
  // fetched by nothing, since RGBA32F does not filter on iPhone and the half-float bake replaced
  // it (delete these two lines if those files are deleted). The industrial-workshop HDR/F32 pair
  // is a retained input credited in src/data/credits.js but fetched by nothing. Prompt text
  // files are authoring notes.
  Object.freeze({
    source: 'assets/background',
    destination: 'assets/background',
    exclude: Object.freeze([
      'env/deep_space_2k.f32.bin',
      'env/deep_space_2k.f32.json',
      'env/industrial_workshop_foundry_2k.f32.bin',
      'env/industrial_workshop_foundry_2k.f32.json',
      'env/industrial_workshop_foundry_2k.hdr',
      'foundry-worn-steel.png',
      'foundry-worn-steel-v2.png',
      'quiet-planets.prompt.txt',
      'quiet-planets-2.prompt.txt',
    ]),
  }),
  // Authored 2D runtime textures (arena panels, signs, decals) are fetched by URL exactly
  // like the cinematics/UI trees; without this row the bundle booted but dropped every
  // texture reference under assets/textures/.
  Object.freeze({ source: 'assets/textures', destination: 'assets/textures' }),
  // Normal play is release-authored by contract. Blender sources, evidence, candidates, and
  // previous exports do not belong in the retail package and are not runtime fallbacks. Source
  // GLBs that the shipping manifest always routes through a proven render package are omitted from
  // retail too; canonical release GLBs remain untouched in the repository.
  Object.freeze({
    source: 'assets/ships/release',
    destination: 'assets/ships/release',
    projection: RENDER_PACKAGE_SOURCE_PROJECTION,
  }),
  // Sealed runtime.motionBank URIs are fetched during package preparation, not just
  // during authoring. Omitting this small JSON subtree rejects otherwise valid GLBs.
  Object.freeze({ source: 'assets/ships/motions', destination: 'assets/ships/motions' }),
  Object.freeze({ source: 'assets/portraits', destination: 'assets/portraits', exclude: Object.freeze(['AGENTS.md']) }),
  Object.freeze({ source: 'assets/characters/ruckus/ruckus-lod0.glb', destination: 'assets/characters/ruckus/ruckus-lod0.glb' }),
  Object.freeze({ source: 'assets/characters/ruckus/ruckus-lod1.glb', destination: 'assets/characters/ruckus/ruckus-lod1.glb' }),
  Object.freeze({ source: 'assets/characters/ruckus/ruckus-lod2.glb', destination: 'assets/characters/ruckus/ruckus-lod2.glb' }),
  Object.freeze({ source: 'assets/characters/ruckus/pressure-core.glb', destination: 'assets/characters/ruckus/pressure-core.glb' }),
  // The authored audio tree ships: SAMPLE_MANIFEST sfx, bark_* register clips, and music beds
  // are all fetched from assets/audio/** at runtime (sampleLibrary.js, barkVoice.js).
  // Omitting it silently degrades the retail build to synth-only voices.
  // Excluded: voice/line_* (the byte-pinned delivered corpus — acceptance artifacts verified on
  // disk by pq-158 tests, never fetched; ~120 MiB) and voice/blind/ (unlabeled check fixtures).
  // 'voice/line_' is deliberately a RAW prefix (no trailing slash): delivered names are
  // line_NNNN_<register>.wav at the top level, so the prefix matches the filename stem itself.
  Object.freeze({
    source: 'assets/audio',
    destination: 'assets/audio',
    exclude: Object.freeze(['voice/line_', 'voice/blind/', 'generate-samples.mjs', 'generate-themes.mjs']),
  }),
  // Runtime plume/RCS masks and animated combat atlases each use their own runtime directory.
  Object.freeze({ source: 'assets/fx/thruster', destination: 'assets/fx/thruster' }),
  Object.freeze({
    source: 'assets/fx/sprites',
    destination: 'assets/fx/sprites',
    exclude: Object.freeze(['PROMPTS.md']),
  }),
  // The live wreck investigation catalog imports this small authored variant table.
  Object.freeze({ source: 'assets/wreck-court', destination: 'assets/wreck-court' }),
  Object.freeze({ source: 'src/data/scenarios', destination: 'data/scenarios' }),
  Object.freeze({ source: 'src/data/modelTruthCensus.json', destination: 'src/data/modelTruthCensus.json' }),
  Object.freeze({ source: 'src/localization/catalogs/en-US.generated.json', destination: 'src/localization/catalogs/en-US.generated.json' }),
  Object.freeze({ source: 'src/localization/barks.generated.json', destination: 'src/localization/barks.generated.json' }),
  Object.freeze({ source: 'vendor/addons/libs', destination: 'vendor/addons/libs' }),
  // The static same-origin Elementary Audio worklet module (scripts/gen-audio-worklet.mjs) is
  // fetched by URL from audioSystem.js; the desktop CSP refuses blob: worklet scripts.
  Object.freeze({
    source: 'vendor/elemaudio-deps/elementary-worklet.generated.js',
    destination: 'vendor/elemaudio-deps/elementary-worklet.generated.js',
  }),
]);

export async function acquireReleaseBuildLock({
  buildRoot,
  projectRoot = null,
  pid = process.pid,
  isProcessAlive = defaultProcessIsAlive,
  waitMs = null,
  pollMs = 5_000,
  log = (line) => console.log(line),
  sleep = (ms) => new Promise((resolveWait) => setTimeout(resolveWait, ms)),
  now = () => Date.now(),
} = {}) {
  const root = resolve(buildRoot);
  const lockDir = join(root, 'web.__build.lock');
  const ownerPath = join(lockDir, 'owner.json');
  const token = randomUUID();
  const envWaitMin = Number(process.env.SPACEFACE_RELEASE_BUILD_LOCK_WAIT_MIN);
  const waitBudgetMs = waitMs ?? (Number.isFinite(envWaitMin) && envWaitMin > 0 ? envWaitMin * 60_000 : 0);
  const pollInterval = Math.max(1, Number(pollMs) || 5_000);
  if (projectRoot) {
    await assertReleasePathSafe({ root: projectRoot, path: root, label: 'release build root', allowMissing: true });
  }
  await mkdir(root, { recursive: true });
  if (projectRoot) {
    await assertReleasePathSafe({ root: projectRoot, path: root, label: 'release build root' });
  }

  const waitDeadline = now() + Math.max(0, waitBudgetMs);
  const startedWaiting = now();
  let waitedPid = null;
  let waitStartedAt = startedWaiting;
  let nextWaitLineAt = startedWaiting + 60_000;
  let staleAttempts = 0;
  for (;;) {
    if (projectRoot) {
      await assertReleasePathSafe({
        root: projectRoot,
        path: lockDir,
        label: 'release build lock',
        allowMissing: true,
      });
    }
    try {
      await mkdir(lockDir);
      try {
        await writeFile(ownerPath, `${JSON.stringify({ pid, token })}\n`, { encoding: 'utf8', flag: 'wx' });
      } catch (error) {
        await rm(lockDir, { recursive: true, force: true });
        throw error;
      }
      let released = false;
      return Object.freeze({
        lockDir,
        token,
        async release() {
          if (released) return;
          const owner = JSON.parse(await readFile(ownerPath, 'utf8'));
          if (owner?.token !== token || owner?.pid !== pid) {
            throw new Error('release build lock ownership changed before release');
          }
          await rm(lockDir, { recursive: true, force: false });
          released = true;
        },
      });
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      const owner = await readBuildLockOwner(ownerPath);
      if (owner && isProcessAlive(owner.pid)) {
        if (owner.pid === pid) throw new Error(`release build already active in pid ${owner.pid}`);
        if (waitBudgetMs <= 0) throw new Error(`release build already active in pid ${owner.pid}`);
        const current = now();
        if (current >= waitDeadline) {
          const minutes = Math.max(1, Math.round(waitBudgetMs / 60_000));
          throw new Error(`release build still active in pid ${owner.pid} after waiting ${minutes} min`);
        }
        if (waitedPid !== owner.pid) {
          waitedPid = owner.pid;
          waitStartedAt = current;
          nextWaitLineAt = current + 60_000;
          log(`waiting for gate run pid ${owner.pid}`);
        } else if (current >= nextWaitLineAt) {
          const minutes = Math.max(1, Math.round((current - waitStartedAt) / 60_000));
          log(`still waiting for gate run pid ${owner.pid} (${minutes}m)`);
          nextWaitLineAt = waitStartedAt + (minutes + 1) * 60_000;
        }
        await sleep(Math.max(1, Math.min(pollInterval, waitDeadline - current)));
        continue;
      }
      if (!owner) {
        const lockInfo = await stat(lockDir);
        const age = now() - lockInfo.mtimeMs;
        if (age < 30_000) {
          if (waitBudgetMs > 0 && now() < waitDeadline) {
            await sleep(Math.max(1, Math.min(pollInterval, waitDeadline - now(), 30_000 - age)));
            continue;
          }
          throw new Error('release build lock is still initializing');
        }
      }
      if (++staleAttempts > 5) throw new Error('release build lock could not be acquired');
      const staleDir = `${lockDir}.stale-${pid}-${token}`;
      try {
        await rename(lockDir, staleDir);
      } catch (renameError) {
        if (renameError?.code === 'ENOENT') continue;
        throw renameError;
      }
      await rm(staleDir, { recursive: true, force: true });
    }
  }
}

export async function assertReleasePathSafe({ root, path, label = 'release path', allowMissing = false } = {}) {
  const projectRoot = resolve(root);
  const absolute = resolve(path);
  const rel = normalizeRel(relative(projectRoot, absolute));
  if (!rel || rel === '..' || rel.startsWith('../')) {
    throw new Error(`${label} must remain below ${projectRoot}: ${absolute}`);
  }
  await assertNoSymlinkPath(projectRoot, rel, label, { allowMissing });
  return absolute;
}

export async function createReleaseCopyPlans({
  root,
  mappings = RELEASE_COPY_MAPPINGS,
  pilots = assetIndexEntries(),
} = {}) {
  const projectRoot = resolve(root);
  const plans = [];
  for (const rawMapping of mappings) {
    const mapping = {
      ...rawMapping,
      source: safeRelativePath(rawMapping?.source, 'release copy source'),
      destination: safeRelativePath(rawMapping?.destination, 'release copy destination'),
    };
    const projection = mapping.projection || 'exact';
    // Cheap authoring guards first: a malformed mapping must fail before the expensive
    // render-package omission walk (GLB hashing, runtime-table rebuild).
    if (projection !== 'exact' && projection !== RENDER_PACKAGE_SOURCE_PROJECTION) {
      throw new Error(`unknown release copy projection ${projection}`);
    }
    if (mapping.exclude != null && (!Array.isArray(mapping.exclude) || mapping.exclude.length === 0)) {
      throw new Error(`release copy exclude for ${mapping.source} must be a non-empty array`);
    }
    if (mapping.exclude != null && projection === RENDER_PACKAGE_SOURCE_PROJECTION) {
      throw new Error(`release copy ${mapping.source} cannot combine projection with exclude — the overlap semantics are untested; split the tree instead`);
    }
    await assertNoSymlinkPath(projectRoot, mapping.source, 'release copy source');
    const omissions = projection === RENDER_PACKAGE_SOURCE_PROJECTION
      ? await renderPackageSourceOmissions(projectRoot, mapping, pilots)
      : [];
    if (mapping.exclude != null) {
      omissions.push(...await collectExcludedOmissions(projectRoot, mapping));
    }
    const sourceRoot = resolveContained(projectRoot, mapping.source, 'release copy source');
    if ((await lstat(sourceRoot)).isDirectory()) {
      const alreadyOmitted = new Set(omissions.map((entry) => entry.path));
      for (const entry of await collectRuntimeToolCacheOmissions(projectRoot, mapping)) {
        if (alreadyOmitted.has(entry.path)) continue;
        omissions.push(entry);
        alreadyOmitted.add(entry.path);
      }
    }
    omissions.sort((a, b) => lexicalCompare(a.path, b.path));
    plans.push({ mapping, projection, omissions });
  }
  return plans;
}

export async function copyReleaseRuntimeTrees({
  root,
  webRoot,
  mappings = RELEASE_COPY_MAPPINGS,
  pilots = assetIndexEntries(),
} = {}) {
  const projectRoot = resolve(root);
  const bundleRoot = resolve(webRoot);
  const plans = await createReleaseCopyPlans({ root: projectRoot, mappings, pilots });
  for (const plan of plans) {
    const source = resolveContained(projectRoot, plan.mapping.source, 'release copy source');
    const destination = resolveContained(bundleRoot, plan.mapping.destination, 'release copy destination');
    await assertNoSymlinkPath(bundleRoot, plan.mapping.destination, 'release copy destination', { allowMissing: true });
    const sourceInfo = await lstat(source);
    if (sourceInfo.isFile()) {
      await mkdir(dirname(destination), { recursive: true });
      await copyFile(source, destination);
      continue;
    }
    const excluded = new Set(plan.omissions.map((entry) => entry.path));
    await copyProjectedDir(source, destination, source, excluded);
  }
  return plans;
}

export async function writeReleaseBuildReceipt({
  root,
  webRoot,
  mappings = RELEASE_COPY_MAPPINGS,
  pilots = assetIndexEntries(),
} = {}) {
  const receipt = await createReleaseBuildReceipt({ root, webRoot, mappings, pilots });
  await writeFile(join(webRoot, RELEASE_RECEIPT_FILE), `${JSON.stringify(receipt, null, 2)}\n`, 'utf8');
  return receipt;
}

export async function createReleaseBuildReceipt({
  root,
  webRoot,
  mappings = RELEASE_COPY_MAPPINGS,
  pilots = assetIndexEntries(),
} = {}) {
  const projectRoot = resolve(root);
  const bundleRoot = resolve(webRoot);
  // Re-derive the plan after copying instead of trusting the earlier copy plan. If an asset writer
  // changes a source, metadata file, or replacement payload during the build, receipt creation must
  // fail rather than bless a package assembled from two generations.
  const copyPlans = await createReleaseCopyPlans({ root: projectRoot, mappings, pilots });
  const copies = [];
  for (const plan of copyPlans) {
    const { mapping, omissions, projection } = plan;
    await assertNoSymlinkPath(bundleRoot, mapping.destination, 'release copy destination');
    const excluded = new Set(omissions.map((entry) => entry.path));
    const sourceTree = await digestTree(resolveContained(projectRoot, mapping.source, 'release copy source'), { exclude: excluded });
    const destinationTree = await digestTree(resolveContained(bundleRoot, mapping.destination, 'release copy destination'));
    const omittedTree = digestFileRecords(omissions.map(({ path, bytes, sha256 }) => ({ path, bytes, sha256 })));
    const inputTree = digestFileRecords([
      ...sourceTree.files,
      ...omissions.map(({ path, bytes, sha256 }) => ({ path, bytes, sha256 })),
    ]);
    copies.push({
      source: normalizeRel(mapping.source),
      destination: normalizeRel(mapping.destination),
      projection,
      sourceFileCount: inputTree.files.length,
      sourceBytes: inputTree.bytes,
      sourceInputDigest: inputTree.digest,
      fileCount: destinationTree.files.length,
      bytes: destinationTree.bytes,
      digest: destinationTree.digest,
      sourceDigest: sourceTree.digest,
      exact: sourceTree.digest === destinationTree.digest
        && sourceTree.files.length === destinationTree.files.length
        && sourceTree.bytes === destinationTree.bytes,
      omittedFileCount: omittedTree.files.length,
      omittedBytes: omittedTree.bytes,
      omittedDigest: omittedTree.digest,
      omissions,
    });
  }

  const output = await digestTree(bundleRoot, { exclude: new Set([RELEASE_RECEIPT_FILE]) });
  return {
    schema: RELEASE_BUILD_RECEIPT,
    playerRoute: '/',
    entrypoint: 'main.js',
    desktopOrigin: 'http://127.0.0.1:41788',
    runtimeAssetMode: 'release-authored',
    gameplayBackends: RELEASE_GAMEPLAY_BACKENDS,
    productionDebug: false,
    sourcemaps: false,
    copies,
    output: {
      fileCount: output.files.length,
      bytes: output.bytes,
      digest: output.digest,
      files: output.files,
    },
  };
}

export async function validateReleaseBuildReceipt({
  root,
  webRoot,
  receipt,
  mappings = RELEASE_COPY_MAPPINGS,
  pilots = assetIndexEntries(),
} = {}) {
  const failures = [];
  if (!receipt || receipt.schema !== RELEASE_BUILD_RECEIPT) failures.push(`schema must be ${RELEASE_BUILD_RECEIPT}`);
  if (receipt?.playerRoute !== '/') failures.push('playerRoute must be /');
  if (receipt?.entrypoint !== 'main.js') failures.push('entrypoint must be main.js');
  if (receipt?.desktopOrigin !== 'http://127.0.0.1:41788') failures.push('desktopOrigin must preserve the stable save origin');
  if (receipt?.runtimeAssetMode !== 'release-authored') failures.push('runtimeAssetMode must be release-authored');
  if (!isDeepStrictEqual(receipt?.gameplayBackends, RELEASE_GAMEPLAY_BACKENDS)) {
    failures.push('gameplayBackends must preserve rapier-dynamic, sg06-tactical, and v3');
  }
  if (receipt?.productionDebug !== false) failures.push('productionDebug must be false');
  if (receipt?.sourcemaps !== false) failures.push('sourcemaps must be false');
  if ('generatedAt' in (receipt || {}) || 'timestamp' in (receipt || {})) failures.push('receipt must not contain wall-clock fields');

  let expected = null;
  try {
    expected = await createReleaseBuildReceipt({ root, webRoot, mappings, pilots });
  } catch (error) {
    failures.push(`release copy projection is invalid: ${error && error.message || error}`);
    return { pass: false, failures, expected };
  }
  if (!isDeepStrictEqual(receipt, expected)) failures.push('release receipt envelope does not match the exact build contract');
  if (stableJson(receipt?.copies) !== stableJson(expected.copies)) failures.push('copied runtime roots do not match their declared projections');
  if (stableJson(receipt?.output) !== stableJson(expected.output)) failures.push('bundle output digest/file list does not match the receipt');
  for (const copy of receipt?.copies || []) {
    if (copy.exact !== true) failures.push(`${copy.source || 'copy'} is not byte-identical in the bundle`);
  }
  // Inspect the live output, not only the claimed receipt list, so an added authoring/debug file
  // cannot hide behind a stale otherwise-valid manifest.
  for (const file of expected.output.files || []) {
    if (/\.(?:map|blend|blend1)$/i.test(file.path)) failures.push(`retail bundle contains authoring/debug artifact ${file.path}`);
    if (/(?:^|\/)(?:evidence|release_candidates|revamp-evidence)(?:\/|$)/i.test(file.path)) {
      failures.push(`retail bundle contains non-runtime asset corpus ${file.path}`);
    }
  }
  return { pass: failures.length === 0, failures, expected };
}

export async function digestTree(root, { exclude = new Set() } = {}) {
  const base = resolve(root);
  const files = [];
  const info = await lstat(base);
  if (info.isSymbolicLink()) throw new Error(`release receipt refuses symbolic link ${base}`);
  if (info.isFile()) {
    const path = basename(base);
    if (!exclude.has(path)) files.push({ path, bytes: info.size,
      sha256: createHash('sha256').update(await readFile(base)).digest('hex') });
    return digestFileRecords(files);
  }
  await walk(base, base, files, exclude);
  return digestFileRecords(files);
}

function digestFileRecords(inputFiles) {
  const files = inputFiles.slice().sort((a, b) => lexicalCompare(a.path, b.path));
  const hash = createHash('sha256');
  let bytes = 0;
  for (const file of files) {
    bytes += file.bytes;
    hash.update(file.path); hash.update('\0');
    hash.update(String(file.bytes)); hash.update('\0');
    hash.update(file.sha256); hash.update('\n');
  }
  return { files, bytes, digest: hash.digest('hex') };
}

/** Normalized exclusion prefixes for a mapping: dir-form entries ('x/') keep their slash so
 *  they only match inside the directory; other entries stay raw path prefixes. Shared by the
 *  planner and the asset-reachability audit so both read the same exclusion semantics. */
export function releaseCopyExcludePrefixes(mapping) {
  // Same authoring guard as createReleaseCopyPlans: a present exclude must be a non-empty
  // array — an empty list reads as "exclude nothing" and would silently ship the corpus.
  if (mapping?.exclude != null && (!Array.isArray(mapping.exclude) || mapping.exclude.length === 0)) {
    throw new Error(`release copy exclude for ${mapping?.source} must be a non-empty array`);
  }
  const exclude = mapping?.exclude ?? [];
  return exclude.map((entry) => {
    if (typeof entry !== 'string' || entry.length === 0) {
      throw new Error(`release copy exclude entries must be non-empty strings, got ${JSON.stringify(entry)}`);
    }
    const rel = safeRelativePath(entry.replace(/\/+$/, ''), 'release copy exclude');
    return entry.endsWith('/') ? `${rel}/` : rel;
  });
}

async function collectExcludedOmissions(projectRoot, mapping) {
  const prefixes = releaseCopyExcludePrefixes(mapping);
  const matches = (rel) => prefixes.some((prefix) => rel.startsWith(prefix));
  const sourceRoot = resolveContained(projectRoot, mapping.source, 'release copy source');
  const files = [];
  await walk(sourceRoot, sourceRoot, files, new Set(), matches);
  const matched = new Set();
  for (const f of files) {
    for (const prefix of prefixes) if (f.path.startsWith(prefix)) matched.add(prefix);
  }
  for (const prefix of prefixes) {
    if (!matched.has(prefix)) {
      throw new Error(`release copy exclude '${prefix}' matches nothing under ${mapping.source} — stale rule or renamed tree`);
    }
  }
  for (const f of files) f.reason = 'exclude';
  return files;
}

async function collectRuntimeToolCacheOmissions(projectRoot, mapping) {
  const sourceRoot = resolveContained(projectRoot, mapping.source, 'release copy source');
  if (basename(sourceRoot) === '__pycache__') {
    // A mapping may itself point at a Python cache; its contents are never runtime assets.
    const files = [];
    await walk(sourceRoot, sourceRoot, files, new Set());
    for (const file of files) file.reason = 'runtime-tool-cache';
    return files;
  }
  const files = [];
  const isRuntimeToolCacheFile = (rel) => rel.split('/').includes('__pycache__') || rel.endsWith('.pyc');
  await walk(sourceRoot, sourceRoot, files, new Set(), isRuntimeToolCacheFile);
  for (const file of files) file.reason = 'runtime-tool-cache';
  return files;
}

async function renderPackageSourceOmissions(projectRoot, mapping, pilots) {
  const sourcePrefix = `${safeRelativePath(mapping.source, 'release copy source').replace(/\/$/, '')}/`;
  const seen = new Set();
  const omissions = [];
  for (const pilot of pilots || []) {
    const sourceUrl = safeRelativePath(pilot?.sourceUrl, 'render-package source URL');
    const metadataUrl = safeRelativePath(pilot?.metadataUrl, 'render-package metadata URL');
    if (!sourceUrl.startsWith(sourcePrefix)) {
      throw new Error(`render package ${pilot?.assetId || '<unknown>'} source escapes ${mapping.source}: ${sourceUrl}`);
    }
    if (!metadataUrl.startsWith(sourcePrefix)) {
      throw new Error(`render package ${pilot?.assetId || '<unknown>'} metadata escapes ${mapping.source}: ${metadataUrl}`);
    }
    if (seen.has(sourceUrl)) throw new Error(`duplicate render-package source URL ${sourceUrl}`);
    seen.add(sourceUrl);

    const sourcePath = resolveProjectFile(projectRoot, sourceUrl);
    const metadataPath = resolveProjectFile(projectRoot, metadataUrl);
    await assertNoSymlinkPath(projectRoot, sourceUrl, 'render-package source URL');
    await assertNoSymlinkPath(projectRoot, metadataUrl, 'render-package metadata URL');
    const mappingRoot = resolveContained(projectRoot, mapping.source, 'release copy source');
    const metadataRecord = await readFileRecord(metadataPath, normalizeRel(relative(mappingRoot, metadataPath)));
    const metadata = JSON.parse((await readFile(metadataPath)).toString('utf8'));
    assertValidRenderPackage(metadata, { file: metadataUrl });
    const computedContentHash = await computeRenderPackageContentHash(metadata);
    if (computedContentHash !== metadata.contentHash) {
      throw new Error(`${metadataUrl} computed content hash does not match its claim`);
    }
    if (metadata.assetId !== pilot.assetId) {
      throw new Error(`${metadataUrl} assetId ${metadata.assetId} does not match ${pilot.assetId}`);
    }
    if (metadata.contentHash !== pilot.hash) {
      throw new Error(`${metadataUrl} content hash does not match the shipping index`);
    }
    if (metadata.runtime?.schema !== 'spaceface.renderPackageRuntime.v1') {
      throw new Error(`${metadataUrl} has no shipping runtime table`);
    }

    const sourceRecord = await readFileRecord(
      sourcePath,
      normalizeRel(relative(mappingRoot, sourcePath)),
    );
    const provenance = metadata.provenance?.sourceGlb;
    if (provenance?.uri !== basename(sourceUrl)
      || provenance?.bytes !== sourceRecord.bytes
      || provenance?.sha256 !== sourceRecord.sha256
      || pilot.sourceSha256 !== sourceRecord.sha256) {
      throw new Error(`${sourceUrl} does not match its package provenance and shipping index`);
    }

    const renderUri = normalizeRel(metadata.render?.uri);
    if (renderUri !== 'render.glb') {
      throw new Error(`${metadataUrl} render payload must be its package-local render.glb`);
    }
    const renderPath = resolve(dirname(metadataPath), ...renderUri.split('/'));
    const renderRel = normalizeRel(relative(mappingRoot, renderPath));
    if (renderRel.startsWith('../')) throw new Error(`${metadataUrl} render payload escapes ${mapping.source}`);
    await assertNoSymlinkPath(
      projectRoot,
      normalizeRel(relative(projectRoot, renderPath)),
      'render-package payload',
    );
    const renderRecord = await readFileRecord(renderPath, renderRel);
    if (metadata.render?.bytes !== renderRecord.bytes || metadata.render?.sha256 !== renderRecord.sha256) {
      throw new Error(`${metadataUrl} render payload does not match its bytes and SHA-256`);
    }
    const renderBytes = await readFile(renderPath);
    const renderJsonLength = renderBytes.length >= 20 ? renderBytes.readUInt32LE(12) : 0;
    if (renderBytes.length < 20 || renderBytes.readUInt32LE(0) !== 0x46546c67
        || renderBytes.readUInt32LE(16) !== 0x4e4f534a || 20 + renderJsonLength > renderBytes.length) {
      throw new Error(`${metadataUrl} render GLB has an invalid JSON chunk`);
    }
    const renderJson = JSON.parse(renderBytes.toString('utf8', 20, 20 + renderJsonLength));
    const glbResourceUris = new Set();
    for (const [index, image] of (renderJson.images || []).entries()) {
      if (typeof image?.uri !== 'string' || /^data:/i.test(image.uri)) continue;
      if (image.mimeType !== 'image/ktx2') {
        throw new Error(`${metadataUrl} image ${index} has an unsupported external URI; only declared KTX2 resources are supported`);
      }
      glbResourceUris.add(image.uri);
    }
    const declaredResourceUris = new Set((metadata.render.resources || []).map((resource) => resource.uri));
    if (glbResourceUris.size !== declaredResourceUris.size
        || [...glbResourceUris].some((uri) => !declaredResourceUris.has(uri))) {
      throw new Error(`${metadataUrl} GLB external KTX2 image URIs do not match render.resources`);
    }
    for (const resource of metadata.render.resources || []) {
      const resourcePath = resolve(dirname(metadataPath), ...resource.uri.split('/'));
      const resourceRel = normalizeRel(relative(mappingRoot, resourcePath));
      if (!resourceRel || resourceRel === '..' || resourceRel.startsWith('../')) {
        throw new Error(`${metadataUrl} resource ${resource.uri} escapes ${mapping.source}`);
      }
      await assertNoSymlinkPath(
        projectRoot,
        normalizeRel(relative(projectRoot, resourcePath)),
        'render-package resource',
      );
      const resourceRecord = await readFileRecord(resourcePath, resourceRel);
      if (resourceRecord.bytes !== resource.bytes || resourceRecord.sha256 !== resource.sha256) {
        throw new Error(`${metadataUrl} shared render resource ${resource.uri} does not match its declared bytes and SHA-256`);
      }
    }
    const expectedRuntime = await buildRuntimeTableForRenderGlb(renderPath, {
      url: pilot.sourceUrl,
      slot: pilot.slot,
      assetId: pilot.runtimeAssetId,
      boundsOverride: unionGeometryBounds(metadata.geometry),
    });
    const motionBank = await sealMotionBankRef(pilot, metadata, { repoRoot: projectRoot });
    if (motionBank) expectedRuntime.motionBank = motionBank;
    // Newly cooked ships seal their LOD tier contract in the runtime table (build-render-package-pilots
    // attaches it; the loader verifies it against the metadata). Older packages derive it at load.
    if (metadata.kind === 'ship' && metadata.runtime && Object.hasOwn(metadata.runtime, 'shipTiers')) {
      expectedRuntime.shipTiers = deriveShipTierContract(metadata);
    }
    if (!isDeepStrictEqual(metadata.runtime, expectedRuntime)) {
      throw new Error(`${metadataUrl} runtime table does not match its compiled render.glb`);
    }

    omissions.push({
      reason: 'render-package-projection',
      path: sourceRecord.path,
      bytes: sourceRecord.bytes,
      sha256: sourceRecord.sha256,
      replacement: {
        assetId: pilot.assetId,
        contentHash: pilot.hash,
        metadataPath: metadataRecord.path,
        metadataBytes: metadataRecord.bytes,
        metadataSha256: metadataRecord.sha256,
        renderPath: renderRecord.path,
        renderBytes: renderRecord.bytes,
        renderSha256: renderRecord.sha256,
      },
    });
  }
  omissions.sort((a, b) => lexicalCompare(a.path, b.path));
  return omissions;
}

async function readFileRecord(absolute, path) {
  const linkInfo = await lstat(absolute);
  if (linkInfo.isSymbolicLink()) throw new Error(`release inputs may not be symbolic links: ${absolute}`);
  const info = await stat(absolute);
  if (!info.isFile()) throw new Error(`required release file is not a file: ${absolute}`);
  return {
    path: normalizeRel(path),
    bytes: info.size,
    sha256: createHash('sha256').update(await readFile(absolute)).digest('hex'),
  };
}

function resolveProjectFile(projectRoot, url) {
  const clean = safeRelativePath(url, 'release file');
  const absolute = resolve(projectRoot, ...clean.split('/'));
  const rel = normalizeRel(relative(projectRoot, absolute));
  if (!rel || rel === '..' || rel.startsWith('../')) throw new Error(`release file escapes project root: ${url}`);
  return absolute;
}

async function copyProjectedDir(sourceRoot, destinationRoot, directory, excluded) {
  await mkdir(destinationRoot, { recursive: true });
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const source = join(directory, entry.name);
    const rel = normalizeRel(relative(sourceRoot, source));
    if (excluded.has(rel)) continue;
    if (entry.isSymbolicLink()) throw new Error(`release copy refuses symbolic link ${source}`);
    const destination = join(destinationRoot, ...rel.split('/'));
    // Directory recursion passes destinationRoot, not destination: a dir's own destination is
    // only ever created by a file's mkdir(dirname) below, so a fully-excluded directory never
    // materializes empty (pinned by the m6 exclude fixture).
    if (entry.isDirectory()) await copyProjectedDir(sourceRoot, destinationRoot, source, excluded);
    else if (entry.isFile()) {
      await mkdir(dirname(destination), { recursive: true });
      await copyFile(source, destination);
    } else throw new Error(`release copy refuses non-file entry ${source}`);
  }
}

async function walk(base, directory, files, exclude, include) {
  const entries = await readdir(directory, { withFileTypes: true });
  entries.sort((a, b) => lexicalCompare(a.name, b.name));
  for (const entry of entries) {
    const absolute = join(directory, entry.name);
    const rel = normalizeRel(relative(base, absolute));
    if (exclude.has(rel)) continue;
    if (entry.isSymbolicLink()) throw new Error(`release receipt refuses symbolic link ${absolute}`);
    if (entry.isDirectory()) {
      await walk(base, absolute, files, exclude, include);
      continue;
    }
    if (!entry.isFile()) continue;
    if (typeof include === 'function' && !include(rel)) continue;
    const info = await stat(absolute);
    const sha256 = createHash('sha256').update(await readFile(absolute)).digest('hex');
    files.push({ path: rel, bytes: info.size, sha256 });
  }
}

function stableJson(value) {
  return JSON.stringify(value ?? null);
}

function normalizeRel(value) {
  return String(value || '').split(sep).join('/').replace(/^\.\//, '');
}

export function safeRelativePath(value, label) {
  const clean = String(value ?? '').replace(/\\/g, '/');
  const segments = clean.split('/');
  if (!clean || clean.startsWith('/') || /^[a-z][a-z\d+.-]*:/i.test(clean) || clean.includes('\0')
    || segments.some((segment) => !segment || segment === '.' || segment === '..')) {
    throw new Error(`${label} must be a contained relative path: ${clean || '<empty>'}`);
  }
  return segments.join('/');
}

function resolveContained(base, value, label) {
  const root = resolve(base);
  const clean = safeRelativePath(value, label);
  const absolute = resolve(root, ...clean.split('/'));
  const rel = normalizeRel(relative(root, absolute));
  if (!rel || rel === '..' || rel.startsWith('../')) {
    throw new Error(`${label} escapes ${root}: ${clean}`);
  }
  return absolute;
}

async function assertNoSymlinkPath(base, value, label, { allowMissing = false } = {}) {
  const root = resolve(base);
  const clean = safeRelativePath(value, label);
  let current = root;
  const components = ['<root>', ...clean.split('/')];
  for (let index = 0; index < components.length; index++) {
    if (index > 0) current = join(current, components[index]);
    let info;
    try {
      info = await lstat(current);
    } catch (error) {
      if (allowMissing && error?.code === 'ENOENT') return;
      throw error;
    }
    if (info.isSymbolicLink()) throw new Error(`${label} may not traverse symbolic link ${current}`);
  }
}

function unionGeometryBounds(geometry) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const entry of geometry || []) {
    const bounds = entry?.bounds;
    if (!bounds || !Array.isArray(bounds.min) || !Array.isArray(bounds.max)) continue;
    for (let axis = 0; axis < 3; axis++) {
      if (bounds.min[axis] < min[axis]) min[axis] = bounds.min[axis];
      if (bounds.max[axis] > max[axis]) max[axis] = bounds.max[axis];
    }
  }
  if (!min.every(Number.isFinite) || !max.every(Number.isFinite)) {
    throw new Error('render package geometry carries no finite bounds; cannot verify runtime table');
  }
  return {
    min,
    max,
    size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
    center: [(max[0] + min[0]) / 2, (max[1] + min[1]) / 2, (max[2] + min[2]) / 2],
  };
}

function lexicalCompare(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

async function readBuildLockOwner(ownerPath) {
  try {
    const owner = JSON.parse(await readFile(ownerPath, 'utf8'));
    return Number.isSafeInteger(owner?.pid) && owner.pid > 0 && typeof owner?.token === 'string'
      ? owner
      : null;
  } catch {
    return null;
  }
}

function defaultProcessIsAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}
