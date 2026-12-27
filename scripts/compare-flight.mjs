// Compare real submitted world frames. Both builds use the same desktop shell,
// assets, controls and source server. No changes to the checkout or player profile.
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, rmSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { inheritedOwnerHoldsLock } from './lib/gameLockOwnership.mjs';

const cwd = fileURLToPath(new URL('../', import.meta.url));
const [ref, ...extra] = process.argv.slice(2);
const [order] = extra;
if (!ref || ref.startsWith('-') || extra.length > 1 || (order !== undefined && !/^--order=(AB|BA)$/.test(order))) {
  console.error('Usage: npm run flight -- <commit> [--order=AB|BA]   (A = commit, B = local edits)');
  process.exit(2);
}

function invoke(...args) {
  const child = spawnSync(process.execPath, args, { cwd, windowsHide: true, stdio: 'inherit' });
  if (child.error) throw child.error;
  return child.status ?? 1;
}

function run(...args) {
  const status = invoke(...args);
  if (status) {
    process.exitCode = status;
    throw new Error(`${args[0]} stopped (${status})`);
  }
}

// Admit the pair once, before either snapshot. A busy host should not rebuild
// two overlays just to discover that it cannot run even the first flight.
if (!inheritedOwnerHoldsLock()) {
  // Same 6 GiB reserve plus the 5.5 GiB full game share as game-lock-win.cs.
  // Keep a stricter host setting. Native admission still checks commit and disk.
  if (process.platform === 'win32') {
    process.env.SPACEFACE_SLOT_MIN_FREE_GB = String(Math.max(11.5, Number(process.env.SPACEFACE_SLOT_MIN_FREE_GB) || 0));
  }
  const status = invoke('scripts/fleet/game-lock.mjs', 'run', '--', 'node', 'scripts/compare-flight.mjs', ref, ...extra);
  if (status === 75) console.error('Flight deferred. The game and Windows reserve need about 12 GiB available. Check disk and commit headroom too.');
  process.exit(status);
}

function slowest(groups) {
  const [name, ms] = groups.filter(([, cost]) => cost?.count && cost.p95 > 0)
    .map(([name, cost]) => [name.replace(/Ms$/, ''), cost.p95])
    .sort((a, b) => b[1] - a[1])[0] ?? [];
  return name ? name + ' ' + ms.toFixed(2) : '-';
}

const ms = value => Number.isFinite(value) ? +value.toFixed(2) : '-';
const ratio = (a, b) => b > 0 ? (a / b).toFixed(2) + 'x' : '-';
const id = 'flight-' + randomUUID().slice(0, 12);
const scratch = process.env.SPACEFACE_GAME_LOCK_SCRATCH || join(cwd, '.devshots', 'source-baselines');
const pair = ['before', 'after'].map(side => ({
  side, label: id + '-' + side, file: join(scratch, `${id}-${side}.json.gz`),
}));
try {
  for (const arm of pair) {
    run('scripts/create-source-baseline.mjs', '--all-runtime', '--out=' + arm.file,
      arm.side === 'before' ? '--commit=' + ref : '--working-tree');
  }
  // Randomize ordinary runs. Allow deliberate AB / BA comparisons on the same build.
  const beforeFirst = order ? order === '--order=AB' : Math.random() < .5;
  console.log('Flight order', beforeFirst ? 'AB' : 'BA', '| A =', ref, '| B = working tree');
  for (const arm of beforeFirst ? pair : [...pair].reverse()) {
    run('scripts/probe-player-build.mjs',
      '--root=.', '--route-only', '--electron', '--flight-cadence=20', '--flight-fire',
      '--label=' + arm.label, '--baseline-source=' + arm.file);
    arm.report = JSON.parse(readFileSync(new URL('../.devshots/play-route/' + arm.label + '/report.json', import.meta.url)));
  }
  const rows = [], costs = [];
  const total = { before: 0, after: 0 };
  for (const mode of ['SWARM', 'ADVENTURE']) {
    const [base, next] = pair.map(({ side, report }) => {
      const c = report.flightCadenceEvidence?.[mode];
      if (!report.ok || !report.sourceOverlay?.strictRuntimeIsolation || !report.flightCadencePlan?.flightFire
        || c?.status !== 'captured' || c.measuredMs !== 20000 || !c.fixed720Balanced
        || !c.gpu || c.software !== false || !(c.pace > 0) || !isDeepStrictEqual(c.startSettings, c.endSettings)) {
        throw new Error(`Incomplete or non-reference ${side} ${mode}. See .devshots/play-route/${id}-${side}/report.json`);
      }
      rows.push({ mode, side, 'draws/s': c.submits / 20, 'world s/s': +c.pace.toFixed(3),
        'p95 ms': ms(c.intervalMs.p95), 'p99 ms': ms(c.intervalMs.p99),
        'longest gap ms': ms(Math.max(c.intervalMs.max, c.leadingWaitMs, c.trailingWaitMs)),
        'launch ms': ms(report.doorTimes[mode + 'LaunchMs']) });
      total[side] += c.submits;
      const replies = Object.entries(c.workerReplyGroups ?? {}).filter(([key]) => key.endsWith('Ms'));
      costs.push({ mode, side,
        'frame p95 ms': slowest((c.frameGroups ?? []).map(cost => [cost.group, cost])),
        'reply p95 ms': slowest(replies),
        'picture age p95 ms': ms(c.pictureAgeAtSubmitMs?.p95),
        'partial rings': Object.keys(c.attributionTruncated ?? {}).filter(k => c.attributionTruncated[k]).join(', ') || '-',
      });
      return c;
    });
    if (base.gpu !== next.gpu || !isDeepStrictEqual(base.startSettings, next.startSettings)) {
      throw new Error(mode + ' GPU or graphics settings changed between runs');
    }
    Object.assign(rows.at(-1), {
      draws: ratio(next.submits, base.submits),
      pace: ratio(next.pace, base.pace),
      'p95 speed': ratio(base.intervalMs.p95, next.intervalMs.p95),
    });
  }
  console.table(rows);
  console.log('Both openings, 40 seconds per build. Accepted draws/s',
    total.before / 40, '→', total.after / 40, ratio(total.after, total.before));
  console.log('Ratios above 1 indicate more draws, faster world time or shorter gaps. Display scanout unmeasured.');
  console.log('Largest p95 costs by group. Partial rings cover the end of the sample.');
  console.table(costs);
  console.log('Reports in .devshots/play-route/', pair.map(arm => arm.label).join(' and '));
} finally {
  for (const { file } of pair) rmSync(file, { force: true });
}
