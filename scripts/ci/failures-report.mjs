// Reads the failures-<shard>.jsonl lists of one all-tests run and names every shard that did not
// finish and every failing test. A shard finished only if its list ends with the reporter's
// {"finished":true} line: a machine that died uploads no list at all, and a run cut off part way
// leaves a list without that line.
//
// known-failures.json lists the tests already known to fail, each with a reason and an owner. A
// failure on it is still shown, below the new ones. Exits 1 for a new failure or an unfinished
// shard, so this job is red only for something nobody has looked at yet. The shard that ran a known
// failure stays red.
//   node scripts/ci/failures-report.mjs --shards=14 [--dir=.] [--out=all.jsonl] [--known=<file>]
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function readShards(dir, shards) {
  const failures = [];
  const unfinished = [];
  const completedShards = [];
  for (let shard = 1; shard <= shards; shard++) {
    const file = join(dir, `failures-${shard}.jsonl`);
    if (!existsSync(file)) {
      unfinished.push({ shard, why: 'no list (the machine died or the job never ran)' });
      continue;
    }
    let finished = false, valid = true, end;
    const before = failures.length;
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      let row;
      // A cut-off run can end in half a line; the missing marker already reports the shard.
      try { row = JSON.parse(line); } catch { valid = false; continue; }
      if (finished) valid = false; // duplicate marker or data after EOF
      if (row?.finished === true) { finished = true; end = row; }
      else if (row?.file) failures.push(row);
      else valid = false;
    }
    if (valid && end?.results?.shard === shard && end.failed === failures.length - before) {
      completedShards.push(end.results);
    }
    if (!finished) unfinished.push({ shard, why: 'list stops part way (the test run did not end)' });
  }
  return { failures, unfinished, completedShards };
}

// A failure is known by its file and test name. The message is not compared: ids, digests and
// timings change it from run to run. A name that fails more often than it is listed is new.
export function compareWithKnown(failures, known) {
  const left = new Map();
  const key = (file, name) => `${file}\n${name}`;
  for (const [file, { tests }] of Object.entries(known)) {
    for (const name of tests) left.set(key(file, name), (left.get(key(file, name)) || 0) + 1);
  }
  const fresh = [];
  const expected = [];
  for (const row of failures) {
    const count = left.get(key(row.file, row.name)) || 0;
    if (count) left.set(key(row.file, row.name), count - 1);
    (count ? expected : fresh).push(row);
  }
  const passing = [...left].filter(([, count]) => count).map(([id]) => {
    const [file, ...name] = id.split('\n');
    return { file, name: name.join('\n') };
  });
  return { fresh, expected, passing };
}

const said = ({ name, message, stderr }) => `  - ${[name, message, stderr].filter(Boolean).join(': ').replace(/\s+/g, ' ').slice(0, 400)}`;

function byFile(rows) {
  const files = new Map();
  for (const row of rows) files.set(row.file, [...(files.get(row.file) || []), row]);
  return [...files].sort((a, b) => a[0].localeCompare(b[0]));
}

export function summarize({ failures, unfinished }, shards, known = {}) {
  const { fresh, expected, passing } = compareWithKnown(failures, known);
  const files = (rows) => new Set(rows.map((row) => row.file)).size;
  const lines = [];
  if (unfinished.length) {
    lines.push(`### ${unfinished.length} of ${shards} shards did not finish: ${unfinished.map((u) => u.shard).join(', ')}`);
    for (const { shard, why } of unfinished) lines.push(`- shard ${shard}: ${why}`);
    lines.push('', 'Their results are missing, so the counts below are incomplete.', '');
  }
  lines.push(`### ${fresh.length} new failing tests in ${files(fresh)} files`);
  for (const [file, rows] of byFile(fresh)) lines.push(`- ${file}`, ...rows.map(said));
  lines.push('', `### ${expected.length} known failing tests in ${files(expected)} files`);
  for (const [file, rows] of byFile(expected)) {
    lines.push(`- ${file} (${known[file].owner}): ${known[file].reason}`, ...rows.map(said));
  }
  // A shard that did not finish may simply not have reached them.
  if (passing.length && !unfinished.length) {
    lines.push('', `### ${passing.length} known failures did not fail: take them off scripts/ci/known-failures.json`);
    for (const { file, name } of passing) lines.push(`- ${file}: ${name}`);
  }
  return { text: `${lines.join('\n')}\n`, ok: !unfinished.length && !fresh.length };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
  const shards = Number(args.shards);
  if (!Number.isInteger(shards) || shards < 1) throw new Error('--shards=<count> is required');
  const result = readShards(args.dir || '.', shards);
  const lines = result.failures.map(row => JSON.stringify(row));
  if (result.completedShards.length) lines.push(JSON.stringify({ completedShards: result.completedShards, failed: lines.length }));
  writeFileSync(args.out || 'all.jsonl', lines.length ? lines.join('\n') + '\n' : '');
  const known = JSON.parse(readFileSync(args.known || new URL('known-failures.json', import.meta.url), 'utf8'));
  const { text, ok } = summarize(result, shards, known);
  process.stdout.write(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  process.exitCode = ok ? 0 : 1;
}
