// F11-CONTENT-PACK — the build-time content check (scripts/content/check.mjs) passes the real
// weapons/enemies/sectors tables, fails every seeded bad fixture with the rule's own message,
// and exits the way the gate step reads it. Fixtures: one per rule kind per table under
// test/fixtures/content-bad/ (missing required, wrong type, out of range, unknown id reference).
// FH1-BOSS-SCHEMA added the fourth kind, boss: the capital-boss encounter table, its schema,
// and the cross-field rules; its bad fixtures are cloned shipped rows, broken one field at a
// time, one per new rule.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { validateRows } from '../scripts/content/check.mjs';
import { CAPITAL_BOSS_ENCOUNTERS } from '../src/data/encounters/capital-boss.js';
import { STATUS_DEFS, WING_COMPOSITION_GRAMMAR, TWIST_CLAUSES } from '../src/data/combatDefs.js';
import { ENEMY_TYPES } from '../src/data/enemies.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..');
const CHECK_SCRIPT = join(REPO, 'scripts', 'content', 'check.mjs');
const FIXTURE_DIR = join(HERE, 'fixtures', 'content-bad');

// [file, kind, rule keyword, expected field path, required-property name (for `required`)]
const FIXTURES = [
  ['weapon-missing-required.json', 'weapon', 'required', '(row)', 'damageType'],
  ['weapon-wrong-type.json', 'weapon', 'type', '/tier', null],
  ['weapon-out-of-range.json', 'weapon', 'minimum', '/dmg', null],
  ['weapon-unknown-ref.json', 'weapon', 'enum', '/requiresTech', null],
  ['enemy-missing-required.json', 'enemy', 'required', '(row)', 'hull'],
  ['enemy-wrong-type.json', 'enemy', 'type', '/weapons', null],
  ['enemy-out-of-range.json', 'enemy', 'maximum', '/loot/drops/0/chance', null],
  ['enemy-unknown-ref.json', 'enemy', 'enum', '/weapons/0/id', null],
  ['sector-missing-required.json', 'sector', 'required', '(row)', 'security'],
  ['sector-wrong-type.json', 'sector', 'type', '/tier', null],
  ['sector-out-of-range.json', 'sector', 'maximum', '/security', null],
  ['sector-unknown-ref.json', 'sector', 'enum', '/neighbors/0', null],
];

test('the real tables pass their schemas', async () => {
  for (const [kind, rows] of [
    ['weapon', (await import('../src/data/weapons.js')).WEAPONS],
    ['enemy', (await import('../src/data/enemies.js')).ENEMY_TYPES],
    ['sector', (await import('../src/data/sectors.js')).SECTORS],
  ]) {
    const errors = await validateRows(kind, rows);
    assert.deepEqual(errors, [], `${kind}: real data must pass (${errors.slice(0, 5).map(formatError).join('; ')})`);
  }
});

for (const [file, kind, keyword, path, missingProperty] of FIXTURES) {
  test(`fixture ${file} fails with the ${keyword} rule for ${path}`, async () => {
    const row = JSON.parse(readFileSync(join(FIXTURE_DIR, file), 'utf8'));
    const errors = await validateRows(kind, [row]);
    assert.ok(errors.length > 0, 'the seeded bad row must fail validation');
    const hit = errors.find((e) =>
      e.keyword === keyword
      && e.path === path
      && (missingProperty == null || (e.params && e.params.missingProperty === missingProperty)));
    assert.ok(hit, `expected a ${keyword} error at ${path}${missingProperty ? ` for "${missingProperty}"` : ''}`
      + `, got: ${errors.map(formatError).join('; ')}`);
  });
}

for (const [file, kind, , path, missingProperty] of FIXTURES) {
  test(`CLI --fixture ${file} exits 1 and prints the file/row/path message`, () => {
    const dataFile = { weapon: 'src/data/weapons.js', enemy: 'src/data/enemies.js', sector: 'src/data/sectors.js' }[kind];
    const pathText = path === '(row)' ? `must have required property '${missingProperty}'` : `${path}:`;
    let stdout = '';
    let threw = false;
    try {
      stdout = execFileSync(process.execPath, [CHECK_SCRIPT, `--kind=${kind}`, `--fixture=${join(FIXTURE_DIR, file)}`], { encoding: 'utf8' });
    } catch (err) {
      threw = true;
      stdout = String(err.stdout || '');
    }
    assert.ok(threw, 'the fixture run must exit non-zero');
    assert.ok(stdout.includes(dataFile), `must name the data file, got: ${stdout}`);
    assert.ok(stdout.includes('fixture_'), `must name the row id, got: ${stdout}`);
    assert.ok(stdout.includes(pathText), `must state the field path (${pathText}), got: ${stdout}`);
  });
}

test('a weapon attackTrait that is not a module id fails', async () => {
  const { WEAPONS } = await import('../src/data/weapons.js');
  const base = WEAPONS.find((w) => Array.isArray(w.attackTraits) && w.attackTraits.length);
  const bad = { ...base, id: 'wpn_fixture_bad_trait', attackTraits: ['mod_not_a_module'] };
  const errors = await validateRows('weapon', [bad]);
  assert.ok(
    errors.some((e) => e.keyword === 'enum' && e.path === '/attackTraits/0'),
    `an unknown attackTrait must fail, got: ${errors.map(formatError).join('; ')}`,
  );
});

