// Proves scripts/test-kit/ownTreeHooks.mjs: load() serves mapped source under the unchanged URL, resolve()
// recovers a file deleted in the tree. Builds a throwaway tree in os.tmpdir(); touches no repo file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as hooks from '../scripts/test-kit/ownTreeHooks.mjs';

test('own-tree hooks serve HEAD source and recover deleted files', async () => {
  const base = mkdtempSync(join(tmpdir(), 'owntree-test-'));
  try {
    const root = join(base, 'repo');
    const dir = join(base, 'served');
    mkdirSync(join(root, 'src'), { recursive: true });
    mkdirSync(join(dir, 'tree', 'src'), { recursive: true });
    writeFileSync(join(root, 'src', 'a.mjs'), 'export const v = "working-tree";\n');
    writeFileSync(join(dir, 'tree', 'src', 'a.mjs'), 'export const v = "head";\n');
    writeFileSync(join(dir, 'tree', 'src', 'gone.mjs'), 'export const g = 1;\n');
    writeFileSync(join(dir, 'files.json'), JSON.stringify(['src/a.mjs', 'src/gone.mjs']));
    hooks.initialize({ dir: dir.split('\\').join('/'), root: root.split('\\').join('/') });

    const aUrl = pathToFileURL(join(root, 'src', 'a.mjs')).href;
    const r = await hooks.load(aUrl, {}, async () => assert.fail('mapped file must not fall through'));
    assert.equal(r.source, 'export const v = "head";\n');
    assert.equal(r.format, 'module');

    const other = pathToFileURL(join(root, 'src', 'other.mjs')).href;
    const passed = await hooks.load(other, {}, async (u) => ({ passed: u }));
    assert.equal(passed.passed, other);

    const notFound = () => Object.assign(new Error('nope'), { code: 'ERR_MODULE_NOT_FOUND' });
    const res = await hooks.resolve('./gone.mjs', { parentURL: aUrl }, async () => { throw notFound(); });
    assert.equal(res.url, pathToFileURL(join(root, 'src', 'gone.mjs')).href);
    await assert.rejects(
      hooks.resolve('./missing.mjs', { parentURL: aUrl }, async () => { throw notFound(); }),
      { code: 'ERR_MODULE_NOT_FOUND' },
    );
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
