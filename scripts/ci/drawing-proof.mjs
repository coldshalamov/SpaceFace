#!/usr/bin/env node
// DRAWING PROOF: does a drawing change alter the look, or cost more? Run on one GitHub runner by
// .github/workflows/drawing-proof.yml, from two commit ids:
//   record the stills on "before" -> check "before" against itself (noise control) -> check "after"
//   against them; fly both title doors on each; print what each side cost.
// Red: the picture changed, a still costs more draw calls, shader programs or textures, or "after" no
// longer draws or boots. A still "before" cannot repeat is "too noisy to judge", never a regression. Anything the run
// could not settle (noise, a counter that did not repeat, a moved simulation, a difference too small for the still
// tool to fail, a door that needed a second try, no time left) is NOT PROVEN.
// Title-to-flight seconds and request counts are printed and never judged: one run on a shared runner
// cannot tell a slow change from a slow machine.
// It switches the checkout it runs in, so it refuses to run anywhere but a GitHub runner. The workflow
// keeps a copy of this file, title-to-flight.mjs and world-stills.mjs outside the tree (--tools), so
// both commits are measured by the same ruler over their own renderer. Imports nothing local.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Rocks, ships, a station and a place; all early ticks, so little simulation is replayed on software graphics.
export const DEFAULT_STILLS = ['belt-rock-near', 'ships-read-hornet', 'yard-station', 'foundry-r1-t100'];
const COUNTERS = [['calls', 'draw calls'], ['programs', 'shader programs'], ['textures', 'textures']];
const DOORS = ['adventure', 'swarm'];
const BLANK_COLOURS = 64; // fewer in a sampled frame and there is nothing to compare
const BUDGET_MINUTES = 45; // under the workflow step's 50
const CHILD_MINUTES = 8; // one still or one door; both finish in a fraction of this when healthy

const LATE = 'ran out of time';
const HUNG = 'hung until it was stopped';
const drawn = (row) => !!row && !row.error;

/**
 * One still: the recording (r), the same commit checked against it (c), and the change checked against it (a).
 * The simulation digest never decides on its own; it only explains a difference that was actually seen.
 */
export function judgeStill(id, r, c, a) {
  const out = { id, verdict: 'same', why: [], worse: [], notes: [], before: r?.draw ?? null, after: a?.draw ?? null };
  const stop = (verdict, why) => ({ ...out, verdict, why: [why] });
  if (r?.timedOut || c?.timedOut || a?.timedOut) return stop('unjudged', LATE);
  if (!drawn(r)) return stop('unjudged', `"before" could not be drawn: ${r?.error || 'no result'}`);
  if (!drawn(c) || c.pct === undefined) return stop('noisy', `"before" could not be drawn and compared a second time: ${c?.error || 'no result'}`);
  if (c.simMoved) return stop('noisy', 'the simulation did not repeat on "before"');
  if (c.changed) return stop('noisy', `"before" differs from itself in ${c.pct.toFixed(3)}% of pixels`);
  if (!drawn(a) || a.pct === undefined) return { ...stop('worse', `"after" could not be drawn and compared: ${a?.error || 'no result'}`), worse: ['broken'] };
  if (r.colours < BLANK_COLOURS) return stop('unjudged', `the "before" picture is blank or nearly so (${r.colours} colours)`);
  const moved = a.simMoved || (c.sim === r.sim && a.sim !== r.sim);
  const worse = [], unrepeated = [];
  if (a.changed) {
    worse.push('look');
    out.why.push(`the picture changed (${a.pct.toFixed(3)}% of pixels)`);
  }
  for (const [key, name] of COUNTERS) {
    // Two "before" runs can differ by a little. A rise past that wobble is a rise; inside it, nothing is known.
    const was = r.draw[key], again = c.draw[key], now = a.draw[key];
    const high = Math.max(was, again), wobble = Math.abs(again - was);
    if (wobble) out.notes.push(`${name} wobbled on "before" (${was}, ${again})`);
    if (now > high + wobble) {
      if (!worse.includes('cost')) worse.push('cost');
      out.why.push(`${name} rose ${high} -> ${now}`);
    } else if (now > high) unrepeated.push(`${name} did not repeat on "before" (${was}, ${again}) and "after" is just above it (${now})`);
    else if (now < Math.min(was, again)) out.notes.push(`${name} fell ${was} -> ${now}`);
  }
  out.notes.push(...unrepeated);
  if (worse.length) {
    if (!moved) return { ...out, verdict: 'worse', worse };
    return stop('unjudged', `cannot compare: the simulation under this still changed (${out.why.join('; ')})`);
  }
  if (unrepeated.length) return stop('unjudged', `same picture, but ${unrepeated.join('; ')}`);
  // "changed" is the still tool's threshold (pixels moving more than 4 of 255, over 0.05% of the frame). A faint
  // tint or a small missing object passes under it, so anything beyond what "before" does to itself (and one
  // 8-bit step) is not called the same picture.
  if (a.max > Math.max(c.max ?? 0, 1) || a.pct > c.pct) {
    return stop('unjudged', `the picture differs by less than the still tool fails on (${a.pct.toFixed(3)}% of pixels, strongest ${a.max} of 255): compare the pictures`);
  }
  if (moved) out.notes.push('the simulation under this still changed; the picture and counters did not get worse');
  return out;
}

