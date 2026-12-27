// Only reached when git merge-file reports a conflict. Give Git a boundary between
// adjacent lines and between a line's body and its ending. A substantive edit on
// both sides still changes the same record and must conflict. No whitespace folding.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const [head, snapshot, current, out] = process.argv.slice(2);
const read = path => readFileSync(path, 'latin1'); // one character per byte, including non-UTF8
const [base, before, after] = [head, snapshot, current].map(read);

function encode(bytes) {
  return bytes.split(/(\r?\n)/).map((part, i) =>
    i % 2 ? (part === '\r\n' ? 'CRLF' : 'LF') : 'T' + part
  ).join('\n|\n') + '\n';
}

function merge() {
  // Git refuses binary inputs even when only one side changed.
  if (base === before) return after;
  if (before === after || base === after) return base;
  if ([base, before, after].some(s => s.includes('\0'))) process.exit(1);
  const files = [base, before, after].map((bytes, i) => {
    const path = out + '.records-' + i;
    writeFileSync(path, encode(bytes), 'latin1');
    return path;
  });
  // Only the first temporary record file is written by Git.
  const result = spawnSync('git', ['merge-file', '--', ...files]);
  if (result.status !== 0) process.exit(1);
  const merged = read(files[0]);
  const bytes = merged.slice(0, -1).split('\n|\n').map((part, i) =>
    i % 2 ? (part === 'CRLF' ? '\r\n' : '\n') : part.slice(1)
  ).join('');
  if (encode(bytes) !== merged) process.exit(1);
  return bytes;
}

writeFileSync(out, merge(), 'latin1');
