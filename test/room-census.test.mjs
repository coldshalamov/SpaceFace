// GATE-ROOM-CENSUS — the Foundry's program/material ceiling only comes down.
// The bite cases run on fabricated censuses (fast, exact); the last case builds
// the real round-6 Foundry and holds it to design/program/engine/room-budget.json.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  checkAgainstBudget,
  formatCensusReport,
  loweredBudget,
  writeBudgetFile,
} from '../scripts/engine/room-census.mjs';

function fakeCensus({ world = [], all = [], materials = [] } = {}) {
  return {
    programKeysWorld: world,
    programKeysAll: all.length ? all : world,
    materialKeys: materials.map(row => row.key),
    materials: materials.map(row => ({
      group: 'hall', type: 'MeshStandardMaterial', name: '', transparent: false,
      copies: 1, example: 'foundry:fake', ...row,
    })),
    programs: [...world].map(key => ({ key, groups: ['hall'], name: 'fake', example: 'foundry:fake' })),
    totals: { worldPrograms: world.length, allPrograms: (all.length ? all : world).length, opaqueMaterials: materials.length },
    cannotSee: ['test blindness'],
  };
}

test('above the recorded number fails and names the new hall material and the way out', () => {
  const known = [{ key: 'hall|MeshLambertMaterial||a' }, { key: 'hall|MeshLambertMaterial||b' }];
  const synthetic = {
    key: 'hall|MeshStandardMaterial|SyntheticHallMat|synthetic-hook',
    type: 'MeshStandardMaterial', example: 'foundry:Synthetic Hall Mat',
  };
  const census = fakeCensus({ materials: [...known, synthetic] });
  const budget = { opaqueMaterials: { now: 2, goal: 24, keys: known.map(row => row.key) } };
  const check = checkAgainstBudget(census, budget);
  assert.equal(check.ok, false);
  const text = check.failures.join('\n');
  assert.match(text, /opaqueMaterials is 3, above the recorded 2/);
  assert.ok(text.includes(synthetic.key), 'the failure names the made-up hall material');
  assert.ok(text.includes('foundry:Synthetic Hall Mat'), 'the failure names where it was first seen');
  assert.ok(text.includes('Reuse a material that is already in the room, or pack it into an atlas. The number is never raised.'));
});

test('below the recorded number passes and prints the lowering notice', () => {
  const census = fakeCensus({ materials: [{ key: 'hall|MeshLambertMaterial||a' }] });
  const budget = { opaqueMaterials: { now: 5, goal: 24, keys: ['a', 'b', 'c', 'd', 'e'] } };
  const check = checkAgainstBudget(census, budget);
  assert.equal(check.ok, true);
  assert.deepEqual(check.failures, []);
  assert.equal(check.notices.length, 1);
  assert.match(check.notices[0], /opaqueMaterials dropped to 1 \(recorded 5\)/);
  assert.match(check.notices[0], /--write to lower it/);
});

test('a new program above the number fails by its key and family', () => {
  const census = fakeCensus({ world: ['a'.repeat(64), 'b'.repeat(64)] });
  census.programs = [
    { key: 'a'.repeat(64), groups: ['hulls'], name: 'body', example: 'crowd:hull:0' },
    { key: 'b'.repeat(64), groups: ['hall'], name: 'lambert', example: 'foundry:Floor' },
  ];
  const budget = {
    worldPrograms: { now: 1, goal: 16, keys: ['a'.repeat(64)] },
    allPrograms: { now: 1, goal: 24, keys: ['a'.repeat(64)] },
  };
  const check = checkAgainstBudget(census, budget);
  assert.equal(check.ok, false);
  const text = check.failures.join('\n');
  assert.match(text, /worldPrograms is 2, above the recorded 1/);
  assert.ok(text.includes('b'.repeat(12)), 'the failure names the new program');
  assert.ok(text.includes('lambert'));
});

