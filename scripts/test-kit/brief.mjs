// Keep focused runs readable even when a fixture boots the whole worker.
// Node owns the verdict. The CI reporter already handles files that crash before the first test.
import { failureRecord } from '../ci/failures-reporter.mjs';

export default async function* brief(source) {
  const stderr = new Map();
  for await (const event of source) {
    const { type, data } = event;
    if (type === 'test:diagnostic' && !data.file) yield data.message + '\n';
    const failure = failureRecord(event, stderr);
    if (!failure) continue;
    yield `FAIL ${failure.file}:${data.line || 1}  ${failure.name}\n  ${failure.message}\n`;
    if (failure.stderr) yield failure.stderr + '\n';
  }
}
