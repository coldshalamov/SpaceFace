// Reads the failures-<shard>.jsonl lists of one all-tests run. It names every shard that did not
// finish, then every failing file, and exits 1 if there is either. A shard finished only if its list
// ends with the reporter's {"finished":true} line: a machine that died uploads no list at all, and a
// run cut off part way leaves a list without that line.
//   node scripts/ci/failures-report.mjs --shards=14 [--dir=.] [--out=all.jsonl]
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function readShards(dir, shards) {
  const failures = [];
  const unfinished = [];
  for (let shard = 1; shard <= shards; shard++) {
    const file = join(dir, `failures-${shard}.jsonl`);
    if (!existsSync(file)) {
      unfinished.push({ shard, why: 'no list (the machine died or the job never ran)' });
      continue;
    }
    let finished = false;
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      let row;
      // A cut-off run can end in half a line; the missing marker already reports the shard.
      try { row = JSON.parse(line); } catch { continue; }
      if (row?.finished === true) finished = true;
      else if (row?.file) failures.push(row);
    }
    if (!finished) unfinished.push({ shard, why: 'list stops part way (the test run did not end)' });
  }
  return { failures, unfinished };
}

export function summarize({ failures, unfinished }, shards) {
  const perFile = new Map();
  for (const { file } of failures) perFile.set(file, (perFile.get(file) || 0) + 1);
  const lines = [];
  if (unfinished.length) {
    lines.push(`### ${unfinished.length} of ${shards} shards did not finish: ${unfinished.map((u) => u.shard).join(', ')}`);
    for (const { shard, why } of unfinished) lines.push(`- shard ${shard}: ${why}`);
    lines.push('', 'Their results are missing, so the count below is incomplete.', '');
  }
  lines.push(`### ${failures.length} failing tests in ${perFile.size} files`);
  for (const [file, count] of [...perFile].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) {
    lines.push(`- ${file} (${count})`);
  }
  return { text: `${lines.join('\n')}\n`, ok: !unfinished.length && !failures.length };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
  const shards = Number(args.shards);
  if (!Number.isInteger(shards) || shards < 1) throw new Error('--shards=<count> is required');
  const result = readShards(args.dir || '.', shards);
  writeFileSync(args.out || 'all.jsonl', result.failures.map((row) => `${JSON.stringify(row)}\n`).join(''));
  const { text, ok } = summarize(result, shards);
  process.stdout.write(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  process.exitCode = ok ? 0 : 1;
}
