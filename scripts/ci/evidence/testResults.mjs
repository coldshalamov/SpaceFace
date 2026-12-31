// Keep positive evidence on the existing end marker. A partial stream can
// still report failures, but can never confirm a pass.
import { execFileSync } from 'node:child_process';
import { relative, resolve } from 'node:path';

const positive = n => Number.isSafeInteger(n) && n > 0;
const incomplete = ['skipped', 'todo', 'cancelled'];

export function testResults() {
  const { GITHUB_JOB, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT, NODE_OPTIONS } = process.env;
  const run = Number(GITHUB_RUN_ID), attempt = Number(GITHUB_RUN_ATTEMPT);
  const args = process.execArgv;
  const output = args.find(arg => /^--test-reporter-destination=failures-\d+\.jsonl$/.test(arg));
  if (GITHUB_JOB !== 'test' || !output || !args.includes('--test') || !positive(run) || !positive(attempt)
    || /--test-(?:only|name-pattern|skip-pattern|shard|rerun-failures)\b/.test([...args, NODE_OPTIONS].join(' ').replaceAll('_', '-'))) return;
  const shard = Number(output.match(/(\d+)\.jsonl$/)[1]);
  const files = new Map(process.argv.slice(1).map(file => [file, { summaries: 0, ends: 0 }]));
  if (!files.size || files.size !== process.argv.length - 1 || !positive(shard)) return;
  const sha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', stdio: 'pipe', timeout: 5000 }).trim();
  if (!/^[0-9a-f]{40}$/.test(sha) || sha !== process.env.GITHUB_SHA) return;

  let finished = false;
  return {
    observe({ type, data }) {
      if (type !== 'test:summary' && type !== 'test:complete') return;
      if (!data.file) {
        if (type === 'test:summary') finished = true;
        return;
      }
      if (type === 'test:complete' && (data.nesting !== 0 || !data.name?.endsWith('.test.mjs'))) return;
      const file = relative(process.cwd(), data.file).replaceAll('\\', '/');
      const row = files.get(file);
      if (!row) return;
      // The child reports its counts, then the runner tells us whether the
      // file itself exited cleanly. A crash after the last test fails here.
      if (type === 'test:summary') {
        row.summaries++;
        const c = data.counts;
        if (data.success === true && positive(c?.tests) && c.passed === c.tests
          && c.failed === 0 && c.skipped === 0 && c.todo === 0 && c.cancelled === 0) row.passed = c.tests;
        for (const kind of incomplete) if (positive(c?.[kind])) (row.unknown ??= {})[kind] = c[kind];
        if (!row.unknown && c?.tests === 0) row.unknown = 'empty';
      } else if (resolve(data.name) === resolve(data.file)) {
        row.ends++;
        row.ok = data.details?.passed === true && !data.skip && !data.todo;
      }
    },
    result() {
      if (!finished) return;
      const passed = {}, unknown = {};
      for (const [file, row] of files) {
        if (row.ends !== 1) return;
        if (row.ok && row.summaries === 1 && row.passed) passed[file] = row.passed;
        else if (row.summaries === 1 && row.unknown) unknown[file] = row.unknown;
        // A top-level assertion script can exit cleanly without registering tests.
        // That is also possible after an early exit. Record only the observed fact.
        else if (row.ok && !row.summaries) unknown[file] = 'no_summary';
      }
      return { run, attempt, sha, shard, passed, unknown };
    },
  };
}

// A new attempt can reuse old artifacts. Credit only the named file on
// exactly one complete shard from this run, attempt and checkout.
export function confirmedFileResult(sample, index, file) {
  if (!Array.isArray(index) || !positive(sample.run) || !positive(sample.runAttempt)
    || !/^[0-9a-f]{40}$/.test(sample.runSha) || (sample.sha && sample.sha !== sample.runSha)) return;
  const matches = index.filter(row => Object.hasOwn(row?.passed || {}, file) || Object.hasOwn(row?.unknown || {}, file));
  if (matches.length !== 1) return;
  const { run, attempt, sha, shard, passed, unknown } = matches[0];
  if (run !== sample.run || attempt !== sample.runAttempt || sha !== sample.runSha
    || !positive(shard) || index.filter(row => row?.shard === shard).length !== 1) return;
  if (Object.hasOwn(passed || {}, file)) {
    if (Object.hasOwn(unknown || {}, file) || !positive(passed[file])) return;
    return { status: 'pass', shard, passed: passed[file] };
  }
  const note = unknown[file];
  const reason = note === 'no_summary' ? 'File exited cleanly without a per-file test summary.'
    : note === 'empty' ? 'Runner reported zero tests.'
      : incomplete.filter(k => positive(note?.[k])).map(k => note[k] + ' ' + k).join(', ');
  if (reason) return { status: 'unknown', shard, reason };
}
