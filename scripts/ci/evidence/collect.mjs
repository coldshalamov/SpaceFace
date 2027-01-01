// Called in a clean Actions checkout. Only the registered helpers, screenshots and JSON leave it.
import { execFile, execFileSync } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { pilots, scenes, screens, viewports } from './catalog.mjs';
import { flightPictureIssue } from './flight-picture.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const all = { pilots, screens, scenes };
const save = (file, value) => {
  writeFileSync(file + '.tmp', JSON.stringify(value, null, 2) + '\n');
  renameSync(file + '.tmp', file);
};

export function recipe(lane, item, dir) {
  if (lane === 'pilots') return ['--import=./scripts/test-kit/register.mjs', 'test/helpers/' + item.helper + '.mjs', ...(item.args || [])];
  if (item.views) return ['scripts/foundry-bench.mjs', ...(item.page ? ['--page=' + item.page] : []), '--view=' + item.views.join(','), '--png', '--minutes=' + item.minutes, '--out=' + dir];
  if (lane === 'screens') return ['scripts/ui-bench.mjs', '--shot=' + item.shots.join(','),
    '--viewports=' + viewports.join(','), '--out=' + dir];
  if (lane === 'scenes') return ['scripts/engine/world-stills.mjs', 'show', '--only=' + item.shots.join(','), '--resolution=720', '--evidence'];
  throw Error('Unknown game evidence group');
}

// Leave setup and upload time in the 32-minute job. Never give a later
// renderer a second whole-job allowance. The hall needs its full window.
const groupMinutes = 24;
const limitOf = (lane, item) => item.minutes ? item.minutes + 1 : lane === 'scenes' ? 17 : 5;

function run(args, lane, id, minutes) {
  console.log('Collecting ' + id);
  return new Promise(resolveRun => execFile(process.execPath, args, { cwd: root, encoding: 'utf8', windowsHide: true,
    // The scene target alone leaves show at a 1920 × 1080 window.
    env: lane === 'scenes' ? { ...process.env, WS_VIEWPORT: '1280x720' } : process.env,
    timeout: minutes * 60_000, maxBuffer: 8 << 20, killSignal: 'SIGKILL',
  }, (error, stdout, stderr) => {
    if (error?.killed && error.signal === 'SIGKILL' && error.code == null) error.code = 'ETIMEDOUT';
    resolveRun({ stdout, stderr, status: !error ? 0 : Number.isInteger(error.code) ? error.code : null, signal: error?.signal,
      error: error && !Number.isInteger(error.code) ? error : null });
  }));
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
  if (item.shots?.includes('maw-jaw')) {
    const jaw = (result.stdout || '').match(/^maw-jaw: ERROR .*?No loose Maw jaw \((step budget|live piece limit|retry budget|no clear space|missing pose|group rejected|missing after kill)\)/m);
    if (jaw) return 'no Maw jaw · ' + jaw[1];
  }
  const stderr = result.stderr || '';
  const label = stderr.includes('[ERR_ASSERTION]') ? 'assertion' : 'incomplete';
  const frame = stderr.match(/\/test\/helpers\/([A-Za-z0-9_-]+\.mjs):(\d{1,6}):\d+\b/);
  if (!frame || frame[1] !== item.helper + '.mjs') return label;
  return label + ' at test/helpers/' + frame[1] + ':' + frame[2];
}

// The hall can be drawn with faults in it. Count them here. The bench's report.json beside the pictures has the lines.
function hallFaults(dir, entry) {
  try {
    const { problems, failedBodies, seconds, machine } = JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8'));
    entry.bench = { problems: problems.length, missingModels: failedBodies.length, readySeconds: seconds.ready, gpu: machine?.gpu };
    return [problems.length && problems.length + ' page problems', failedBodies.length && failedBodies.length + ' missing models']
      .filter(Boolean).join(', ');
  } catch { return 'no bench report'; }
}

function capturePictures(item, lane, dir, entry, source, log) {
  const ui = lane === 'screens';
  const expected = ui && !item.views ? viewports.flatMap(view => item.shots.map(id => view + '/' + id + '.png'))
    : item.shots.map(id => id + '.png');
  entry.pictures = [];
  entry.missing = [];
  for (const file of expected) {
    const from = join(ui ? dir : source, file);
    if (!existsSync(from) || !statSync(from).size) { entry.missing.push(file); continue; }
    if (!ui) {
      const issue = flightPictureIssue(from);
      if (issue) {
        entry.missing.push(file);
        (entry.discarded ??= []).push({ file, issue });
        continue;
      }
      copyFileSync(from, join(dir, file));
    }
    entry.pictures.push(item.id + '/' + file);
  }
  if (item.views) return !entry.missing.length;
  if (ui && existsSync(join(dir, 'report.json'))) {
    const report = JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8'));
    entry.bench = { ok: report.ok, gameBoots: report.gameBoots, cells: report.cells?.length };
  }
  if (!ui) {
    // A PNG can exist while a shader or asset is still warming. Keep that distinction visible.
    // Retry output can contain two readings for one file. The second
    // picture replaces the first on disk, so use its readiness as well.
    const frames = [...log.matchAll(/^([a-z0-9-]+): pop .*?settled=(true|false) .*?fallbacks=(\d+)\b/gm)]
      .filter(m => item.shots.includes(m[1])).map(m => ({ shot: m[1], settled: m[2] === 'true', fallbacks: +m[3] }));
    entry.frames = [...new Map(frames.map(frame => [frame.shot, frame])).values()];
    return !entry.missing.length && item.shots.every(shot => entry.frames.some(f => f.shot === shot && f.settled));
  }
  return !entry.missing.length && entry.bench?.ok === true && entry.bench.gameBoots === 0;
}

