// The sector loader's `bodies` step: once a sector's files settled, the cooked level tables are read and
// the renderer appends the level's archetypes; the load is not finished until that is done, a second
// prefetch repeats nothing, and leaving the sector releases its keys.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSectorArchetypeBank, summarizeLevelTable, createCookedTableReader } from '../src/render/sectorArchetypeBank.js';

const CERES = 'sector_ceres_belt';
const TABLE = {
  levelId: `manifest:${CERES}`,
  records: {
    'enemy-hull|reaver_pirate|ship_drifter|pirate_swoop': { budget: 64, family: 'enemy-hull', id: 'reaver_pirate' },
    'enemy-wreck|reaver_pirate': { budget: 64, family: 'enemy-wreck', id: 'reaver_pirate' },
    'debris-rock|ast_ice': { budget: 64, family: 'debris-rock', id: 'ast_ice' },
  },
};

function setup() {
  const reads = [];
  const hooks = [];
  const bank = createSectorArchetypeBank({
    stackFor: ({ sectorId, mode }) => [
      { tier: 'mode', manifestId: 'mode:adventure', files: [], rows: [] },
      ...(mode === 'adventure' && sectorId ? [{ tier: 'sector', manifestId: `manifest:${sectorId}`, files: ['wholeships/a.glb'], rows: [] }] : []),
    ],
    readLevelTable: async (levelId) => { reads.push(levelId); return levelId === `manifest:${CERES}` ? TABLE : null; },
    makeBodiesResident: async (request) => { hooks.push(request); await new Promise((r) => setTimeout(r, 5)); return { ok: true, added: request.levels.reduce((n, l) => n + l.keys.length, 0) }; },
    getPresetId: () => 'medium',
    warn: () => {},
  });
  return { bank, reads, hooks, loadItem: async () => ({}) };
}

test('a table summary names its keys, families and ids per family', () => {
  const summary = summarizeLevelTable('level', TABLE);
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
  assert.deepEqual(reads, [`manifest:${CERES}`]);
  assert.equal(hooks.length, 1);
  assert.equal(hooks[0].sectorId, CERES);
  assert.equal(hooks[0].levels[0].keys.length, 3);
  assert.equal(outcome.bodies.keys, 3);
  assert.equal(bank.isSectorLoaded(CERES), true);
  assert.equal(bank.levelKeys(CERES).length, 3);
});

test('the tunnel load joins the prefetch and repeats nothing; leaving the sector releases its keys', async () => {
  const { bank, reads, hooks, loadItem } = setup();
  await bank.prefetchSector(CERES, { owner: 'charge', loadItem }).ready;
  await bank.loadSector(CERES, { owner: 'charge', loadItem }).ready;
  assert.equal(hooks.length, 1, 'one append per arrival');
  assert.equal(reads.length, 1);
  bank.releaseSector(CERES, { owner: 'charge' });
  assert.equal(bank.levelKeys(CERES).length, 0, 'the bank forgets the level once no owner holds the sector');
});

test('a charge folded into the arrival never leaves the sector unowned (keys stay)', async () => {
  const { bank, hooks, loadItem } = setup();
  await bank.prefetchSector(CERES, { owner: 'charge', loadItem }).ready;
  bank.beginArrival(CERES, 1, {});
  assert.equal(bank.levelKeys(CERES).length, 3);
  await bank.loadSector(CERES, { owner: 'arrival', loadItem }).ready;
  assert.equal(hooks.length, 1);
});

test('a missing table or a failing renderer step never holds the load open', async () => {
  const bank = createSectorArchetypeBank({
    stackFor: ({ sectorId }) => [{ tier: 'sector', manifestId: `manifest:${sectorId}`, files: [], rows: [] }],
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