// --- FH1-BOSS-SCHEMA: the boss kind and its new rules -------------------------

// The vocabulary the shipped rows are checked against — the same catalogs the production
// consumers resolve against.
const BOSS_VOCABULARY = Object.freeze({
  statusIds: new Set(STATUS_DEFS.map((d) => d.id)),
  grammarIds: new Set(WING_COMPOSITION_GRAMMAR.map((g) => g.id)),
  twistIds: new Set(Object.keys(TWIST_CLAUSES)),
  enemyIds: new Set(ENEMY_TYPES.map((e) => e.id)),
});
const hardErrors = (errors) => errors.filter((e) => e.severity !== 'warning');
// A shipped row, cloned and broken one field at a time — the boss table's bad fixtures.
const bossFixture = (mutate) => {
  const row = structuredClone(CAPITAL_BOSS_ENCOUNTERS.capital_boss_tollman);
  mutate(row);
  return row;
};

test('the real boss table passes the schema and rules; the only warnings are the missing finish rules', async () => {
  const rows = Object.values(CAPITAL_BOSS_ENCOUNTERS);
  const errors = await validateRows('boss', rows, BOSS_VOCABULARY);
  assert.deepEqual(hardErrors(errors), [],
    `the shipped bosses must pass, got: ${errors.map((e) => `${e.rowId} ${e.path}: ${e.message}`).join('; ')}`);
  // The fight finish rule (last-act stall threshold) rides as a warning naming the bosses
  // that lack it — every boss except the Iron Maw, which carries the threshold.
  const warned = errors.filter((e) => e.severity === 'warning').map((e) => e.rowId);
  assert.deepEqual(warned, rows.map((r) => r.id).filter((id) => id !== 'capital_boss_hulk'),
    'every boss except the Iron Maw warns the fight finish rule, by name');
});

test('a boss beat with no cue id fails with the cue rule', async () => {
  const bad = bossFixture((row) => { delete row.score.beats[0].cue; });
  const errors = hardErrors(await validateRows('boss', [bad], BOSS_VOCABULARY));
  assert.ok(
    errors.some((e) => /beat names a cue id/.test(e.message) && e.path === `/score/beats/${bad.score.beats[0].id}`),
    `expected the cue rule on the beat, got: ${errors.map((e) => `${e.path}: ${e.message}`).join('; ')}`,
  );
});

test('a boss telegraph below the 0.6 s floor fails with the telegraph-floor rule', async () => {
  const bad = bossFixture((row) => { row.score.beats[0].tellTicks = row.score.beats[0].trackTicks + 20; });
  const errors = hardErrors(await validateRows('boss', [bad], BOSS_VOCABULARY));
  assert.ok(
    errors.some((e) => /telegraph of at least 36 ticks/.test(e.message)),
    `expected the 36-tick telegraph floor, got: ${errors.map((e) => e.message).join('; ')}`,
  );
});

test('a boss act with no exit fails with the act-exit rule', async () => {
  const bad = bossFixture((row) => {
    const act = row.score.acts[1];
    act.enter.hullAtMost = row.score.acts[0].enter.hullAtMost; // not below the prior act
    delete act.enter.stalledTicksAtLeast; // and no stall way out either
  });
  const errors = hardErrors(await validateRows('boss', [bad], BOSS_VOCABULARY));
  assert.ok(
    errors.some((e) => /act exit/.test(e.message) && e.path === `/score/acts/${bad.score.acts[1].id}`),
    `expected the act-exit rule on the act, got: ${errors.map((e) => `${e.path}: ${e.message}`).join('; ')}`,
  );
});

test('a boss whose last act has no stall threshold warns the fight finish rule, and a fixed row stops warning', async () => {
  const shipped = await validateRows('boss', [CAPITAL_BOSS_ENCOUNTERS.capital_boss_tollman], BOSS_VOCABULARY);
  const finish = shipped.filter((e) => /fight finish rule/.test(e.message));
  assert.equal(finish.length, 1, 'the shipped row carries exactly the finish-rule warning');
  assert.equal(finish[0].severity, 'warning', 'the finish rule is a warning, never a hard error');
  assert.equal(finish[0].rowId, 'capital_boss_tollman');
  const fixed = bossFixture((row) => { row.score.acts[2].enter.stalledTicksAtLeast = 30 * 60; });
  const errors = await validateRows('boss', [fixed], BOSS_VOCABULARY);
  assert.equal(errors.filter((e) => /fight finish rule/.test(e.message)).length, 0,
    'a last-act stall threshold finishes the fight');
});

test('CLI over the real tables exits 0', () => {
  const stdout = execFileSync(process.execPath, [CHECK_SCRIPT], { encoding: 'utf8' });
  assert.match(stdout, /all kinds valid/);
});

function formatError(e) {
  return `${e.rowId} ${e.path}: ${e.message}`;
}
