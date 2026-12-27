import test from 'node:test';
import assert from 'node:assert/strict';
import { ESLint } from 'eslint';

// A name that nothing defines only throws when its line runs, and the visual factory answers a throw
// with an empty stand-in. That is how every missile flew unseen on 2026-12-27.
test('no game file uses a name that nothing defines', async () => {
  const eslint = new ESLint({ cwd: new URL('..', import.meta.url).pathname.replace(/^\/(\w:)/, '$1') });
  const results = await eslint.lintFiles(['src']);
  assert.ok(results.length > 500, `the whole of src was read (${results.length} files)`);
  const found = results.flatMap((r) => r.messages.filter((m) => m.ruleId === 'no-undef' || m.fatal)
    .map((m) => `${r.filePath}:${m.line} ${m.message}`));
  assert.deepEqual(found, []);
});
