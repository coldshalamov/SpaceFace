// The staged Foundry hall drawn on GitHub: which views, what a fault does to the run, and the two page faults that no
// error would have named. No browser here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lookup, screens } from '../scripts/ci/evidence/catalog.mjs';
import { collect, recipe } from '../scripts/ci/evidence/collect.mjs';
import { describe, formatReport } from '../scripts/ci/evidence/report.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const sha = '4'.repeat(40);
const hall = screens.at(-1);

/** One collected screens group in which every UI screen passes and the hall does as told. */
async function gather(t, { report, skip = [], status = 0, now, screenDone }) {
  const out = mkdtempSync(join(tmpdir(), 'sf-hall-evidence-'));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  t.mock.method(console, 'error', () => {});
  const calls = [];
  const data = await collect({ lane: 'screens', out, sha, env: { GITHUB_RUN_ID: '33', GITHUB_RUN_ATTEMPT: '2' }, now, execute(args, lane, id, minutes) {
    calls.push({ id, minutes });
    if (id !== hall.id) { screenDone?.(); return { status: 1 }; }
    const dir = args.find(arg => arg.startsWith('--out=')).slice(6);
    for (const shot of hall.shots) if (!skip.includes(shot)) writeFileSync(join(dir, shot + '.png'), 'test');
    if (report) writeFileSync(join(dir, 'report.json'), JSON.stringify({ seconds: { ready: 90 }, problems: [], failedBodies: [], ...report }));
    return { status };
  } });
  const shown = name => formatReport({ ...describe(lookup(name), { dir: out, run: 33, runAttempt: 2, runSha: sha }), local: { relation: 'unknown' } });
  return { entry: data.entries.at(-1), calls, shown };
}

test('the hall comes last, asks for real views, and stops itself before the collector would', async t => {
  assert.equal(hall.id, 'hall');
  const known = execFileSync(process.execPath, [join(ROOT, 'scripts/foundry-bench.mjs'), '--list'], { encoding: 'utf8' }).trim().split(/\r?\n/);
  for (const view of hall.views) assert.ok(known.includes(view), view);
  assert.deepEqual(recipe('screens', hall, 'here'), ['scripts/foundry-bench.mjs', '--view=' + hall.views.join(','), '--png', '--minutes=11', '--out=here']);
  const { entry, calls, shown } = await gather(t, { report: {} });
  assert.equal(entry.status, 'pass');
  assert.deepEqual(calls.at(-1), { id: 'hall', minutes: hall.minutes + 1 });
  assert.match(shown('fuel-live'), /hall\/fuel-live\.png/);
  assert.doesNotMatch(shown('fuel-live'), /train-out/);
});

test('faults in a complete set stay visible, and missing pictures fail with the ones that arrived kept', async t => {
  const flawed = await gather(t, { status: 1, report: { problems: ['not served: assets/x.webp 404'], failedBodies: ['a crate'] } });
  assert.equal(flawed.entry.status, 'flawed');
  assert.match(flawed.shown('hall'), new RegExp(`hall · flawed · 1 page problems, 1 missing models · ${hall.shots.length} pictures\\n {2}What went wrong: hall/report\\.json`));
  const partial = await gather(t, { status: 1, skip: ['dead-door-near'], report: { problems: ['not done in 11 minutes, stopped'] } });
  assert.equal(partial.entry.status, 'fail');
  assert.deepEqual(partial.entry.missing, ['dead-door-near.png']);
  assert.equal(partial.entry.pictures.length, hall.shots.length - 1);
  assert.equal((await gather(t, {})).entry.status, 'flawed', 'pictures without a report are not a clean pass');
});

test('slow screens before it use up its turn, never the other way round', async t => {
  let clock = 0;
  // Spend thirteen minutes across all UI jobs, not on each clock read.
  const { entry, calls } = await gather(t, { report: {}, now: () => clock,
    screenDone: () => { clock += 13 * 60_000 / (screens.length - 1); } });
  assert.equal(entry.status, 'fail');
  assert.match(entry.problem, /not started/);
  assert.deepEqual(calls.map(c => c.id), screens.slice(0, -1).map(s => s.id));
});

// Without its line in the map a bare name stops the whole page. Without the base the hall's pictures and models are looked
// for under /tools/, and it quietly draws a bare floor and stand-ins.
for (const bench of ['foundry-bench', 'hold-bench']) test(`${bench} can find every module it imports and looks for assets where the game does`, () => {
  const html = readFileSync(join(ROOT, `tools/${bench}.html`), 'utf8');
  assert.match(html, /<base href="\/">[\s\S]*<script type="importmap">/);
  const map = Object.keys(JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports);
  const todo = [join(ROOT, `tools/${bench}.js`)], seen = new Set(todo), lost = [];
  while (todo.length) {
    const file = todo.pop();
    if (!/\.m?js$/.test(file)) continue;
    for (const [, name] of readFileSync(file, 'utf8').matchAll(/^\s*(?:import|export)\s*(?:[\w*{}\s,$]+?\s*from\s*)?['"]([^'"\n]+)['"]/gm)) {
      if (!name.startsWith('.')) { if (!map.some(key => key === name || (key.endsWith('/') && name.startsWith(key)))) lost.push(`${name} in ${file}`); continue; }
      const next = resolve(dirname(file), name);
      if (!seen.has(next)) { seen.add(next); todo.push(next); }
    }
  }
  assert.ok(seen.size > 500, 'walked the page and the renderer behind it');
  assert.deepEqual(lost, []);
});
