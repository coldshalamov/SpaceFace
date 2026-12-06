// Content manifest: the registry, the four tiers, the preset need sets, the stable id, and the byte
// tables. Run `node test/content-manifest-tiers.test.mjs` by hand to see the per-need-set table.
//
// NOTE: contentManifest.js is imported dynamically on purpose. The data-style registration test
// must register before the first read freezes the registry, and a static import would hoist.
import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createManifestRegistry } from '../src/core/manifestRegistry.js';

const ROOT = resolve(fileURLToPath(import.meta.url), '..', '..');
// What the committed catalogue and measurer give today, in MB of GPU memory (unique textures plus vertex and
// index bytes). The research's 49.60 (Swarm) and 50.95 (peak sector) did not come from a committed script and do
// not reproduce through the cast path: the old Swarm cast returned 0 items (its roster rows carry `enemyId`, the
// cast read `shipDefId`/`defId`/`id`), and the old static Pallas cast measures 54.77 here. The manifest totals are
// larger than any census because they add the boss packs, the dock previews and every traffic role. Pinned, not tuned.
const PINNED = { swarm: 36.17, helios: 78.45, peak: 78.45, peakId: 'sector_helios_prime', censusHelios: 46.07, censusPallas: 54.77 };


test('registry: a second registration replaces the first until the first read, then throws', () => {
  const registry = createManifestRegistry();
  registry.register('a.rows', () => [{ family: 'f', id: 'one' }]);
  registry.register('a.rows', () => [{ family: 'f', id: 'two' }]);
  registry.register('b.rows', () => []);
  assert.deepEqual(registry.kinds(), ['a.rows', 'b.rows']);
  assert.equal(registry.isFrozen(), false);
  const rows = registry.rows('a.rows', {});
  assert.deepEqual(rows.map((row) => row.id), ['two'], 'the later registration won before the read');
  assert.ok(Object.isFrozen(rows) && Object.isFrozen(rows[0]), 'rows come out frozen');
  assert.equal(registry.isFrozen(), true);
  assert.throws(() => registry.register('a.rows', () => []), /after the manifest was first read/);
  assert.throws(() => registry.register('c.rows', () => []), /after the manifest was first read/);
  assert.equal(registry.rows('missing', {}).length, 0);
  assert.throws(() => createManifestRegistry().register('', () => []), TypeError);
  assert.throws(() => createManifestRegistry().register('x', null), TypeError);
});

test('registry: a data-style module registers through the leaf before the manifest is read', async () => {
  // A src/data-style module imports only the leaf, never src/render.
  const leaf = await import('../src/core/manifestRegistry.js');
  leaf.registerManifestSource('test.data-style', () => [
    { family: 'sector-place', id: 'place_test_dock', tier: 'sector', level: 'sector:sector_test', files: ['places/test.glb'], key: 'sector-place|place_test_dock' },
  ]);
  const manifest = await import('../src/render/contentManifest.js');
  const level = manifest.levelManifest({ tier: 'sector', levelId: 'sector:sector_test' });
  assert.deepEqual(level.rows.map((row) => row.id), ['place_test_dock']);
  assert.deepEqual([...level.files], ['places/test.glb']);
  assert.ok(leaf.manifestSourceKinds().includes('test.data-style'));
  assert.throws(() => leaf.registerManifestSource('late.domain', () => []), /after the manifest was first read/);
});

test('no src/data module imports the render manifest (the registry leaf is the only seam)', () => {
  const offenders = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.(m?js|json)$/.test(name) && readFileSync(full, 'utf8').includes('contentManifest')) offenders.push(full);
    }
  };
  walk(join(ROOT, 'src', 'data'));
  assert.deepEqual(offenders, []);
  const own = readFileSync(join(ROOT, 'src/render/contentManifest.js'), 'utf8');
  assert.doesNotMatch(own, /from 'three'|from 'node:|Math\.random|Date\.now/, 'the manifest stays pure data');
  assert.doesNotMatch(readFileSync(join(ROOT, 'src/core/manifestRegistry.js'), 'utf8'), /^import /m, 'the registry leaf imports nothing');
});