/** record/control/after are world-stills WS_REPORT rows; flights are title-to-flight reports. */
export function judge({ ids, record = [], control = [], after = [], flightBefore = [], flightAfter = [] }) {
  const row = (rows, key, value) => rows.find((x) => x[key] === value);
  const stills = ids.map((id) => judgeStill(id, row(record, 'id', id), row(control, 'id', id), row(after, 'id', id)));
  const flights = DOORS.map((mode) => {
    const before = row(flightBefore, 'mode', mode) ?? null, now = row(flightAfter, 'mode', mode) ?? null;
    const late = !!(before?.timedOut || now?.timedOut); // the job's own time ran out; a hung door is not late
    const verdict = late || !before?.ok ? 'unjudged' : !now?.ok ? 'worse' : now.flaky ? 'unjudged' : 'same';
    const why = verdict === 'worse' ? `"after" did not reach flight cleanly: ${now?.why || 'no result'}`
      : late ? LATE
        : verdict !== 'unjudged' ? ''
          : before?.ok ? '"after" failed to reach flight once and passed on a second try: look at flight-after in the artifact'
            : `"before" did not reach flight cleanly${now?.ok ? ' ("after" does)' : ', so "after" cannot be blamed'}`;
    return { mode, verdict, why, before, after: now };
  });
  const regressions = [
    ...stills.filter((s) => s.verdict === 'worse').map((s) => `${s.id}: ${s.why.join('; ')}`),
    ...flights.filter((f) => f.verdict === 'worse').map((f) => `${f.mode} door: ${f.why}`),
  ];
  const unjudged = [
    ...stills.filter((s) => s.verdict === 'noisy').map((s) => `${s.id}: too noisy to judge (${s.why.join('; ')})`),
    ...stills.filter((s) => s.verdict === 'unjudged').map((s) => `${s.id}: ${s.why.join('; ')}`),
    ...flights.filter((f) => f.verdict === 'unjudged').map((f) => `${f.mode} door: ${f.why}`),
  ];
  const kinds = new Set(stills.flatMap((s) => s.worse));
  if (flights.some((f) => f.verdict === 'worse')) kinds.add('broken');
  const said = [['broken', '"AFTER" NO LONGER DRAWS OR BOOTS'], ['look', 'LOOK CHANGED'], ['cost', 'COSTS MORE']]
    .filter(([kind]) => kinds.has(kind)).map(([, words]) => words);
  // Nothing at all drawn on "before" is a broken job, not a noisy one; a green tick there would prove nothing for ever.
  const broken = !record.some(drawn);
  const headline = broken ? 'THE PROOF JOB FAILED: no still could be drawn on "before"'
    : said.length ? said.join(', AND ')
      : unjudged.length ? 'NOT PROVEN: nothing got worse in what could be judged, but not all of it could be'
        : 'PROVEN for these stills: same picture, no more draw calls, shader programs or textures';
  return { headline, failed: broken || regressions.length > 0, stills, flights, regressions, unjudged };
}

