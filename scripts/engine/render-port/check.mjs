// One serial Node run per batch. Only investigate a red range on request.
// Usage: node scripts/engine/render-port/check.mjs A1 A2 [--wide] [-- src/edited.js test/my.test.mjs]
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

// Small, direct checks first. A smoke check never substitutes for the change's own test.
const tests = {
  A0: ['frame-truth', 'input-latency-witness'],
  A1: ['render-table-history', 'presentation-journal-transfer', 'sim-lane-reply-steps'],
  A2: ['entity-index-read', 'spatial-hash-coherence', 'fb-096-contact-scratch-pool'],
  A3: ['asteroid-field-query-sync-twin', 'activity-scheduler-lifecycle', 'attack-chain-payload'],
  A4: ['presentation-bind-memo', 'lean-presentation-hud', 'sim-worker-vitals-diff'],
  A5: ['presentation-publication-atomic', 'sim-worker-pump', 'gap-context-loss-recovery'],
  A6: ['gamepad-lane-discrete-transitions', 'sim-lane-cursor-aim', 'input-latency-witness'],
  C0: ['asset-loader-perf-owner', 'texture-bank-dedupe-residency', 'opening-submission-plan'],
  R0: ['render-port-pixels'],
  R1: ['world-stills-stages', 'world-stills-time-bench'],
  R2: ['presentation-world', 'worker-mirrored-presentation-receipts', 'entity-mesh-visibility'],
  R3: ['gfx10-image-source-dedupe', 'gltf-glb-body-range', 'glb-prepass'],
  R4: ['authored-material-profiles', 'ship-mesh-identity-diagnostics', 'three-shadow-sampler-array'],
  R5: ['bloom-size-table', 'gpu-particle-spark-ember', 'bloom-contrast-lut'],
  R6: ['gpu-timer-attribution', 'frame-truth'],
  R7: ['entity-mesh-visibility', 'authored-material-profiles', 'gpu-particle-cover-budget'],
  R8: ['asset-residency-refcounts', 'renderer-owner-lifetime', 'authored-upgrade-queue-lifecycle'],
  R9: ['input-pointer-lock-recovery', 'camera-clearance-floor-retain', 'sim-worker-channel'],
};

export function select(ids, files, wide) {
  const selected = new Set();
  for (const id of ids) {
    if (!Object.hasOwn(tests, id)) throw Error('Unknown test group ' + id + '. Choose ' + Object.keys(tests).join(' '));
    for (const stem of tests[id].slice(0, wide ? undefined : 1)) selected.add('test/' + stem + '.test.mjs');
  }
  for (const path of files) {
    if (!/^(src|scripts|test)\/[\w./-]+\.(?:[cm]?js|json)$/.test(path) || path.includes('..')) throw Error('Expected an owned repository file: ' + path);
    if (/^test\/.+\.(test|spec)\.mjs$/.test(path)) selected.add(path);
  }
  if (!selected.size) throw Error('Choose a group or a named test, e.g. A1 A4 -- src/core/renderTable.js');
  return [...selected];
}