test('tiers: four tiers, the title tier is shell only, every row sits in a known tier and family', async () => {
  const m = await import('../src/render/contentManifest.js');
  const reg = await import('../src/core/manifestRegistry.js');
  assert.deepEqual([...m.MANIFEST_TIERS], ['title', 'mode', 'sector', 'pack']);
  assert.ok(reg.manifestSourceKinds().length >= 8, 'at least eight sources are registered');
  // title tier is shell only (I18): the doors' previews and the Foundry hall have their own gates.
  assert.equal(m.manifestTierRows('title').length, 0);
  assert.equal(m.levelManifest({ tier: 'title' }).rows.length, 0);
  assert.equal(m.levelManifest({ tier: 'title' }).levelId, m.LEVEL_TITLE_SHELL);
  const rows = [];
  for (const kind of reg.manifestSourceKinds()) rows.push(...reg.manifestSourceRows(kind, { maxWave: 150, playerShipId: null }));
  for (const row of rows) {
    assert.ok(m.MANIFEST_TIERS.includes(row.tier), `${row.key} has tier ${row.tier}`);
    assert.ok(typeof row.level === 'string' && row.level !== '', `${row.key} names its level`);
    assert.ok(Array.isArray(row.files), `${row.key} carries files`);
  }
  // Every family a row names is either proven per id or an own lane: none is unaccounted for.
  const families = new Set(rows.filter((row) => row.id !== 'place_test_dock').map((row) => row.family));
  assert.deepEqual(m.manifestFamiliesWithoutFeeder({ entries: [...families].map((family) => ({ family })) }), []);
  for (const family of ['brood-body', 'sector-place', 'sector-field', 'sector-ambient', 'traffic-role', 'dock-preview']) {
    assert.ok(m.MANIFEST_OWN_LANE_FAMILIES.includes(family), `${family} is an own-lane family`);
    assert.ok(!m.MANIFEST_FAMILY_FEEDERS[family], `${family} has no feeder (nothing proves it per id)`);
  }
  // Brood crowd bodies are never enemy hulls.
  const hull = new Set(rows.filter((row) => row.family === 'enemy-hull').map((row) => row.id));
  for (const row of rows.filter((r) => r.family === 'brood-body')) assert.ok(!hull.has(row.id), `${row.id} is a body, not a hull`);
  // Each of the other three tiers exists, with its level naming scheme.
  for (const tier of ['mode', 'sector', 'pack']) assert.ok(rows.some((row) => row.tier === tier), `rows exist in tier ${tier}`);
  const levels = m.manifestLevelIds();
  for (const id of ['title:shell', 'mode:swarm', 'mode:adventure', 'sector:sector_helios_prime', 'adventure:pack:opening_hauler_raid', 'swarm:pack:iron_maw']) {
    assert.ok(levels.includes(id), `level ${id} exists`);
  }
  assert.ok(levels.some((id) => id.startsWith('swarm:arena:')));
});

test('sources are pure: the same context gives the same rows twice', async () => {
  const reg = await import('../src/core/manifestRegistry.js');
  for (const kind of reg.manifestSourceKinds()) {
    const fn = reg.manifestSourceFn(kind);
    const ctx = { maxWave: 30, playerShipId: 'ship_kestrel' };
    assert.deepEqual(fn(ctx), fn(ctx), `${kind} is deterministic`);
  }
});

test('need sets: four presets as data, every real quality preset maps explicitly, none drops a family', async () => {
  const m = await import('../src/render/contentManifest.js');
  const { QUALITY_PRESETS } = await import('../src/core/videoSettingsDefaults.js');
  assert.deepEqual(Object.keys(m.PRESET_NEED_SETS).sort(), ['high', 'low', 'medium', 'phone']);
  for (const preset of QUALITY_PRESETS) {
    const id = m.needSetIdForPreset(preset.id);
    assert.ok(m.PRESET_NEED_SETS[id], `preset ${preset.id} maps to a need set`);
  }
  // Explicit, so a new preset cannot silently fall back to medium.
  assert.deepEqual(QUALITY_PRESETS.map((p) => [p.id, m.needSetIdForPreset(p.id)]), QUALITY_PRESETS.map((p) => [p.id, {
    low: 'low', medium: 'medium', high: 'high', phone: 'phone', igpu60: 'medium', integrated: 'low',
  }[p.id]]), 'a preset id was added without a need-set mapping decision');
  assert.equal(m.needSetIdForPreset('not_a_preset'), 'medium');
  assert.equal(m.PRESET_NEED_SETS.phone.byteBudgetMB, 180);
  for (const set of Object.values(m.PRESET_NEED_SETS)) {
    assert.deepEqual([...set.dropFamilies], [], `${set.id} drops nothing (presets change the picture, never the content)`);
    assert.equal(set.lodCap, null);
    assert.deepEqual([...set.passes], [...m.MANIFEST_PASSES]);
  }
  const a = m.levelManifest({ tier: 'mode', levelId: 'mode:swarm', presetId: 'phone' });
  const b = m.levelManifest({ tier: 'mode', levelId: 'mode:swarm', presetId: 'low' });
  assert.deepEqual(a.rows.map((r) => r.key), b.rows.map((r) => r.key), 'same rows for every preset today');
});