export function render(result, { before, after, notes = [] }) {
  const cell = (value) => value ?? '-';
  const lines = [`## ${result.headline}`, '', `before \`${before}\`, after \`${after}\``, ''];
  if (before === after) lines.push('- SELF-CHECK: the same commit on both sides. This tests the job; it says nothing about a change.');
  for (const line of result.regressions) lines.push(`- WORSE: ${line}`);
  for (const line of result.unjudged) lines.push(`- NOT JUDGED: ${line}`);
  lines.push('', '| still | draw calls | shader programs | textures | triangles |', '| --- | --- | --- | --- | --- |');
  for (const s of result.stills) {
    lines.push(`| ${s.id} | ${['calls', 'programs', 'textures', 'triangles'].map((k) => `${cell(s.before?.[k])} -> ${cell(s.after?.[k])}`).join(' | ')} |`);
  }
  lines.push('', '| title to flight | seconds | requests | shader programs | textures |', '| --- | --- | --- | --- | --- |');
  for (const f of result.flights) {
    lines.push(`| ${f.mode} | ${['seconds', 'requests', 'programs', 'textures'].map((k) => `${cell(f.before?.[k])} -> ${cell(f.after?.[k])}`).join(' | ')} |`);
  }
  const small = result.stills.flatMap((s) => s.notes.map((note) => `${s.id}: ${note}`));
  lines.push('', ...[...notes, ...small].map((note) => `- ${note}`),
    '- Seconds, requests and the title-to-flight programs and textures are shown, not judged.',
    '- Menus and HUD are not in the stills. Pictures are in the run\'s artifact.', '');
  return lines.join('\n');
}