// A simple regression in a short linear series takes at most four midpoint probes.
// Stop at a different failure, including timeouts, rather than blaming the wrong change.
export function narrow(commits, probe) {
  let lo = 0, hi = commits.length - 1;
  if (hi < 1 || hi > 16) return null;
  if (probe(commits[lo]) !== 'pass' || probe(commits[hi]) !== 'same') return null;
  while (hi - lo > 1) {
    const mid = (hi + lo) >> 1;
    const result = probe(commits[mid]);
    if (result === 'pass') lo = mid;
    else if (result === 'same') hi = mid;
    else return null;
  }
  return [commits[lo], commits[hi]];
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', windowsHide: true }).trim();
const resolve = ref => git('rev-parse', '--verify', '--end-of-options', ref + '^{commit}');

// Reuse the normal game lock and memory limits. Quick checks can defer under load.
export function runQuick(args, options) {
  return spawnSync(process.execPath, args, { windowsHide: true, ...options,
    env: { SF_LOCK_ROOM_WAIT_S: '15', SF_GAME_WAIT_MIN: '0.25', ...process.env } });
}

function run(ref, own, paths, quiet = false) {
  const started = performance.now();
  const result = runQuick(['scripts/test-kit/own-tree.mjs', '--base=' + ref,
    '--own=' + own.join(','), '--', 'node', '--import=./scripts/test-kit/register.mjs',
    '--test-reporter=./scripts/test-kit/brief.mjs', '--test', '--test-concurrency=1', '--test-timeout=30000', ...paths],
  { encoding: 'utf8', maxBuffer: 1 << 20 });
  if (result.error) throw result.error;
  const text = result.stdout + '\n' + result.stderr;
  const failed = [...text.matchAll(/^FAIL (test\/.+?\.mjs):\d+  (.+)\r?\n\s+([^\r\n]*)/gm)];
  const count = name => Number(text.match(new RegExp('^' + name + ' (\\d+)', 'm'))?.[1] ?? 0);
  const passed = count('pass');
  if (result.status === 0 && passed && !failed.length && !count('fail') && !count('cancelled')) {
    if (!quiet) console.log('PASS', ref.slice(0, 10), paths.length, 'files,', passed, 'passed,', count('skipped'), 'skipped,', Math.round(count('duration_ms')), 'ms tests,', Math.round(performance.now() - started), 'ms total');
    return { status: 0 };
  }
  if (!failed.length) {
    console.error('INCOMPLETE', text.trim().slice(-550));
    return { status: result.status || 2 };
  }
  if (!quiet) for (const [, file, name, why] of failed.slice(0, 3)) console.error('FAIL', file, name.slice(0, 100), why.slice(0, 156));
  const [, file, name, why] = failed[0];
  if (!quiet) console.error('Isolate', file, '|', failed.length, 'failure(s)');
  return { status: result.status || 1, file, name, why };
}

function main(args) {
  const sep = args.indexOf('--');
  const own = sep < 0 ? [] : args.slice(sep + 1).map(p => p.replaceAll('\\', '/').replace(/^\.\//, ''));
  const { values, positionals } = parseArgs({ args: sep < 0 ? args : args.slice(0, sep), allowPositionals: true,
    options: { wide: { type: 'boolean' }, files: { type: 'boolean' }, since: { type: 'string' }, base: { type: 'string' } } });
  const selected = select(positionals, own, values.wide);
  for (const name of new Set([...own, ...selected])) if (!existsSync(name)) throw Error('Missing ' + name);
  if (values.files) { console.log(selected.join(' ')); return 0; }
  if (selected.length > 12) throw Error('Use --files for GitHub or split into batches of at most 12 files locally.');
  if (values.since !== undefined && own.length) throw Error('--since compares committed checkpoints. Omit working files.');
  const head = resolve(values.base ?? 'HEAD');
  const tracked = new Set(git('ls-tree', '-r', '--name-only', head, '--', ...selected).split('\n'));
  for (const name of selected) if (!tracked.has(name) && !own.includes(name)) throw Error('Not in base. Pass your new test after -- or choose another base: ' + name);
  const red = run(head, own, selected);
  if (!red.status || !red.file || values.since === undefined) return red.status;
  const base = resolve(values.since);
  const tail = git('rev-list', '--first-parent', '--max-count=17', head).split('\n');
  const end = tail.indexOf(base);
  const suspects = end > 0 ? tail.slice(0, end + 1).reverse() : [];
  const comparable = suspects.length && selected.includes(red.file)
    && !/timed out|test failed|pending|cancelled/i.test(red.why)
    && !git('rev-list', '--merges', base + '..' + head)
    // A module overlay cannot reconstruct new / removed files or changes to on-disk fixtures.
    && git('log', '--format=', '--no-renames', '--name-status', base + '..' + head)
      .split(/\r?\n/).every(line => !line || (/^M\t.+\.[cm]?js$/.test(line) && line !== 'M\t' + red.file));
  const range = comparable && narrow(suspects, ref => {
    const one = run(ref, [], [red.file], true);
    if (!one.status) return 'pass';
    return one.file === red.file && one.name === red.name && one.why === red.why ? 'same' : 'unknown';
  });
  if (range) console.error('Inspect adjacent module snapshots', range.map(s => s.slice(0, 10)).join('..'), 'for', red.file);
  else console.error('No attribution. Check the failing case alone against the last passing snapshot.');
  return red.status;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { process.exitCode = main(process.argv.slice(2)); }
  catch (error) { console.error(error.message.slice(0, 320)); process.exitCode = 2; }
}