test('contentManifestId: stable, order-free, sensitive to a row, and the same in another process', async () => {
  const m = await import('../src/render/contentManifest.js');
  const level = m.levelManifest({ tier: 'sector', levelId: 'sector:sector_helios_prime' });
  assert.equal(level.manifestId, m.levelManifest({ tier: 'sector', levelId: 'sector:sector_helios_prime' }).manifestId);
  assert.match(level.manifestId, /^adventure:sector:sector_helios_prime@[0-9a-f]{8}$/);
  assert.equal(m.contentManifestId({ ...level, rows: [...level.rows].reverse(), files: [...level.files].reverse() }), level.manifestId);
  const plus = { ...level, rows: [...level.rows, m.makeRow({ family: 'dock-preview', id: 'ship_extra', tier: 'sector', level: level.levelId })] };
  assert.notEqual(m.contentManifestId(plus), level.manifestId, 'one row more changes the id');
  const moreFiles = { ...level, files: [...level.files, 'places/extra.glb'] };
  assert.notEqual(m.contentManifestId(moreFiles), level.manifestId, 'one file more changes the id');
  const child = execFileSync(process.execPath, ['--input-type=module', '-e',
    "const m = await import('./src/render/contentManifest.js'); process.stdout.write(m.levelManifest({ tier: 'sector', levelId: 'sector:sector_helios_prime' }).manifestId);"],
  { cwd: ROOT, encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: '' } });
  assert.equal(child, level.manifestId, 'the id is the same across processes');
});

test('Helios level rows: per-level counts and the pack and dock rows are present', async () => {
  const m = await import('../src/render/contentManifest.js');
  const stack = m.levelStackFor({ mode: 'adventure', sectorId: 'sector_helios_prime' });
  assert.deepEqual(stack.map((l) => l.tier), ['mode', 'sector', 'pack']);
  const sector = stack[1];
  assert.ok(sector.rows.some((row) => row.family === 'sector-place' && row.id === 'place_station_trade_hub'));
  assert.ok(sector.rows.some((row) => row.family === 'sector-place' && row.id === 'place_gate_jump_ring'));
  assert.ok(sector.rows.some((row) => row.family === 'dock-preview' && row.id === 'ship_kestrel'));
  assert.ok(stack[2].rows.some((row) => row.family === 'enemy-hull' && row.id === 'mule_trader'));
  console.log(`# Helios stack rows: ${stack.map((l) => `${l.levelId}=${l.rows.length}/${l.files.length}files`).join(', ')}`);
  const swarm = m.levelStackFor({ mode: 'swarm', maxWave: 30 });
  console.log(`# Swarm 1-30 stack rows: ${swarm.map((l) => `${l.levelId}=${l.rows.length}`).join(', ')}`);
  assert.equal(swarm[0].levelId, 'mode:swarm');
  assert.ok(swarm[0].rows.filter((row) => row.family === 'brood-body').length >= 13);
});

// ---------------------------------------------------------------------------------------------
// BYTES (slow: parses the GLB packages from disk; skipped when SPACEFACE_SKIP_SLOW is set).
// ---------------------------------------------------------------------------------------------

const COMP_BYTES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const TYPE_COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };

/** Vertex and index bytes of every drawn mesh primitive (accessor count x components x width). */
function geometryBytes(outputDir) {
  const bytes = readFileSync(resolve(ROOT, outputDir, 'render.glb'));
  const jsonLength = bytes.readUInt32LE(12);
  const json = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString('utf8'));
  const seen = new Set();
  let total = 0;
  const add = (index) => {
    if (index === undefined || seen.has(index)) return;
    seen.add(index);
    const accessor = json.accessors[index];
    total += accessor.count * TYPE_COMPONENTS[accessor.type] * COMP_BYTES[accessor.componentType];
  };
  for (const node of json.nodes || []) {
    if (node.mesh === undefined || node.name === 'COLLISION_HULL' || (node.extras && node.extras.nonRender === true)) continue;
    for (const primitive of json.meshes[node.mesh].primitives || []) {
      for (const index of Object.values(primitive.attributes || {})) add(index);
      add(primitive.indices);
    }
  }
  return total;
}

