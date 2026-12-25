// node --test reporter: one JSON line per failing test, written as each test finishes, so a run
// that is cut off still says what it had found. Used by .github/workflows/all-tests.yml and usable
// locally: --test-reporter=./scripts/ci/failures-reporter.mjs --test-reporter-destination=out.jsonl
import path from 'node:path';

export default async function* failures(source) {
  const stderr = new Map();
  for await (const { type, data } of source) {
    if (!data?.file) continue;
    if (type === 'test:stderr') {
      stderr.set(data.file, ((stderr.get(data.file) || '') + data.message).slice(-600));
      continue;
    }
    if (type !== 'test:complete' || data.details?.passed !== false) continue;
    const error = data.details.error;
    // A parent that failed only because a child did is already reported by the child.
    if (error?.failureType === 'subtestsFailed') continue;
    const cause = error?.cause ?? error;
    const message = String(cause?.message ?? cause).split('\n').filter(Boolean).slice(0, 3).join(' | ').slice(0, 300);
    yield `${JSON.stringify({
      file: path.relative(process.cwd(), data.file).replace(/\\/g, '/'),
      name: data.name,
      message,
      // A file that died before reporting says only "test failed"; its own stderr says why.
      stderr: message === 'test failed' ? stderr.get(data.file) : undefined,
    })}\n`;
  }
}