// Record partial progress before each child so a failed route never suppresses its siblings.
export async function collect({ lane, out, sha, env = {}, execute = run, source = join(root, '.devshots/world-stills'), now = Date.now }) {
  if (!Object.hasOwn(all, lane) || !/^[0-9a-f]{40}$/.test(sha)) throw Error('Expected a registered group and a full source commit');
  const items = all[lane], began = now();
  const data = { schema: 1, lane, sha, runId: env.GITHUB_RUN_ID ?? null, runAttempt: Number(env.GITHUB_RUN_ATTEMPT || 1),
    status: 'partial', entries: items.map(({ id, question }) => ({ id, question, status: 'pending' })) };
  const flush = () => {
    data.capturedAt = new Date().toISOString();
    save(join(out, 'manifest.json'), data);
  };
  mkdirSync(out, { recursive: true });
  if (existsSync(join(out, 'manifest.json'))) throw Error('Evidence output is already in use');
  flush();
  // On software rendering one group can take most of the job. Rotate all
  // groups through first place without changing report order or adding boots.
  const order = [...items.entries()];
  if (lane === 'scenes') {
    const turns = (Number(env.GITHUB_RUN_NUMBER || 1) - 1) % order.length;
    if (turns > 0) order.unshift(...order.splice(-turns));
  }
  async function capture([i, item]) {
    const entry = data.entries[i];
    const dir = join(out, item.id);
    const args = recipe(lane, item, dir);
    entry.command = ['node', ...args.filter(s => !s.startsWith('--out='))];
    entry.status = 'running';
    flush();
    try {
      const left = Math.floor(groupMinutes - (now() - began) / 60_000);
      const minutes = Math.min(left, limitOf(lane, item));
      if (minutes < (item.minutes ? limitOf(lane, item) : 1)) {
        entry.problem = 'not started, the items before it used its time';
        throw Error(entry.problem);
      }
      mkdirSync(dir);
      const started = Date.now();
      const result = await execute(args, lane, item.id, minutes);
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
        // Keep partial results, but never pass a comparison on one leg or two different starts.
        if (item.plays && result.status === 0 && !result.error) {
          complete = rows.length === item.plays.length && Number.isInteger(rows[0]?.seed)
            && item.plays.every(play => rows.some(r => r?.play === play
              && r.wave === item.wave && r.seed === rows[0].seed));
          if (!complete) entry.problem = 'expected same-seed R' + item.wave + ' comparison: ' + item.plays.join(', ');
        }
      } else {
        complete = capturePictures(item, lane, dir, entry, source, result.stdout || '');
      }
      if (item.views) {
        // The whole set of pictures with something wrong in them is an answer about the hall, not a broken capture.
        const faults = hallFaults(dir, entry);
        entry.status = complete ? (faults || result.status !== 0 ? 'flawed' : 'pass') : 'fail';
        entry.problem = [!complete && failureSite(item, result), faults].filter(Boolean).join(', ') || undefined;
      } else entry.status = result.status === 0 && !result.error && complete ? 'pass' : 'fail';
      if (entry.status === 'fail') {
        entry.problem ??= failureSite(item, result);
        console.error(item.id, result.error?.message || 'Incomplete capture', (result.stderr || '').slice(-1500));
        // The still renderer writes stage errors and progress to stdout.
        // Keep these in the job log even if a later picture times out.
        if (lane === 'scenes') {
          for (const line of (result.stdout || '').split(/\r?\n/)) {
            if (/^[a-z0-9-]+: ERROR |^  (?:retry |\[[a-z0-9-]+\] (?:stage |settled after |captured after ))/.test(line)) {
              console.error('  ' + line.slice(0, 320));
            }
          }
        }
      }
    } catch (error) {
      entry.status = 'fail';
      console.error(item.id, error.message);
    }
    flush();
  }
  // Only the isolated worker pilots overlap. Browsers and stills share
  // output paths. One collector owns the manifest and the group deadline.
  const queue = order.values();
  async function consume() {
    for (const next of queue) await capture(next);
  }
  const workers = lane === 'pilots' && env.GITHUB_ACTIONS === 'true' ? 2 : 1;
  await Promise.all(Array.from({ length: workers }, consume));
  data.status = data.entries.every(row => row.status === 'pass' || row.status === 'flawed') ? 'pass' : 'fail';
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
  const data = await collect({ lane, out: resolve(root, 'scratch/game-evidence'), sha, env: process.env });
  if (data.status !== 'pass') process.exitCode = 1;
}
