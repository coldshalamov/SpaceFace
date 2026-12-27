#!/usr/bin/env node
// One scene per GitHub runner. Compare both commits with the same capture tool and GPU.
// A repeat of the baseline measures noise. Timed-out captures fail the job without
// attributing a regression. boot.yml separately checks and times the title doors.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const COUNTERS = [['calls', 'draw calls'], ['programs', 'shader programs'], ['textures', 'textures']];
const BLANK_COLOURS = 64; // fewer in a sampled frame and there is nothing to compare
// On software graphics the yard control alone has taken over seven minutes.
export const captureMinutes = id => id === 'yard-station' ? 12 : 8;
const drawn = (row) => !!row?.draw && !row.error && !row.timedOut;

/**
 * One still: the recording (r), the same commit checked against it (c), and the change checked against it (a).
 * The simulation digest never decides on its own; it only explains a difference that was actually seen.
 */
export function judgeStill(id, r, c, a) {
  const out = { id, verdict: 'same', why: [], worse: [], notes: [], before: r?.draw ?? null, after: a?.draw ?? null };
  const stop = (verdict, why) => ({ ...out, verdict, why: [why] });
  for (const [stage, row] of [['before', r], ['control', c], ['after', a]]) {
    if (row?.timedOut) return stop('unjudged', `${stage} timed out: ${row.error}`);
  }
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

export function judge(id, record, control, after) {
  const still = judgeStill(id, record, control, after);
  const timeout = [record, control, after].some(row => row?.timedOut);
  const broken = timeout || !drawn(record) || !drawn(control) || control.pct === undefined
    || (!drawn(after) && still.verdict !== 'worse');
  const headline = broken ? 'THE PROOF JOB FAILED'
    : still.worse.includes('broken') ? '"AFTER" NO LONGER DRAWS'
      : still.worse.length ? still.worse.map(kind => kind === 'look' ? 'LOOK CHANGED' : 'COSTS MORE').join(', AND ')
        : still.verdict === 'same' ? 'PROVEN' : 'NOT PROVEN';
  return { still, headline, failed: broken || still.verdict === 'worse' };
}

export function render({ still, headline }, { before, after, notes = [] }) {
  const rows = ['calls', 'programs', 'textures', 'triangles'].map(k =>
    `${still.before?.[k] ?? '-'} -> ${still.after?.[k] ?? '-'}`);
  return [
    `## ${still.id} — ${headline}`, '',
    `Before \`${before}\` · after \`${after}\``, '',
    ...(before === after ? ['- SELF-CHECK on one commit'] : []),
    ...[...still.why, ...still.notes, ...notes].map(note => `- ${note}`), '',
    '| Draw calls | Shader programs | Textures | Triangles |',
    '| --- | --- | --- | --- |',
    `| ${rows.join(' | ')} |`, '',
    `Pictures and reports in \`drawing-proof-${still.id}\`. Menus and HUD are outside the frame.`, '',
  ].join('\n');
}

// A failed baseline cannot be used to judge a change. Keep the pictures already taken.
export function compareStill({ id, before, after, use, capture }) {
  use(before);
  const record = capture('before', 'record', id);
  const control = drawn(record) ? capture('control', 'check', id) : null;
  let changed;
  if (drawn(control) && control.pct !== undefined) {
    if (before !== after) use(after);
    changed = capture('after', 'check', id);
  }
  return judge(id, record, control, changed);
}

function main() {
  if (process.env.GITHUB_ACTIONS !== 'true') throw new Error('drawing-proof switches the checkout: it runs on a GitHub runner only');
  const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
  const { before, after, still: id } = args;
  if (!before || !after || !id || !/^[a-z0-9-]+$/.test(id)) {
    throw new Error('usage: --before=<sha> --after=<sha> --still=<id> --tools=<dir> --out=<dir>');
  }
  const tools = resolve(args.tools), out = resolve(args.out);
  mkdirSync(out, { recursive: true });
  const STILL_DIR = resolve('design/program/engine/stills'), SHOTS = resolve('.devshots/world-stills');
  const npm = (command, argv) => execFileSync(command, argv, { stdio: 'inherit' });
  const lock = () => createHash('sha256').update(readFileSync('package-lock.json')).digest('hex');
  let installed = lock(); // the workflow installed the tools commit

  const use = (sha) => {
    execFileSync('git', ['checkout', '--force', '--detach', sha], { stdio: 'inherit' });
    mkdirSync('scripts/engine', { recursive: true });
    copyFileSync(join(tools, 'world-stills.mjs'), 'scripts/engine/world-stills.mjs');
    if (lock() !== installed) {
      npm('npm', ['ci']);
      npm('npx', ['playwright', 'install', 'chromium']);
      installed = lock();
    }
  };

  const notes = [];
  const capture = (stage, command, id) => {
    const report = join(out, `${stage}.json`);
    rmSync(report, { force: true });
    rmSync(SHOTS, { recursive: true, force: true });
    if (stage === 'after') {
      // The checkout may replace tracked baselines. Restore just this scene and its index.
      mkdirSync(STILL_DIR, { recursive: true });
      copyFileSync(join(out, 'before', `${id}.png`), join(STILL_DIR, `${id}.png`));
      copyFileSync(join(out, 'stills.json'), join(STILL_DIR, 'stills.json'));
    }
    const started = Date.now();
    console.log(`::group::${stage} ${id}`);
    const done = spawnSync(process.execPath, ['scripts/engine/world-stills.mjs', command, `--only=${id}`], {
      stdio: 'inherit', timeout: captureMinutes(id) * 60_000, killSignal: 'SIGKILL',
      env: { ...process.env, WS_SOFTWARE: '1', WS_SETTLE_CAP_MS: '120000', WS_REPORT: report },
    });
    console.log('::endgroup::');
    const elapsed = Math.round((Date.now() - started) / 1000);
    console.log(`${stage}: exit ${done.status ?? done.signal} after ${elapsed} s`);
    if (existsSync(SHOTS)) cpSync(SHOTS, join(out, stage), { recursive: true });
    if (done.error?.code === 'ETIMEDOUT') return { timedOut: true, error: `${elapsed} s` };
    if (done.error || done.signal) return { error: done.error?.message || done.signal };
    const row = existsSync(report) && JSON.parse(readFileSync(report, 'utf8')).find(r => r.id === id);
    if (!row) return { error: `no report for ${id}` };
    // A pixel difference or changed simulation intentionally exits 1. Judge the measured result.
    if (done.status && !row.changed && !row.simMoved && !row.error) return { error: `exit ${done.status}` };
    if (stage === 'before' && drawn(row)) copyFileSync(join(STILL_DIR, 'stills.json'), join(out, 'stills.json'));
    return row;
  };
  const result = compareStill({ id, before, after, use, capture });
  const ruler = execFileSync('git', ['diff', '--name-only', before, after, '--', 'scripts/engine/world-stills', 'design/program/engine/replays'], { encoding: 'utf8' }).trim();
  if (ruler) notes.push(`The still tool's own page or replays differ between the two commits, which can change a picture by itself: ${ruler.split('\n').join(', ')}`);

  const text = render(result, { before, after, notes });
  console.log(text);
  writeFileSync(join(out, 'verdict.md'), text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  if (result.failed || result.still.verdict !== 'same') {
    console.log(`::${result.failed ? 'error' : 'warning'}::${id} ${result.headline} — ${result.still.why.join(' | ')}`);
  }
  process.exitCode = result.failed ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
