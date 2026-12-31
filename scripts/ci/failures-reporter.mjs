// node --test reporter: one JSON line per failing test, written as each test finishes, so a run
// that is cut off still says what it had found. A last {"finished":true} line is written only once
// every event has been read; scripts/ci/failures-report.mjs treats a list without it as incomplete.
// Used by .github/workflows/all-tests.yml and usable locally:
// --test-reporter=./scripts/ci/failures-reporter.mjs --test-reporter-destination=out.jsonl
import path from 'node:path';
import { inspect } from 'node:util';
import { testResults } from './evidence/testResults.mjs';

// A test can throw anything, and a reporter that throws ends the whole run: every file behind it
// goes unrun and nothing says so. So reading a value and turning it into text never throws.
function text(read) {
  try {
    const value = read();
    if (value === undefined) return '';
    try { return String(value); } catch { return inspect(value, { depth: 1, breakLength: Infinity }); }
  } catch {
    return '(unprintable value)';
  }
}

export function failureRecord({ type, data }, stderr) {
  if (!data?.file) return null;
  if (type === 'test:stderr') {
    stderr.set(data.file, ((stderr.get(data.file) || '') + text(() => data.message)).slice(-600));
    return null;
  }
  if (type !== 'test:complete' || data.details?.passed !== false) return null;
  const error = data.details.error;
  // A parent that failed only because a child did is already reported by the child.
  if (text(() => error?.failureType) === 'subtestsFailed') return null;
  const message = text(() => {
    const cause = error?.cause ?? error;
    return cause?.message ?? cause;
  }).slice(0, 4096).split('\n').map(line => line.trim())
    .filter(line => line && line !== '+ actual - expected' && !/^(?:node:internal\/|triggerUncaughtException\(|\^+$)/.test(line));
  // Keep the producer and the exception, even after a long list of outputs.
  const summary = message.slice(0, 3).map(line => line.slice(0, 150)).join(' | ').slice(0, 300);
  return {
    file: path.relative(process.cwd(), data.file).replace(/\\/g, '/'),
    name: text(() => data.name),
    message: summary,
    // A file that died before reporting says only "test failed"; its own stderr says why.
    stderr: summary === 'test failed' ? stderr.get(data.file) : undefined,
  };
}

export default async function* failures(source) {
  const stderr = new Map();
  let failed = 0, results;
  // Optional pass counts must never interrupt the failure stream.
  try { results = testResults(); } catch { /* unverified checkout */ }
  for await (const event of source) {
    let line = null, record;
    try {
      record = failureRecord(event, stderr);
      if (record) line = `${JSON.stringify(record)}\n`;
    } catch {
      // Still a failure on the books, even when nothing about it can be read.
      line = `${JSON.stringify({ file: text(() => event.data.file), name: '(unreadable)', message: '(unreadable)' })}\n`;
    }
    try { results?.observe(event, record); } catch { results = null; }
    if (line) {
      failed++;
      yield line;
    }
  }
  const end = { finished: true, failed };
  try { end.results = results?.result(); } catch { /* no pass evidence */ }
  yield `${JSON.stringify(end)}\n`;
}
