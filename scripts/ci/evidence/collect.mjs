// Called in a clean Actions checkout. Only the registered helpers, screenshots and JSON leave it.
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { pilots, scenes, screens, viewports } from './catalog.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const all = { pilots, screens, scenes };
const save = (file, value) => {
  writeFileSync(file + '.tmp', JSON.stringify(value, null, 2) + '\n');
  renameSync(file + '.tmp', file);
};

export function recipe(lane, item, dir) {
  if (lane === 'pilots') return ['--import=./scripts/test-kit/register.mjs', 'test/helpers/' + item.helper + '.mjs', ...(item.args || [])];
  if (lane === 'screens') return ['scripts/ui-bench.mjs', '--shot=' + item.shots.join(','),
    '--viewports=' + viewports.join(','), '--out=' + dir];
  if (lane === 'scenes') return ['scripts/engine/world-stills.mjs', 'show', '--only=' + item.shots.join(','), '--resolution=720'];
  throw Error('Unknown game evidence group');
}

function run(args, lane, id) {
  console.log('Collecting ' + id);
  return spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', windowsHide: true,
    timeout: (lane === 'scenes' ? 20 : 5) * 60_000, maxBuffer: 8 << 20, killSignal: 'SIGKILL' });
}

export function rowsFrom(stdout) {
  const rows = [];
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.trimStart().startsWith('{')) continue;
    try { rows.push(JSON.parse(line)); } catch { /* Human diagnostics belong in the job log. */ }
  }
  return rows;
}

// Keep enough to go straight to the failed assertion. Never copy an exception
// message, environment, workspace path or raw stack trace into the artifact.
function failureSite(item, result) {
  if (result.error?.code === 'ETIMEDOUT') return 'time limit';
  if (result.signal && /^SIG[A-Z]{2,10}$/.test(result.signal)) return result.signal;
  const stderr = result.stderr || '';
  const label = stderr.includes('[ERR_ASSERTION]') ? 'assertion' : 'incomplete';
  const frame = stderr.match(/\/test\/helpers\/([A-Za-z0-9_-]+\.mjs):(\d{1,6}):\d+\b/);
  if (!frame || frame[1] !== item.helper + '.mjs') return label;
  return label + ' at test/helpers/' + frame[1] + ':' + frame[2];
}

function capturePictures(item, lane, dir, entry, source, log) {
  const ui = lane === 'screens';
  const expected = ui ? viewports.flatMap(view => item.shots.map(id => view + '/' + id + '.png'))
    : item.shots.map(id => id + '.png');
  entry.pictures = [];
  entry.missing = [];
  for (const file of expected) {
    const from = join(ui ? dir : source, file);
    if (!existsSync(from) || !statSync(from).size) { entry.missing.push(file); continue; }
    if (!ui) copyFileSync(from, join(dir, file));
    entry.pictures.push(item.id + '/' + file);
  }
  if (ui && existsSync(join(dir, 'report.json'))) {
    const report = JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8'));
    entry.bench = { ok: report.ok, gameBoots: report.gameBoots, cells: report.cells?.length };
  }
  if (!ui) {
    // A PNG can exist while a shader or asset is still warming. Keep that distinction visible.
    entry.frames = [...log.matchAll(/^([a-z0-9-]+): pop .*?settled=(true|false) .*?fallbacks=(\d+)\b/gm)]
      .filter(m => item.shots.includes(m[1])).map(m => ({ shot: m[1], settled: m[2] === 'true', fallbacks: +m[3] }));
    return !entry.missing.length && item.shots.every(shot => entry.frames.some(f => f.shot === shot && f.settled));
  }
  return !entry.missing.length && entry.bench?.ok === true && entry.bench.gameBoots === 0;
}

// Record partial progress before each child so a failed route never suppresses its siblings.
export function collect({ lane, out, sha, env = {}, execute = run, source = join(root, '.devshots/world-stills') }) {
  if (!Object.hasOwn(all, lane) || !/^[0-9a-f]{40}$/.test(sha)) throw Error('Expected a registered group and a full source commit');
  const items = all[lane];
  const data = { schema: 1, lane, sha, runId: env.GITHUB_RUN_ID ?? null, runAttempt: Number(env.GITHUB_RUN_ATTEMPT || 1),
    status: 'partial', entries: items.map(({ id, question }) => ({ id, question, status: 'pending' })) };
  const flush = () => {
    data.capturedAt = new Date().toISOString();
    save(join(out, 'manifest.json'), data);
  };
  mkdirSync(out, { recursive: true });
  if (existsSync(join(out, 'manifest.json'))) throw Error('Evidence output is already in use');
  flush();
  for (const [i, item] of items.entries()) {
    const entry = data.entries[i];
    const dir = join(out, item.id);
    const args = recipe(lane, item, dir);
    entry.command = ['node', ...args.filter(s => !s.startsWith('--out='))];
    entry.status = 'running';
    flush();
    try {
      mkdirSync(dir);
      const started = Date.now();
      const result = execute(args, lane, item.id);
      entry.wallSeconds = Math.round((Date.now() - started) / 100) / 10;
      entry.exit = result.status;
      entry.signal = result.signal || null;
      let complete;
      if (lane === 'pilots') {
        const rows = rowsFrom(result.stdout || '');
        entry.rows = rows.length;
        entry.file = item.id + '/rows.json';
        save(join(out, entry.file), rows);
        complete = rows.length > 0;
      } else {
        complete = capturePictures(item, lane, dir, entry, source, result.stdout || '');
      }
      entry.status = result.status === 0 && !result.error && complete ? 'pass' : 'fail';
      if (entry.status !== 'pass') {
        entry.problem = failureSite(item, result);
        console.error(item.id, result.error?.message || 'Incomplete capture', (result.stderr || '').slice(-1500));
      }
    } catch (error) {
      entry.status = 'fail';
      console.error(item.id, error.message);
    }
    flush();
  }
  data.status = data.entries.every(row => row.status === 'pass') ? 'pass' : 'fail';
  flush();
  if (env.GITHUB_STEP_SUMMARY) {
    appendFileSync(env.GITHUB_STEP_SUMMARY, ['## Game evidence · ' + lane, '', 'Captured `' + sha + '`',
      '', 'Read with `node scripts/ci/look.mjs ' + lane + ' --run=' + data.runId + '`',
      '', '| Question | Capture | Rows or pictures |', '|---|---|---|',
      ...data.entries.map(e => '| ' + e.id + ' · ' + e.question + ' | ' + [e.status, e.problem].filter(Boolean).join(' · ')
        + ' | ' + (e.rows ?? e.pictures?.length ?? 0) + ' |'),
      '', 'A completed capture can include a dead pilot. Check the outcome in the data.', ''].join('\n'));
  }
  return data;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const lane = process.argv[2];
  const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  if (sha !== process.env.GITHUB_SHA) throw Error('Capture from the checked-out Actions revision only');
  const data = collect({ lane, out: resolve(root, 'scratch/game-evidence'), sha, env: process.env });
  if (data.status !== 'pass') process.exitCode = 1;
}
