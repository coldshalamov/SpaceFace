// The sector loader's `bodies` step: once a sector's files settled, the cooked level tables are read and
// the renderer appends the level's archetypes; the load is not finished until that is done, a second
// prefetch repeats nothing, and leaving the sector releases its keys.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createSectorArchetypeBank, summarizeLevelTable, createCookedTableReader } from '../src/render/sectorArchetypeBank.js';

const CERES = 'sector_ceres_belt';
// Production-shaped data: the real default stackFor (contentManifest.js) and the real cooked files.
const ROOT = new URL('../', import.meta.url);
const fetchJson = async (path) => JSON.parse(await readFile(new URL(path, ROOT), 'utf8'));
const TABLE = await createCookedTableReader({ fetchJson })(`sector:${CERES}`);
const TABLE_KEYS = summarizeLevelTable('x', TABLE).keys.length;

function setup(extra = {}) {
  const reads = [];
  const hooks = [];
  const realReader = createCookedTableReader({ fetchJson });
  const bank = createSectorArchetypeBank({
    readLevelTable: async (levelId) => { reads.push(levelId); return realReader(levelId); },
    makeBodiesResident: async (request) => { hooks.push(request); await new Promise((r) => setTimeout(r, 5)); return { ok: true, added: request.levels.reduce((n, l) => n + l.keys.length, 0) }; },
    getPresetId: () => 'medium',
    warn: () => {},
    ...extra,
  });
  return { bank, reads, hooks, loadItem: async () => ({}) };
}

test('the real stack names levels the cooked index knows: Adventure opening sector and a Swarm arena reach the renderer', async () => {
  for (const [sid, loadOptions, wanted] of [
    ['sector_helios_prime', {}, 'sector:sector_helios_prime'],
    ['lagrange_crucible', { isSurvival: true, arenaId: 'lagrange_crucible' }, 'swarm:arena:lagrange_crucible'],
  ]) {
    const { bank, hooks, loadItem } = setup();
    await bank.prefetchSector(sid, { owner: 'charge', loadItem, ...loadOptions }).ready;
    assert.equal(hooks.length, 1, `${sid}: one append`);
    assert.ok(hooks[0].levels.length >= 1, `${sid}: at least one cooked level handed to makeBodiesResident`);
    assert.ok(hooks[0].levels.some((l) => l.levelId === wanted), `${sid}: the sector level ${wanted} is among them`);
    assert.ok(hooks[0].levels.every((l) => l.keys.length > 0));
  }
});

test('a table summary names its keys, families and ids per family', () => {
  const small = {
    records: {
      'enemy-hull|reaver_pirate|ship_drifter|pirate_swoop': { budget: 64, family: 'enemy-hull', id: 'reaver_pirate' },
      'enemy-wreck|reaver_pirate': { budget: 64, family: 'enemy-wreck', id: 'reaver_pirate' },
      'debris-rock|ast_ice': { budget: 64, family: 'debris-rock', id: 'ast_ice' },
    },
  };
  const summary = summarizeLevelTable('level', small);
  assert.equal(summary.keys.length, 3);
  assert.deepEqual([...summary.families].sort(), ['debris-rock', 'enemy-hull', 'enemy-wreck']);
  assert.deepEqual([...summary.idsByFamily.get('enemy-hull')], ['reaver_pirate']);
  assert.equal(summary.budget, 192);
});

test('the charge prefetch makes the level resident; the load is unfinished until the step is done', async () => {
  const { bank, reads, hooks, loadItem } = setup();
  const handle = bank.prefetchSector(CERES, { owner: 'charge', loadItem });
  assert.equal(bank.isSectorLoaded(CERES), false);
  const outcome = await handle.ready;
  assert.ok(reads.includes(`sector:${CERES}`));
  assert.equal(hooks.length, 1);
  assert.equal(hooks[0].sectorId, CERES);
  assert.equal(hooks[0].levels.find((l) => l.levelId === `sector:${CERES}`).keys.length, TABLE_KEYS);
  assert.ok(outcome.bodies.keys >= TABLE_KEYS);
  assert.equal(bank.isSectorLoaded(CERES), true);
  assert.ok(bank.levelKeys(CERES).length >= TABLE_KEYS);
});

test('the tunnel load joins the prefetch and repeats nothing; leaving the sector releases its keys', async () => {
  const { bank, reads, hooks, loadItem } = setup();
  await bank.prefetchSector(CERES, { owner: 'charge', loadItem }).ready;
  await bank.loadSector(CERES, { owner: 'charge', loadItem }).ready;
  assert.equal(hooks.length, 1, 'one append per arrival');
  assert.equal(new Set(reads).size, reads.length, 'each table read once');
  bank.releaseSector(CERES, { owner: 'charge' });
  assert.equal(bank.levelKeys(CERES).length, 0, 'the bank forgets the level once no owner holds the sector');
});

test('a charge folded into the arrival never leaves the sector unowned (keys stay)', async () => {
  const { bank, hooks, loadItem } = setup();
  await bank.prefetchSector(CERES, { owner: 'charge', loadItem }).ready;
  bank.beginArrival(CERES, 1, {});
  assert.ok(bank.levelKeys(CERES).length >= TABLE_KEYS);
  await bank.loadSector(CERES, { owner: 'arrival', loadItem }).ready;
  assert.equal(hooks.length, 1);
});

test('a missing table or a failing renderer step never holds the load open', async () => {
  const bank = createSectorArchetypeBank({
    stackFor: ({ sectorId }) => [{ tier: 'sector', levelId: `sector:${sectorId}`, manifestId: `adventure:sector:${sectorId}@0`, files: [], rows: [] }],
    readLevelTable: async () => null,
    makeBodiesResident: async () => { throw new Error('boom'); },
    warn: () => {},
  });
  await bank.prefetchSector(CERES, { owner: 'charge', loadItem: async () => ({}) }).ready;
  assert.equal(bank.isSectorLoaded(CERES), true);
});

test('the cooked table reader finds a level through the index and reads it once', async () => {
  const fetched = [];
  const read = createCookedTableReader({
    fetchJson: async (path) => {
      fetched.push(path);
      return path.endsWith('archetypes.index.json') ? { levels: [{ levelId: 'sector:x', file: 'archetypes.sector.x.json' }] } : { levelId: 'sector:x', records: {} };
    },
  });
  assert.equal((await read('sector:x')).levelId, 'sector:x');
  await read('sector:x');
  assert.equal(await read('sector:none'), null);
  assert.deepEqual(fetched, ['assets/cooked/archetypes.index.json', 'assets/cooked/archetypes.sector.x.json']);
});

test('with no crowd registry (the default launch) the bodies step is skipped: no table fetch, no append, nothing extra to await', async () => {
  const fetched = [];
  const hooks = [];
  const { bank, loadItem } = setup({
    bodiesAvailable: () => false,
    readLevelTable: createCookedTableReader({ fetchJson: async (path) => { fetched.push(path); return fetchJson(path); } }),
    makeBodiesResident: async (request) => { hooks.push(request); return { ok: true }; },
  });
  const outcome = await bank.prefetchSector(CERES, { owner: 'charge', loadItem }).ready;
  assert.deepEqual(fetched, [], 'no cooked file is fetched');
  assert.equal(hooks.length, 0);
  assert.equal(outcome.bodies, undefined);
  assert.equal(bank.isSectorLoaded(CERES), true, 'the run clears with the files');
});