test('--write lowers a number on a temp copy and refuses to raise one', () => {
  const dir = mkdtempSync(join(tmpdir(), 'room-census-'));
  try {
    const path = join(dir, 'room-budget.json');
    writeFileSync(path, JSON.stringify({
      foundry: {
        worldPrograms: { now: 5, goal: 16, keys: ['a', 'b', 'c', 'd', 'e'] },
        allPrograms: { now: 5, goal: 24, keys: ['a', 'b', 'c', 'd', 'e'] },
        opaqueMaterials: { now: 5, goal: 24, keys: ['a', 'b', 'c', 'd', 'e'] },
      },
    }));

    const smaller = fakeCensus({ world: ['a', 'b', 'c'], materials: [{ key: 'a' }, { key: 'b' }] });
    const lowered = writeBudgetFile(path, smaller);
    assert.equal(lowered.written, true);
    const after = JSON.parse(readFileSync(path, 'utf8'));
    assert.equal(after.foundry.worldPrograms.now, 3);
    assert.equal(after.foundry.opaqueMaterials.now, 2);

    const bigger = fakeCensus({
      world: ['a', 'b', 'c', 'd'],
      materials: [{ key: 'a' }, { key: 'b' }, { key: 'c' }],
    });
    const refusedWrite = writeBudgetFile(path, bigger);
    assert.equal(refusedWrite.written, false);
    assert.deepEqual(refusedWrite.refused, ['worldPrograms', 'allPrograms', 'opaqueMaterials']);
    const unchanged = JSON.parse(readFileSync(path, 'utf8'));
    assert.equal(unchanged.foundry.worldPrograms.now, 3, 'a refused write leaves the file untouched');
    assert.equal(unchanged.foundry.opaqueMaterials.now, 2);

    const dry = loweredBudget(unchanged.foundry, bigger);
    assert.deepEqual(dry.refused, ['worldPrograms', 'allPrograms', 'opaqueMaterials']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the report heads its costs and names what it cannot see', () => {
  const census = fakeCensus({ world: ['a'.repeat(64)], materials: [{ key: 'hall|MeshLambertMaterial||a' }] });
  const report = formatCensusReport(census);
  assert.match(report, /^loading cost — programs/m);
  assert.match(report, /^drawing cost — opaque materials/m);
  assert.match(report, /^totals: worldPrograms 1 \(goal 16\)/m);
  assert.match(report, /^cannot see: test blindness$/m);
});

test('the real round-6 Foundry census matches the recorded budget', async () => {
  const { buildFoundryCensus } = await import('../scripts/engine/room-census.mjs');
  const census = await buildFoundryCensus();
  const budget = JSON.parse(readFileSync(new URL('../design/program/engine/room-budget.json', import.meta.url), 'utf8'));
  const foundry = budget.foundry;
  assert.ok(foundry, 'room-budget.json records the foundry');
  for (const name of ['worldPrograms', 'allPrograms', 'opaqueMaterials']) {
    assert.equal(census.totals[name], foundry[name].now,
      `${name}: census ${census.totals[name]} vs recorded ${foundry[name].now} — run --write to lower, never raise`);
    assert.equal(census.totals[name], foundry[name].keys.length, `${name} keys match its recorded number`);
  }
  // Keep all three round-six hulls under the budget, independent of launch order.
  assert.deepEqual([...census.enemyIds].sort(), ['bruiser_brawler', 'choir_zealot', 'wasp_swarmer']);
  for (const group of ['hall', 'hulls', 'pilot', 'rocks']) {
    assert.ok(census.groups[group].scenarios > 0, `${group} contributed scenarios`);
    assert.ok(census.groups[group].programs > 0, `${group} contributed programs`);
  }
  const check = checkAgainstBudget(census, foundry);
  assert.equal(check.ok, true, check.failures.join('\n'));
  assert.deepEqual(check.notices, []);
});