/** GPU size of a set of GLB refs: unique textures (by hash) plus geometry, and the files on disk. */
const measureMemo = new Map();
function measureRefs({ measureAll, resolveSpec, pilotsBySource }, refs) {
  const memoKey = [...refs].sort().join('|');
  if (measureMemo.has(memoKey)) return measureMemo.get(memoKey);
  const result = measureRefsUncached({ measureAll, resolveSpec, pilotsBySource }, refs);
  measureMemo.set(memoKey, result);
  return result;
}
function measureRefsUncached({ measureAll, resolveSpec, pilotsBySource }, refs) {
  const urls = new Set();
  const unresolved = [];
  for (const ref of refs) {
    const spec = resolveSpec(ref);
    if (spec) urls.add(spec.url.toLowerCase());
    else unresolved.push(ref);
  }
  const pilots = [...urls].map((url) => pilotsBySource.get(url)).filter(Boolean);
  const rows = measureAll({ keys: new Set(pilots.map((pilot) => pilot.key)) });
  const images = new Map();
  for (const row of rows) for (const image of row.imageList) if (image.hash) images.set(image.hash, image.gpuBytes);
  const tex = [...images.values()].reduce((a, b) => a + b, 0);
  const file = rows.reduce((a, row) => a + row.fileBytes, 0);
  let geo = 0;
  for (const pilot of pilots) if (existsSync(resolve(ROOT, pilot.outputDir, 'render.glb'))) geo += geometryBytes(pilot.outputDir);
  const MB = (n) => Number((n / 1048576).toFixed(2));
  return { files: refs.length, packages: rows.length, unresolved, texMB: MB(tex), geoMB: MB(geo), vramMB: MB(tex + geo), fileMB: MB(file) };
}

/** Frozen oracle of the pre-manifest static sector cast (gate ring, stations, ambient traffic and pool). */
function oracleStaticCastRefs(sector, m, data) {
  const refs = new Set();
  const norm = (ref) => data.everyday[ref] || data.wreck[ref] || data.byDef[ref] || data.byHostile[ref] || data.byRole[ref] || ref;
  if ((sector.gates || []).length > 0) refs.add(norm('place_gate_jump_ring'));
  for (const station of sector.stations || []) refs.add(norm(station.placeId || (station.type ? `place_station_${station.type}` : '')));
  if ((Number(sector.trafficPerMin) || 0) > 0) {
    for (const id of ['ship_wasp', 'ship_kestrel', 'ship_mule', 'ship_pelican', 'ship_drifter', 'ship_hornet', 'ship_hawser']) refs.add(data.byDef[id]);
    for (const file of Object.values(data.byRole)) if (typeof file === 'string') refs.add(file);
  }
  if ((Number(sector.enemyDensity) || 0) > 0) {
    for (const enemy of data.enemies) {
      const defId = enemy.shipDefId || enemy.shipId || enemy.defId;
      if (defId && data.shipIds.has(defId) && data.byDef[defId]) refs.add(data.byDef[defId]);
    }
  }
  refs.delete(undefined);
  refs.delete('');
  return [...refs].filter((ref) => !/^(alien_growth_|machine_)/.test(ref));
}

const SLOW = { timeout: 180000, skip: process.env.SPACEFACE_SKIP_SLOW ? 'SPACEFACE_SKIP_SLOW is set' : false };