function main() {
  if (process.env.GITHUB_ACTIONS !== 'true') throw new Error('drawing-proof switches the checkout: it runs on a GitHub runner only');
  const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
  const { before, after } = args;
  const tools = resolve(args.tools), out = resolve(args.out);
  const ids = args.stills ? args.stills.split(',') : DEFAULT_STILLS;
  if (!before || !after) throw new Error('usage: --before=<sha> --after=<sha> --tools=<dir> --out=<dir> [--stills=a,b]');
  mkdirSync(out, { recursive: true });
  const STILL_DIR = resolve('design/program/engine/stills'), SHOTS = resolve('.devshots/world-stills');
  const npm = (command, argv) => execFileSync(command, argv, { stdio: 'inherit' });
  const lock = () => createHash('sha256').update(readFileSync('package-lock.json')).digest('hex');
  let installed = lock(); // the workflow installed the tools commit

  const use = (sha) => {
    execFileSync('git', ['checkout', '--force', '--detach', sha], { stdio: 'inherit' });
    for (const [file, to] of [['title-to-flight.mjs', 'scripts/ci'], ['world-stills.mjs', 'scripts/engine']]) {
      mkdirSync(to, { recursive: true });
      copyFileSync(join(tools, file), join(to, file));
    }
    if (lock() !== installed) {
      npm('npm', ['ci']);
      npm('npx', ['playwright', 'install', 'chromium']);
      installed = lock();
    }
  };

  // The children share one deadline inside the workflow step's limit, so a slow runner still gets a
  // verdict. One still per child: a hang loses that still, not the pass.
  const deadline = Date.now() + BUDGET_MINUTES * 60_000;
  // Two ways to be stopped. "late": the job's own time ran out, so nothing was learned. "hung": the child
  // used its whole allowance and never finished, which counts as that side failing.
  const run = (label, script, argv, env, reportVar) => {
    const report = join(out, `${label}.json`);
    rmSync(report, { force: true });
    const limit = CHILD_MINUTES * 60_000, left = deadline - Date.now();
    if (left < 30_000) return { rows: [], stopped: 'late' };
    const started = Date.now();
    console.log(`::group::${label}`);
    const done = spawnSync(process.execPath, [script, ...argv],
      // SIGKILL: Playwright traps SIGTERM, closes its browser and lives on, and the stills tool would then retry.
      { stdio: 'inherit', timeout: Math.min(limit, left), killSignal: 'SIGKILL', env: { ...process.env, ...env, [reportVar]: report } });
    console.log('::endgroup::');
    console.log(`${label}: exit ${done.status ?? done.signal} after ${Math.round((Date.now() - started) / 1000)} s`);
    // A child that failed leaves no report, or a partial one; the judge reads that as what it is.
    const stopped = done.error?.code === 'ETIMEDOUT' ? (left < limit ? 'late' : 'hung') : null;
    return { rows: !stopped && existsSync(report) ? JSON.parse(readFileSync(report, 'utf8')) : [], stopped };
  };
  const failure = (stopped) => (stopped === 'late' ? { timedOut: true, error: LATE, why: LATE } : { error: HUNG, why: HUNG });

  const stills = (label, command, wanted) => {
    rmSync(SHOTS, { recursive: true, force: true });
    const rows = wanted.flatMap((id) => {
      const got = run(`${label}-${id}`, 'scripts/engine/world-stills.mjs', [command, `--only=${id}`],
        { WS_SOFTWARE: '1', WS_SETTLE_CAP_MS: '120000' }, 'WS_REPORT');
      return got.stopped ? [{ id, ...failure(got.stopped) }] : got.rows;
    });
    if (existsSync(SHOTS)) cpSync(SHOTS, join(out, label), { recursive: true });
    return rows;
  };
  // One door per child: a stuck door fails on its own wait and says why, and cannot erase the other.
  const flight = (label, mode) => {
    const got = run(`${label}-${mode}`, 'scripts/ci/title-to-flight.mjs', [mode], {}, 'TITLE_TO_FLIGHT_REPORT');
    const failures = resolve('.devshots/title-to-flight');
    if (existsSync(failures)) cpSync(failures, join(out, label), { recursive: true });
    rmSync(failures, { recursive: true, force: true });
    return got.stopped ? [{ mode, ok: false, ...failure(got.stopped) }] : got.rows;
  };

  const notes = [];
  use(before);
  const record = stills('before', 'record', ids);
  // Only what "before" drew is worth drawing again; the judge lists the rest.
  const recordedIds = record.filter(drawn).map((row) => row.id);
  let control = [], changed = [], flightBefore = [], flightAfter = [];
  if (recordedIds.length) {
    control = stills('control', 'check', recordedIds);
    flightBefore = DOORS.flatMap((mode) => flight('flight-before', mode));
    const kept = join(out, 'recorded');
    if (existsSync(STILL_DIR)) cpSync(STILL_DIR, kept, { recursive: true });
    use(after);
    if (existsSync(kept)) cpSync(kept, STILL_DIR, { recursive: true });
    changed = stills('after', 'check', recordedIds);
    flightAfter = DOORS.flatMap((mode) => {
      const first = flight('flight-after', mode);
      const flew = (rows) => rows.some((r) => r.ok);
      if (flew(first) || first.some((r) => r.timedOut) || !flew(flightBefore.filter((r) => r.mode === mode))) return first;
      const again = flight('flight-after-again', mode);
      if (again.some((r) => r.timedOut)) return first; // no time to retry: the failure seen stands
      return again.map((r) => ({ ...r, flaky: true }));
    });
  }
  const ruler = execFileSync('git', ['diff', '--name-only', before, after, '--', 'scripts/engine/world-stills', 'design/program/engine/replays'], { encoding: 'utf8' }).trim();
  if (ruler) notes.push(`The still tool's own page or replays differ between the two commits, which can change a picture by itself: ${ruler.split('\n').join(', ')}`);

  const result = judge({ ids, record, control, after: changed, flightBefore, flightAfter });
  const text = render(result, { before, after, notes });
  console.log(text);
  writeFileSync(join(out, 'verdict.md'), text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  if (result.failed) console.log(`::error::${result.headline}`);
  else if (result.unjudged.length) console.log(`::warning::${result.headline}: ${result.unjudged.join(' | ')}`);
  process.exitCode = result.failed ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
