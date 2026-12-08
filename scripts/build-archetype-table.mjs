// The release cook's archetype table: one `assets/cooked/archetypes.<level>.json` per content-manifest
// level, so the load step reads a finished record per key and never composes a look in flight.
//
// A record names, per manifest key: the packaged whole-ship / prop / wreck file(s) it resolves to
// (through the same asset index the game reads), and the per-key budget. The part rows of each
// packaged LOD0 (geometry hash, material variant, local matrix, bank, roles), the LOD set and the
// baked sockets live once per asset in archetypes.parts.json, which every level table references;
// the budget (the most a wave table can field at once, times 2). Keys with no authored file (rocks,
// chips, pickups, projectiles, brood bodies) are recorded as `procedural` with their baked variant
// id: that is their finished form, not a stand-in. An authored key whose file does not resolve to a
// package is a stand-in (`authored-pending`): the guard fails the build instead of emitting it.
//
// Deterministic: sorted keys, LF, no wall time. `--check` re-derives and compares bytes.
// The runtime reader is the archetype load step; this file ships data and the guard only.

import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ARCHETYPE_TABLE_SCHEMA = 'spaceface.archetypeTable.v1';
export const ARCHETYPE_TABLE_DIR = 'assets/cooked';
export const ARCHETYPE_PARTS_PATH = `${ARCHETYPE_TABLE_DIR}/archetypes.parts.json`;
export const ARCHETYPE_TABLE_INDEX_PATH = `${ARCHETYPE_TABLE_DIR}/archetypes.index.json`;

const REPO_ROOT = resolve(fileURLToPath(new URL('../', import.meta.url)));
const SWARM_SPAWN_CAP = 38; // src/data/swarmMode.js: the most one wave table fields at once
const BUDGET_FACTOR = 2;
// Per-family field caps for keys outside a wave table (props and dressing a sector holds at once).
const FAMILY_FIELD_CAP = Object.freeze({
  'enemy-hull': SWARM_SPAWN_CAP, 'enemy-wreck': SWARM_SPAWN_CAP, 'brood-body': SWARM_SPAWN_CAP,
  'traffic-hull': 12, 'traffic-role': 12, 'dock-preview': 1, 'sector-place': 8, 'sector-ambient': 8,
  'arena-prop': 8, 'arena-set': 1, 'sector-field': 64, 'debris-rock': 64, 'debris-body': 64,
  'pickup': 32, 'weapon-projectile': 64, 'wreck-class': 16,
});
const DEFAULT_FIELD_CAP = 16;

const round4 = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 10000) / 10000 : 0);

/** Roles a part or socket plays, read from its authored name. */
export function partRoles(name) {
  const n = String(name || '').toUpperCase();
  const roles = [];
  if (/WEAPON|GUN|TURRET|MOUNT|MINING|TETHER|UTILITY|CARGO/.test(n)) roles.push('mount');
  if (/TRAIL|ENGINE|PLUME|RCS|THRUST/.test(n)) roles.push('plume');
  if (/NAV|BEACON|LIGHTS/.test(n)) roles.push('nav');
  if (/HOOK_DRIVE|DRIVEN|ROTOR|SPIN|PROP_/.test(n)) roles.push('driven');
  return roles;
}

const LOD_RE = /^LOD(\d+)_/i;

