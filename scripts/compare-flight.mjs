// Compare real submitted world frames. Both builds use the same desktop shell,
// assets, controls and source server. No changes to the checkout or player profile.
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, rmSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('../', import.meta.url));
const [ref, ...extra] = process.argv.slice(2);
if (!ref || ref.startsWith('-') || extra.length) {
  console.error('Usage: npm run flight -- <commit>   (HEAD compares local edits)');
  process.exit(2);
}

function run(...args) {
  const child = spawnSync(process.execPath, args, { cwd, windowsHide: true, stdio: 'inherit' });
  if (child.error) throw child.error;
  if (child.status) process.exitCode = child.status;
  if (child.status !== 0) throw new Error(`${args[0]} stopped (${child.signal || child.status})`);
}

const id = 'flight-' + randomUUID().slice(0, 12);
const pair = ['before', 'after'].map(side => ({
  side, label: id + '-' + side, file: `.devshots/source-baselines/${id}-${side}.json.gz`,
}));
try {
  for (const arm of pair) {
    run('scripts/create-source-baseline.mjs', '--all-runtime', '--out=' + arm.file,
      arm.side === 'before' ? '--commit=' + ref : '--working-tree');
  }
  // Avoid systematically assigning a cold driver cache to the baseline.
  for (const arm of Math.random() < .5 ? pair : [...pair].reverse()) {
    run('scripts/fleet/game-lock.mjs', 'run', '--', 'node', 'scripts/probe-player-build.mjs',
      '--root=.', '--route-only', '--electron', '--flight-cadence=20', '--flight-fire',
      '--label=' + arm.label, '--baseline-source=' + arm.file);
    arm.report = JSON.parse(readFileSync(new URL('../.devshots/play-route/' + arm.label + '/report.json', import.meta.url)));
  }
  const rows = [];
  for (const mode of ['SWARM', 'ADVENTURE']) {
    const [base, next] = pair.map(({ side, report }) => {
      const c = report.flightCadenceEvidence?.[mode];
      if (!report.ok || !report.sourceOverlay?.strictRuntimeIsolation || !report.flightCadencePlan?.flightFire
        || c?.status !== 'captured' || c.measuredMs !== 20000 || !c.fixed720Balanced
        || !c.gpu || c.software !== false || !(c.pace > 0) || !isDeepStrictEqual(c.startSettings, c.endSettings)) {
        throw new Error(`Incomplete or non-reference ${side} ${mode}. See .devshots/play-route/${id}-${side}/report.json`);
      }
      rows.push({ mode, side, 'draws/s': c.submits / 20, 'world s/s': +c.pace.toFixed(3),
        'p95 ms': c.intervalMs.p95, 'p99 ms': c.intervalMs.p99,
        'longest gap ms': Math.max(c.intervalMs.max, c.leadingWaitMs, c.trailingWaitMs),
        'launch ms': report.doorTimes[mode + 'LaunchMs'] });
      return c;
    });
    if (base.gpu !== next.gpu || !isDeepStrictEqual(base.startSettings, next.startSettings)) {
      throw new Error(mode + ' GPU or graphics settings changed between runs');
    }
    rows.at(-1).ratio = (next.submits / base.submits).toFixed(2) + 'x';
  }
  console.table(rows);
  console.log('Opening flight, accepted draws only. Display scanout unmeasured.');
} finally {
  for (const { file } of pair) rmSync(new URL('../' + file, import.meta.url), { force: true });
}
