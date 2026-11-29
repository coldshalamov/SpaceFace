#!/usr/bin/env node
// Sector cast, texture externalization, and post-overhaul readiness audit.
//
// Read-only diagnostic tool. Boots all 25 Adventure sectors headlessly (no browser,
// no GPU, no game-lock needed), resolves every entity/dressing/rock cast member to its
// compiled render package, measures true deduplicated VRAM per sector, and reports
// current graphics-backend drift against design/overhaul/18_ZERO_POPIN_ASSET_RESIDENCY_PLAN.md.
//
// Usage:
//   node scripts/audit-sector-cast.mjs
//   node scripts/audit-sector-cast.mjs --sector=sector_helios_prime
//   node scripts/audit-sector-cast.mjs --no-boot
//   node scripts/audit-sector-cast.mjs --json

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RP_DIR = path.join(REPO_ROOT, 'assets/ships/release/render-packages');
const PILOTS_PATH = path.join(REPO_ROOT, 'assets/ships/render-packages/pilots.json');
const FLIGHT_STATIC_PATH = path.join(REPO_ROOT, 'assets/ships/render-packages/flight-static-v3.json');

function parseArgs(argv) {
  const args = { json: false, noBoot: false, sector: null };
  for (const token of argv) {
    if (token === '--json') args.json = true;
    else if (token === '--no-boot') args.noBoot = true;
    else if (token.startsWith('--sector=')) args.sector = token.slice('--sector='.length);
    else if (token === '--help' || token === '-h') {
      console.log('Usage: node scripts/audit-sector-cast.mjs [--sector=<id>] [--no-boot] [--json]');
      process.exit(0);
    }
  }
  return args;
}

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function readKtx2Dims(raw) {
  if (!raw || raw.length < 48) return { w: 0, h: 0, levels: 1 };
  // KTX2 magic: AB 4B 54 58 20 32 30 BB 0D 0A 1A 0A
  if (raw[0] === 0xab && raw[1] === 0x4b && raw[2] === 0x54 && raw[3] === 0x58) {
    return {
      w: raw.readUInt32LE(20),
      h: raw.readUInt32LE(24),
      levels: Math.max(1, raw.readUInt32LE(40)),
    };
  }
  return { w: 0, h: 0, levels: 1 };
}

function estimateBc7Bytes(w, h) {
  if (!(w > 0 && h > 0)) return 0;
  // BC7 = 1 byte/texel, +33% for full mip chain
  return Math.round(w * h * 1.3333333);
}