/** Compact part rows of one packaged asset: every renderable node of every LOD. */
export function cookParts(metadata) {
  const geometryByNode = new Map();
  for (const g of metadata.geometry || []) {
    if (!g || g.materialPipelineKey === 'non-render') continue;
    const list = geometryByNode.get(g.nodeId) || [];
    list.push(g);
    geometryByNode.set(g.nodeId, list);
  }
  const parts = [];
  for (const node of metadata.nodes || []) {
    if (node.materialPipelineKey === 'non-render') continue;
    const prims = geometryByNode.get(node.id);
    if (!prims) continue;
    const lodMatch = LOD_RE.exec(node.nodeName || '');
    const lod = lodMatch ? Number(lodMatch[1]) : 0;
    const name = lodMatch ? node.nodeName.slice(lodMatch[0].length) : node.nodeName;
    if (lod !== 0) continue; // LOD1/LOD2 ride as sibling packages (lodSiblings); only LOD0 is composed
    for (const g of prims) {
      parts.push({
        bank: node.spatialClusterId ? String(node.spatialClusterId).split('.').pop() : 'body',
        geometry: g.geometryHash,
        local: (node.localTransform || []).map(round4),
        lod,
        material: g.materialHash || null,
        name,
        pipeline: g.materialPipelineKey,
        roles: partRoles(name),
        tris: Math.floor((g.indexed ? g.indexCount : g.vertexCount) / 3),
      });
    }
  }
  return parts.sort((a, b) => a.lod - b.lod || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
    || (a.geometry < b.geometry ? -1 : 1));
}

function budgetFor(row, levelId) {
  const cap = FAMILY_FIELD_CAP[row.family] ?? DEFAULT_FIELD_CAP;
  return (levelId === 'mode:swarm' || levelId.startsWith('swarm:') ? cap : Math.min(cap, DEFAULT_FIELD_CAP * 2)) * BUDGET_FACTOR;
}

async function readJson(repoRoot, rel) {
  return JSON.parse(await readFile(resolve(repoRoot, rel), 'utf8'));
}

export const levelFileName = (levelId) => `archetypes.${String(levelId).replace(/[^A-Za-z0-9_-]+/g, '.')}.json`;

/**
 * Cook every level's table. Returns `{ files: Map(relPath -> text), problems: [] }`.
 * `problems` names each authored key whose file is missing or not a packaged asset.
 */
export async function cookArchetypeTables({ repoRoot = REPO_ROOT, maxWave } = {}) {
  const manifest = await import(pathToFileURL(resolve(repoRoot, 'src/render/contentManifest.js')).href);
  const assetIndexModule = await import(`${pathToFileURL(resolve(repoRoot, 'src/render/assetIndex.js')).href}`);
  const lookup = assetIndexModule.lookupAsset;
  const indexRows = new Map(assetIndexModule.assetIndexEntries().map((r) => [r.key, r]));
  const metaCache = new Map();
  const loadMeta = async (row) => {
    if (!metaCache.has(row.key)) metaCache.set(row.key, readJson(repoRoot, row.metadataUrl));
    return metaCache.get(row.key);
  };
  const problems = [];
  const shared = {};
  const files = new Map();
  const index = [];
  const waveOpt = maxWave == null ? {} : { maxWave };
  for (const levelId of manifest.manifestLevelIds(waveOpt)) {
    const records = {};
    for (const tier of ['title', 'mode', 'sector', 'pack']) {
      for (const row of manifest.manifestTierRows(tier, { levelId, ...waveOpt })) {
        const record = { budget: budgetFor(row, levelId), family: row.family, id: row.id, tier };
        if (!row.files.length) {
          record.kind = 'procedural';
          record.variant = row.key;
        } else {
          record.kind = 'authored';
          record.assets = [];
          for (const file of row.files) {
            const hit = lookup(file);
            if (!hit || !indexRows.has(hit.key)) {
              problems.push(`${levelId} ${row.key}: ${file} is not a packaged asset (stand-in)`);
              continue;
            }
            let meta;
            try { meta = await loadMeta(hit); } catch (error) {
              problems.push(`${levelId} ${row.key}: ${hit.metadataUrl} is missing`);
              continue;
            }
            if (!shared[hit.key]) {
              const lods = [...new Set((meta.nodes || []).map((n) => LOD_RE.exec(n.nodeName || '')).filter(Boolean)
                .map((m) => Number(m[1])))].sort((a, b) => a - b);
              const lodSiblings = ['-lod1', '-lod2'].filter((s) => indexRows.has(`${hit.key}${s}`));
              shared[hit.key] = {
                bounds: hit.bounds, hash: hit.hash, lodSiblings, lods: lods.length ? lods : [0],
                parts: cookParts(meta), releaseGlb: hit.releaseGlb, sockets: hit.sockets, tris: hit.tris,
              };
            }
            record.assets.push({ file, key: hit.key });
          }
        }
        // Rows can repeat across tiers of one level; the first (lowest tier) record wins.
        if (!records[row.key]) records[row.key] = record;
      }
    }
    const rel = `${ARCHETYPE_TABLE_DIR}/${levelFileName(levelId)}`;
    const sorted = Object.fromEntries(Object.keys(records).sort().map((k) => [k, records[k]]));
    const text = `${JSON.stringify({ levelId, records: sorted, schema: ARCHETYPE_TABLE_SCHEMA })}\n`;
    files.set(rel, text);
    index.push({ count: Object.keys(records).length, file: levelFileName(levelId), levelId, bytes: Buffer.byteLength(text) });
  }
  index.sort((a, b) => (a.levelId < b.levelId ? -1 : 1));
  const sortedShared = Object.fromEntries(Object.keys(shared).sort().map((k) => [k, shared[k]]));
  files.set(ARCHETYPE_PARTS_PATH, `${JSON.stringify({ assets: sortedShared, schema: `${ARCHETYPE_TABLE_SCHEMA}.parts` })}
`);
  files.set(ARCHETYPE_TABLE_INDEX_PATH, `${JSON.stringify({ levels: index, schema: `${ARCHETYPE_TABLE_SCHEMA}.index` })}\n`);
  return { files, problems };
}