test('bytes: per-need-set table, manifest totals cover the old static cast, and every preset fits its budget', SLOW, async () => {
  const m = await import('../src/render/contentManifest.js');
  const { measureAll } = await import('../scripts/engine/asset-cost.mjs');
  const { resolveSectorCastItemLoadSpec } = await import('../src/render/sectorArchetypeBank.js');
  const { SECTORS } = await import('../src/data/sectors.js');
  const { SHIPS } = await import('../src/data/ships.js');
  const { ENEMY_TYPES } = await import('../src/data/enemies.js');
  const ident = await import('../src/data/wholeShipVisualIdentity.js');
  const dress = await import('../src/data/everydaySpaceKitDressing.js');
  const wreck = await import('../src/data/wreckAftermathDressing.js');
  const pilots = JSON.parse(readFileSync(resolve(ROOT, 'assets/ships/render-packages/pilots.json'), 'utf8')).pilots;
  const pilotsBySource = new Map(pilots.map((p) => [String(p.sourceUrl).replace(/\\/g, '/').toLowerCase(), p]));
  const ctx = { measureAll, resolveSpec: resolveSectorCastItemLoadSpec, pilotsBySource };
  const data = {
    everyday: dress.EVERYDAY_SPACE_KIT_PLACE_FILE_BY_ID, wreck: wreck.WRECK_AFTERMATH_PLACE_FILE_BY_ID,
    byDef: ident.WHOLE_SHIP_FILE_BY_DEF_ID, byHostile: ident.WHOLE_SHIP_FILE_BY_HOSTILE_ID, byRole: ident.WHOLE_SHIP_FILE_BY_TRAFFIC_ROLE,
    enemies: ENEMY_TYPES, shipIds: new Set(SHIPS.map((s) => s.id)),
  };
  const stackFiles = (stack) => [...new Set(stack.flatMap((level) => [...level.files]))];
  const table = [];

  // Census: the static cast of the old per-sector catalogue, measured; every item must be a manifest file.
  const census = {};
  for (const id of ['sector_helios_prime', 'sector_pallas_drift']) {
    const sector = SECTORS.find((row) => row.id === id);
    const refs = oracleStaticCastRefs(sector, m, data);
    census[id] = measureRefs(ctx, refs);
    const have = new Set(stackFiles(m.levelStackFor({ mode: 'adventure', sectorId: id })).map((f) => f.toLowerCase()));
    assert.deepEqual(refs.filter((ref) => !have.has(ref.toLowerCase())), [], `${id}: the manifest rows name every census file`);
  }
  console.log('# census (old static sector cast):', JSON.stringify(census));

  let peak = { id: null, vramMB: 0 };
  const totals = {};
  for (const presetId of Object.keys(m.PRESET_NEED_SETS)) {
    const swarmStack = m.levelStackFor({ mode: 'swarm', presetId, maxWave: 30 });
    const swarm = measureRefs(ctx, stackFiles(swarmStack));
    const helios = measureRefs(ctx, stackFiles(m.levelStackFor({ mode: 'adventure', sectorId: 'sector_helios_prime', presetId })));
    let worst = { id: null, vramMB: 0 };
    let worstMeasure = null;
    for (const sector of SECTORS) {
      const measured = measureRefs(ctx, stackFiles(m.levelStackFor({ mode: 'adventure', sectorId: sector.id, presetId })));
      if (measured.vramMB > worst.vramMB) { worst = { id: sector.id, vramMB: measured.vramMB }; worstMeasure = measured; }
    }
    totals[presetId] = { swarm, helios, peak: worstMeasure, peakId: worst.id };
    if (presetId === 'medium') peak = worst;
    for (const [name, row] of [['swarm 1-30', swarm], ['helios', helios], [`peak ${worst.id}`, worstMeasure]]) {
      table.push(`${presetId.padEnd(7)}${name.padEnd(30)} files ${String(row.files).padStart(3)}  pkgs ${String(row.packages).padStart(3)}  geometry ${String(row.geoMB).padStart(6)}  texture ${String(row.texMB).padStart(6)}  vram ${String(row.vramMB).padStart(6)}  file ${String(row.fileMB).padStart(6)} MB`);
      assert.deepEqual(row.unresolved, [], `${presetId} ${name}: every manifest file resolves to a package`);
      assert.ok(row.vramMB <= m.PRESET_NEED_SETS[presetId].byteBudgetMB, `${presetId} ${name} (${row.vramMB} MB) fits its ${m.PRESET_NEED_SETS[presetId].byteBudgetMB} MB budget`);
    }
  }
  console.log(`# per need set:\n${table.join('\n')}`);

  // (a) the manifest total covers the census total.
  assert.ok(totals.medium.helios.vramMB >= census.sector_helios_prime.vramMB, 'Helios rows cover the Helios census');
  assert.ok(totals.medium.peak.vramMB >= census.sector_pallas_drift.vramMB, 'the peak sector covers the Pallas census');
  // (d) pinned. A deliberate row or asset change moves one of these on purpose (2 percent band).
  const near = (actual, pinned, label) => assert.ok(Math.abs(actual - pinned) <= pinned * 0.02,
    `${label}: ${actual} MB moved off the pinned ${pinned} MB (a row or an asset changed; re-pin on purpose)`);
  near(totals.medium.swarm.vramMB, PINNED.swarm, 'Swarm 1-30 manifest vram');
  near(totals.medium.helios.vramMB, PINNED.helios, 'Helios manifest vram');
  near(totals.medium.peak.vramMB, PINNED.peak, `peak sector (${peak.id}) manifest vram`);
  near(census.sector_helios_prime.vramMB, PINNED.censusHelios, 'Helios static census vram');
  near(census.sector_pallas_drift.vramMB, PINNED.censusPallas, 'Pallas static census vram');
  assert.equal(peak.id, PINNED.peakId, 'the peak sector moved');
});