function scanCompiledCorpus() {
  const pilotsJson = JSON.parse(fs.readFileSync(PILOTS_PATH, 'utf8'));
  const flightStaticJson = fs.existsSync(FLIGHT_STATIC_PATH)
    ? JSON.parse(fs.readFileSync(FLIGHT_STATIC_PATH, 'utf8'))
    : { packages: [] };
  const flightStaticSet = new Set(flightStaticJson.packages || []);

  const pkgBySlug = new Map();
  const slugByAlias = new Map();
  const texByHash = new Map();
  const pkgsUsingHash = new Map();

  const registerAlias = (raw, slug) => {
    if (!raw || typeof raw !== 'string') return;
    const norm = raw
      .replace(/\\/g, '/')
      .replace(/^\/+/, '')
      .replace(/^assets\/ships\/release\//, '')
      .replace(/^parts\//, '')
      .toLowerCase();
    if (!norm) return;
    slugByAlias.set(norm, slug);
    const base = path.basename(norm);
    slugByAlias.set(base, slug);
    slugByAlias.set(path.basename(norm, '.glb'), slug);
  };

  let totalGlbBytes = 0;
  let totalMetaBytes = 0;
  let totalEmbeddedImages = 0;
  let totalExternalImages = 0;
  let totalEmbeddedImageBytes = 0;
  let totalGeomBytes = 0;
  let totalTris = 0;
  let pilotsWithSharedKtx2 = 0;
  let staticEligibleCount = 0;

  for (const pilot of pilotsJson.pilots || []) {
    const slug = pilot.key;
    const dir = path.join(REPO_ROOT, pilot.outputDir || `assets/ships/release/render-packages/${slug}`);
    const glbPath = path.join(dir, 'render.glb');
    const metaPath = path.join(dir, 'render-package.json');
    if (!fs.existsSync(glbPath)) continue;

    if (Array.isArray(pilot.sharedKtx2Hashes) && pilot.sharedKtx2Hashes.length > 0) {
      pilotsWithSharedKtx2++;
    }
    if (!pilot.dynamicNameIncludes || pilot.dynamicNameIncludes.length === 0) {
      staticEligibleCount++;
    }

    const buf = fs.readFileSync(glbPath);
    totalGlbBytes += buf.length;
    if (fs.existsSync(metaPath)) totalMetaBytes += fs.statSync(metaPath).size;

    const jsonLen = buf.readUInt32LE(12);
    const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
    const binStart = 20 + jsonLen + 8;
    const binBuf = binStart <= buf.length ? buf.subarray(binStart) : Buffer.alloc(0);
    const views = json.bufferViews || [];
    const accs = json.accessors || [];
    const images = json.images || [];

    const texHashes = new Set();
    let pkgEmbeddedBytes = 0;
    let pkgEmbeddedCount = 0;
    let pkgExternalCount = 0;

    for (const img of images) {
      let raw = null;
      let embedded = false;
      if (Number.isInteger(img.bufferView) && views[img.bufferView]) {
        const bv = views[img.bufferView];
        const start = bv.byteOffset || 0;
        raw = binBuf.subarray(start, start + bv.byteLength);
        embedded = true;
        totalEmbeddedImages++;
        totalEmbeddedImageBytes += raw.length;
        pkgEmbeddedBytes += raw.length;
        pkgEmbeddedCount++;
      } else if (typeof img.uri === 'string') {
        const extPath = path.resolve(dir, img.uri);
        if (fs.existsSync(extPath)) raw = fs.readFileSync(extPath);
        totalExternalImages++;
        pkgExternalCount++;
      }
      if (!raw || raw.length < 48) continue;
      const hash = sha256Hex(raw);
      texHashes.add(hash);
      let users = pkgsUsingHash.get(hash);
      if (!users) pkgsUsingHash.set(hash, (users = new Set()));
      users.add(slug);

      if (!texByHash.has(hash)) {
        const dims = readKtx2Dims(raw);
        texByHash.set(hash, {
          hash,
          w: dims.w,
          h: dims.h,
          levels: dims.levels,
          diskBytes: raw.length,
          bc7Bytes: estimateBc7Bytes(dims.w, dims.h),
          embeddedCopies: 0,
          externalCopies: 0,
        });
      }
      const entry = texByHash.get(hash);
      if (embedded) entry.embeddedCopies++;
      else entry.externalCopies++;
    }

    let geomBytes = 0;
    const seenBv = new Set();
    for (const acc of accs) {
      if (Number.isInteger(acc.bufferView) && !seenBv.has(acc.bufferView)) {
        seenBv.add(acc.bufferView);
        geomBytes += views[acc.bufferView]?.byteLength || 0;
      }
    }
    let tris = 0;
    let prims = 0;
    for (const m of json.meshes || []) {
      for (const p of m.primitives || []) {
        prims++;
        if (Number.isInteger(p.indices) && accs[p.indices]) tris += Math.floor(accs[p.indices].count / 3);
        else if (Number.isInteger(p.attributes?.POSITION) && accs[p.attributes.POSITION]) {
          tris += Math.floor(accs[p.attributes.POSITION].count / 3);
        }
      }
    }
    totalGeomBytes += geomBytes;
    totalTris += tris;

    pkgBySlug.set(slug, {
      slug,
      kind: pilot.kind || 'unknown',
      glbBytes: buf.length,
      embeddedImageBytes: pkgEmbeddedBytes,
      embeddedImageCount: pkgEmbeddedCount,
      externalImageCount: pkgExternalCount,
      geomBytes,
      tris,
      prims,
      texHashes,
      flightStaticV3: flightStaticSet.has(slug),
      hasSharedKtx2: Array.isArray(pilot.sharedKtx2Hashes) && pilot.sharedKtx2Hashes.length > 0,
    });

    registerAlias(slug, slug);
    registerAlias(pilot.assetId, slug);
    registerAlias(pilot.runtimeAssetId, slug);
    registerAlias(pilot.releaseAssetId, slug);
    registerAlias(pilot.sourceUrl, slug);
  }

  let uniqueTexDiskBytes = 0;
  let uniqueTexBc7Bytes = 0;
  let repeatedTexHashes = 0;
  let repeatedEmbeddedCopiesRemaining = 0;
  let duplicateEmbeddedBytesReclaimable = 0;
  let duplicatedBc7Bytes = 0;
  for (const [hash, meta] of texByHash.entries()) {
    uniqueTexDiskBytes += meta.diskBytes;
    uniqueTexBc7Bytes += meta.bc7Bytes;
    const pkgCount = pkgsUsingHash.get(hash)?.size || 0;
    duplicatedBc7Bytes += meta.bc7Bytes * (meta.embeddedCopies + meta.externalCopies);
    if (pkgCount > 1) {
      repeatedTexHashes++;
      if (meta.embeddedCopies > 0) {
        repeatedEmbeddedCopiesRemaining += meta.embeddedCopies;
        // Keeping 1 copy in _shared/images removes all embedded copies from GLBs (net saving = embeddedCopies - (externalCopies ? 0 : 1))
        const netRemoved = Math.max(0, meta.embeddedCopies - (meta.externalCopies > 0 ? 0 : 1));
        duplicateEmbeddedBytesReclaimable += netRemoved * meta.diskBytes;
      }
    }
  }

  const sharedDir = path.join(RP_DIR, '_shared', 'images');
  const sharedImageFiles = fs.existsSync(sharedDir) ? fs.readdirSync(sharedDir).filter((f) => f.endsWith('.ktx2')).length : 0;

  const topByPrims = [...pkgBySlug.values()]
    .sort((a, b) => b.prims - a.prims)
    .slice(0, 10)
    .map((p) => ({ slug: p.slug, kind: p.kind, prims: p.prims, tris: p.tris, glbMB: +(p.glbBytes / 1048576).toFixed(2) }));

  const topBySize = [...pkgBySlug.values()]
    .sort((a, b) => b.glbBytes - a.glbBytes)
    .slice(0, 10)
    .map((p) => ({
      slug: p.slug,
      kind: p.kind,
      glbMB: +(p.glbBytes / 1048576).toFixed(2),
      embeddedImgMB: +(p.embeddedImageBytes / 1048576).toFixed(2),
      tris: p.tris,
      prims: p.prims,
    }));

  return {
    pkgBySlug,
    slugByAlias,
    texByHash,
    summary: {
      totalPackages: pkgBySlug.size,
      totalGlbMB: +(totalGlbBytes / 1048576).toFixed(2),
      totalMetadataMB: +(totalMetaBytes / 1048576).toFixed(2),
      totalImages: totalEmbeddedImages + totalExternalImages,
      embeddedImages: totalEmbeddedImages,
      externalImages: totalExternalImages,
      uniqueTextures: texByHash.size,
      sharedImageFilesOnDisk: sharedImageFiles,
      pilotsWithSharedKtx2,
      pilotsMissingSharedKtx2: pkgBySlug.size - pilotsWithSharedKtx2,
      repeatedTextureHashes: repeatedTexHashes,
      repeatedEmbeddedCopiesRemaining,
      reclaimableDuplicateEmbeddedMB: +(duplicateEmbeddedBytesReclaimable / 1048576).toFixed(2),
      uniqueTexturesDiskMB: +(uniqueTexDiskBytes / 1048576).toFixed(2),
      uniqueTexturesBc7VramMB: +(uniqueTexBc7Bytes / 1048576).toFixed(2),
      unDeduplicatedBc7VramMB: +(duplicatedBc7Bytes / 1048576).toFixed(2),
      totalGeometryVramMB: +(totalGeomBytes / 1048576).toFixed(2),
      wholeGameDeduplicatedVramMB: +((uniqueTexBc7Bytes + totalGeomBytes) / 1048576).toFixed(2),
      totalTris,
      flightStaticV3Count: flightStaticSet.size,
      staticEligibleCount,
      topByPrims,
      topBySize,
    },
  };
}

function inspectBackendReadiness() {
  const read = (rel) => {
    const p = path.join(REPO_ROOT, rel);
    return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
  };
  const lineCount = (txt) => (txt ? txt.split(/\r?\n/).length : 0);

  const residency = read('src/render/assetResidency.js') || '';
  const upgrade = read('src/render/authoredUpgradePolicy.js') || '';
  const lod = read('src/render/wholeShipLodPolicy.js') || '';
  const canon = read('src/render/programCanon.js') || '';
  const pbc = read('src/render/programBinaryCache.js') || '';
  const bloom = read('src/render/bloom.js') || '';
  const dedupe = read('src/render/imageSourceDedupe.js') || '';
  const embeddedKtx2 = read('src/render/embeddedKtx2Textures.js') || '';
  const precompile = read('src/render/precompile.js') || '';
  const trafficRec = read('src/runtime/adventureTrafficRecipes.js') || '';
  const renderer = read('src/render/renderer.js') || '';
  const partsLib = read('src/render/partsLibrary.js') || '';

  const matchNum = (txt, re) => {
    const m = txt.match(re);
    return m ? m[1].trim() : null;
  };

  return {
    assetResidencySoftCapExpr: matchNum(residency, /DEFAULT_PACKAGE_CACHE_ONLY_MAX_BYTES\s*=\s*([^;]+);/),
    activeSectorPinningWired: /pinSectorResidency/.test(residency),
    canonicalTextureBankWired: /acquireCanonicalBankTexture/.test(embeddedKtx2),
    sectorArchetypeBankWired: /createSectorArchetypeBank/.test(renderer),
    canonicalMaterialsWarmupWired: /createCanonicalShaderWarmupGroup/.test(precompile),
    authoredUpgradeSteadyLimit: matchNum(upgrade, /AUTHORED_UPGRADE_STEADY_LIMIT\s*=\s*([^;]+);/),
    authoredUpgradeOpeningLimit: matchNum(upgrade, /AUTHORED_UPGRADE_OPENING_LIMIT\s*=\s*([^;]+);/),
    authoredUpgradeHeadroomMs: matchNum(upgrade, /AUTHORED_UPGRADE_HEADROOM_FRAME_MS\s*=\s*([^;]+);/),
    wholeShipLodRuntimeDemotion: matchNum(lod, /WHOLE_SHIP_LOD_RUNTIME_DEMOTION\s*=\s*([^;]+);/),
    programCanonSkipsBatchedMesh: /isBatchedMesh\s*===\s*true\)\s*return\s+null/.test(canon),
    programCanonSpecimenLimit: matchNum(canon, /SPECIMEN_LIMIT\s*=\s*([^;]+);/),
    deadProgramBinaryCachePresent: /WEBGL_get_program_binary/.test(pbc),
    bloomUnreadyDrawGuardPresent: /function unreadyDrawGuard\(/.test(bloom),
    bloomCompileFailOpenMs: matchNum(bloom, /COMPILE_REFUSAL_FAIL_OPEN_MS\s*=\s*([^;]+);/),
    dedupeMissesOnDetachedOwner: !/acquireCanonicalBankTexture/.test(embeddedKtx2)
      && /if\s*\(!texturePayloadIntact\(entry\.owner\)\)\s*return\s+null/.test(dedupe),
    adventureTrafficReserveHeliosOnly: /sectorId\s*!==\s*HELIOS_ACTIVITY_SECTOR_ID/.test(trafficRec),
    rendererLines: lineCount(renderer),
    partsLibraryLines: lineCount(partsLib),
  };
}

async function auditSectors(corpus, filterSectorId) {
  const { createSimulation } = await import('../src/core/sim.js');
  const { world } = await import('../src/systems/world.js');
  const { SECTORS } = await import('../src/data/sectors.js');
  const { WHOLE_SHIP_FILE_BY_DEF_ID } = await import('../src/data/wholeShipVisualIdentity.js');
  const { EVERYDAY_SPACE_KIT_PLACE_FILE_BY_ID } = await import('../src/data/everydaySpaceKitDressing.js');
  const { WRECK_AFTERMATH_PLACE_FILE_BY_ID } = await import('../src/data/wreckAftermathDressing.js');
  const partsLib = await import('../src/render/partsLibrary.js');

  const resolveToSlug = (candidate) => {
    if (!candidate || typeof candidate !== 'string') return null;
    const raw = candidate.trim();
    if (!raw) return null;
    const mapped =
      EVERYDAY_SPACE_KIT_PLACE_FILE_BY_ID?.[raw]
      || WRECK_AFTERMATH_PLACE_FILE_BY_ID?.[raw]
      || WHOLE_SHIP_FILE_BY_DEF_ID?.[raw]
      || raw;
    const norm = mapped
      .replace(/\\/g, '/')
      .replace(/^\/+/, '')
      .replace(/^assets\/ships\/release\//, '')
      .replace(/^parts\//, '')
      .toLowerCase();
    if (corpus.slugByAlias.has(norm)) return corpus.slugByAlias.get(norm);
    const base = path.basename(norm);
    if (corpus.slugByAlias.has(base)) return corpus.slugByAlias.get(base);
    const stem = path.basename(norm, '.glb');
    if (corpus.slugByAlias.has(stem)) return corpus.slugByAlias.get(stem);
    for (const c of [
      stem.replace(/_/g, '-'),
      stem.replace(/^place_/, '').replace(/_/g, '-'),
      stem.replace(/^ship_/, '').replace(/_/g, '-'),
      stem.replace(/^whole_/, '').replace(/_/g, '-'),
    ]) {
      if (corpus.pkgBySlug.has(c)) return c;
      if (corpus.slugByAlias.has(c)) return corpus.slugByAlias.get(c);
    }
    return null;
  };

  const extractFilesFromPlan = (plan, out = []) => {
    if (!plan || typeof plan !== 'object') return out;
    for (const v of Object.values(plan)) {
      if (typeof v === 'string' && (v.endsWith('.glb') || v.includes('/'))) out.push(v);
      else if (Array.isArray(v)) {
        for (const x of v) {
          if (typeof x === 'string') out.push(x);
          else if (x && typeof x === 'object') extractFilesFromPlan(x, out);
        }
      } else if (v && typeof v === 'object') extractFilesFromPlan(v, out);
    }
    return out;
  };

  const targets = filterSectorId ? SECTORS.filter((s) => s.id === filterSectorId) : SECTORS;
  const rows = [];
  const unresolvedCounts = new Map();

  for (const sec of targets) {
    const sim = createSimulation({ seed: 4242, systems: [world], updateOrder: [] });
    const w = sim.registry.get('world');
    w.enterSector(sec.id);
    const st = sim.state;

    const entities = st.entityList.filter((e) => e && e.alive !== false);
    const dressingRows = st.world?.dressing?.rows || [];
    const fieldRocks = st.world?.asteroidField?.rocks || [];
    const farActors = st.world?.farActors?.rows || [];

    const slugs = new Set();
    const unresolved = new Set();
    const dressingKinds = new Set();

    const inspectObject = (obj) => {
      const d = obj.data || {};
      const candidates = [];
      if (obj.type === 'ship') {
        try {
          extractFilesFromPlan(partsLib.authoredPreloadPlanForEntity(obj), candidates);
        } catch {}
      }
      if (typeof partsLib.authoredPayloadFileForEntity === 'function') {
        try {
          const pf = partsLib.authoredPayloadFileForEntity(obj);
          if (pf) candidates.push(pf);
        } catch {}
      }
      for (const k of ['placeId', 'archetypeGlb', 'authoredPayloadAssetId', 'defId', 'rockPlaceId']) {
        if (typeof d[k] === 'string' && d[k]) candidates.push(d[k]);
      }
      if (typeof obj.placeId === 'string' && obj.placeId) candidates.push(obj.placeId);
      for (const c of candidates) {
        const slug = resolveToSlug(c);
        if (slug) slugs.add(slug);
        else {
          unresolved.add(c);
          unresolvedCounts.set(c, (unresolvedCounts.get(c) || 0) + 1);
        }
      }
    };

    for (const e of entities) inspectObject(e);
    for (const r of dressingRows) {
      dressingKinds.add(r.data?.placeId || r.data?.file || r.type);
      inspectObject(r);
    }
    for (const r of fieldRocks) inspectObject(r);
    for (const r of farActors) inspectObject(r);

    let glbBytes = 0;
    let geomBytes = 0;
    const texSet = new Set();
    for (const slug of slugs) {
      const p = corpus.pkgBySlug.get(slug);
      if (!p) continue;
      glbBytes += p.glbBytes;
      geomBytes += p.geomBytes;
      for (const h of p.texHashes) texSet.add(h);
    }
    let texVramBytes = 0;
    for (const h of texSet) texVramBytes += corpus.texByHash.get(h)?.bc7Bytes || 0;

    rows.push({
      sectorId: sec.id,
      entities: entities.length,
      dressing: dressingRows.length,
      uniqueDressingKinds: dressingKinds.size,
      fieldRocks: fieldRocks.length,
      farActors: farActors.length,
      uniquePackages: slugs.size,
      unresolvedRefs: unresolved.size,
      glbMB: +(glbBytes / 1048576).toFixed(2),
      uniqueTextures: texSet.size,
      texVramMB: +(texVramBytes / 1048576).toFixed(2),
      geomVramMB: +(geomBytes / 1048576).toFixed(2),
      totalVramMB: +((texVramBytes + geomBytes) / 1048576).toFixed(2),
    });
  }

  return {
    sectors: rows,
    topUnresolved: [...unresolvedCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 15)
      .map(([ref, count]) => ({ ref, count })),
  };
}

function printHumanReport(corpusSummary, backend, sectorReport) {
  console.log('=== SPACEFACE ASSET CORPUS & EXTERNALIZATION AUDIT ===');
  console.log(`Compiled packages:            ${corpusSummary.totalPackages} (${corpusSummary.totalGlbMB} MB GLB + ${corpusSummary.totalMetadataMB} MB JSON)`);
  console.log(`KTX2 image entries:           ${corpusSummary.totalImages} (${corpusSummary.embeddedImages} embedded, ${corpusSummary.externalImages} external)`);
  console.log(`Unique KTX2 textures:         ${corpusSummary.uniqueTextures} (${corpusSummary.uniqueTexturesDiskMB} MB disk, ${corpusSummary.uniqueTexturesBc7VramMB} MB BC7 VRAM)`);
  console.log(`Un-deduplicated BC7 VRAM:     ${corpusSummary.unDeduplicatedBc7VramMB} MB (duplication factor ${(corpusSummary.unDeduplicatedBc7VramMB / Math.max(1, corpusSummary.uniqueTexturesBc7VramMB)).toFixed(1)}x)`);
  console.log(`Whole-game deduplicated VRAM: ${corpusSummary.wholeGameDeduplicatedVramMB} MB (${corpusSummary.uniqueTexturesBc7VramMB} MB tex + ${corpusSummary.totalGeometryVramMB} MB geom)`);
  console.log(`Shared KTX2 coverage:         ${corpusSummary.pilotsWithSharedKtx2}/${corpusSummary.totalPackages} packages (${corpusSummary.sharedImageFilesOnDisk} files in _shared/images)`);
  console.log(`Remaining embedded dupes:     ${corpusSummary.repeatedEmbeddedCopiesRemaining} copies across ${corpusSummary.repeatedTextureHashes} repeated hashes (~${corpusSummary.reclaimableDuplicateEmbeddedMB} MB disk reclaimable)`);
  console.log(`flight-static-v3 coverage:    ${corpusSummary.flightStaticV3Count}/${corpusSummary.totalPackages} (${corpusSummary.staticEligibleCount} have zero dynamicNameIncludes)`);

  console.log('\n=== GRAPHICS BACKEND READINESS / DRIFT CHECK ===');
  for (const [k, v] of Object.entries(backend)) {
    console.log(`  ${k.padEnd(36)} ${v}`);
  }

  if (sectorReport) {
    console.log('\n=== BOOTED ADVENTURE SECTOR CAST CENSUS ===');
    console.log(
      'Sector'.padEnd(20)
      + 'Ents Dress(Uniq) Rocks | UniqPkg Unres GLB_MB UniqTex TexVRAM GeoVRAM TotVRAM',
    );
    for (const r of sectorReport.sectors) {
      console.log(
        r.sectorId.replace(/^sector_/, '').padEnd(20)
        + String(r.entities).padStart(4) + ' '
        + `${String(r.dressing).padStart(5)}(${String(r.uniqueDressingKinds).padStart(2)})`.padStart(11) + ' '
        + String(r.fieldRocks).padStart(5) + ' | '
        + String(r.uniquePackages).padStart(7) + ' '
        + String(r.unresolvedRefs).padStart(5) + ' '
        + r.glbMB.toFixed(1).padStart(6) + ' '
        + String(r.uniqueTextures).padStart(7) + ' '
        + r.texVramMB.toFixed(1).padStart(7) + ' '
        + r.geomVramMB.toFixed(1).padStart(7) + ' '
        + r.totalVramMB.toFixed(1).padStart(7),
      );
    }
    if (sectorReport.sectors.length > 1) {
      const maxVram = sectorReport.sectors.reduce((a, b) => (b.totalVramMB > a.totalVramMB ? b : a));
      const maxPkg = sectorReport.sectors.reduce((a, b) => (b.uniquePackages > a.uniquePackages ? b : a));
      const maxRocks = sectorReport.sectors.reduce((a, b) => (b.fieldRocks > a.fieldRocks ? b : a));
      console.log(`\nPeak static sector VRAM:  ${maxVram.sectorId} (${maxVram.totalVramMB} MB, ${maxVram.uniquePackages} pkgs, ${maxVram.uniqueTextures} unique textures)`);
      console.log(`Peak unique packages:     ${maxPkg.sectorId} (${maxPkg.uniquePackages} pkgs)`);
      console.log(`Peak asteroid-field rows: ${maxRocks.sectorId} (${maxRocks.fieldRocks} rocks)`);
    }
    if (sectorReport.topUnresolved.length) {
      console.log('\nTop unresolved sector placeIds/refs (check mappings):');
      for (const u of sectorReport.topUnresolved.slice(0, 10)) {
        console.log(`  ${String(u.count).padStart(4)}x  ${u.ref}`);
      }
    }
  }
}

const args = parseArgs(process.argv.slice(2));
const corpus = scanCompiledCorpus();
const backend = inspectBackendReadiness();
const sectorReport = args.noBoot ? null : await auditSectors(corpus, args.sector);

if (args.json) {
  console.log(JSON.stringify({
    corpus: corpus.summary,
    backend,
    sectors: sectorReport,
  }, null, 2));
} else {
  printHumanReport(corpus.summary, backend, sectorReport);
}