/** Emit or verify the tables. `check` compares bytes and throws on any difference or stand-in. */
export async function buildArchetypeTables({ check = false, repoRoot = REPO_ROOT, maxWave } = {}) {
  const root = resolve(repoRoot);
  const { files, problems } = await cookArchetypeTables({ repoRoot: root, maxWave });
  if (problems.length) {
    throw new Error(`archetype table: ${problems.length} key(s) have no finished record:\n${problems.slice(0, 20).join('\n')}`);
  }
  const dir = resolve(root, ARCHETYPE_TABLE_DIR);
  if (check) {
    const stale = [];
    for (const [rel, text] of files) {
      let current = null;
      try { current = await readFile(resolve(root, rel), 'utf8'); } catch { /* missing */ }
      if (current !== text) stale.push(rel);
    }
    let onDisk = [];
    try { onDisk = (await readdir(dir)).filter((n) => /^archetypes\..*\.json$/.test(n)); } catch { /* none */ }
    for (const name of onDisk) if (!files.has(`${ARCHETYPE_TABLE_DIR}/${name}`)) stale.push(`${ARCHETYPE_TABLE_DIR}/${name} (orphan)`);
    if (stale.length) throw new Error(`archetype tables are stale (${stale.length}); run node scripts/build-archetype-table.mjs:\n${stale.slice(0, 10).join('\n')}`);
    return Object.freeze({ action: 'fresh', count: files.size });
  }
  await mkdir(dir, { recursive: true });
  for (const [rel, text] of files) {
    const target = resolve(root, rel);
    const tmp = `${target}.${process.pid}.tmp`;
    try { await writeFile(tmp, text, { flag: 'wx' }); await rename(tmp, target); } finally { await rm(tmp, { force: true }); }
  }
  try {
    for (const name of await readdir(dir)) {
      if (/^archetypes\..*\.json$/.test(name) && !files.has(`${ARCHETYPE_TABLE_DIR}/${name}`)) await rm(resolve(dir, name), { force: true });
    }
  } catch { /* nothing to prune */ }
  return Object.freeze({ action: 'written', count: files.size });
}

async function main() {
  const args = process.argv.slice(2);
  const unknown = args.filter((a) => a !== '--check');
  if (unknown.length) throw new Error(`Unknown archetype-table option: ${unknown.join(', ')}`);
  const result = await buildArchetypeTables({ check: args.includes('--check') });
  console.log(`archetype-table: ${result.action} ${result.count} files in ${ARCHETYPE_TABLE_DIR}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error?.stack || error); process.exitCode = 1; });
}
