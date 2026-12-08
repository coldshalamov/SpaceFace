// RED (cloud playtest 9089292ac4c): Save here, then Main Menu — the title read the save index before
// the write landed, the run that wrote it was gone so no completion event followed, and Load stayed
// disabled ("No save found yet") until a reload. The title now follows the store write itself.
import assert from 'node:assert/strict';
import test from 'node:test';

import { bindTitleSaveWrites, titleLoadAvailable } from '../src/ui/screens/mainMenu.js';
import { bumpSaveStoreGeneration } from '../src/save/saveStoreGeneration.js';

test('a save that lands after the title mounted re-reads the title, with no completion event', () => {
  const timers = [];
  let reads = 0;
  const off = bindTitleSaveWrites(() => { reads += 1; }, {
    setTimer: (fn) => { timers.push(fn); return timers.length; },
    clearTimer: () => {},
  });
  bumpSaveStoreGeneration('sf.save.quick', '{}');
  bumpSaveStoreGeneration('sf.save.index', '{}');
  assert.equal(reads, 0, 'the re-read waits for the burst to settle');
  timers.at(-1)();
  assert.equal(reads, 1, 'Load re-reads once the write lands');
  off();
  bumpSaveStoreGeneration('sf.save.quick', '{}');
  assert.equal(timers.length, 2, 'a released title no longer listens');
});

test('unrelated storage keys do not wake the title', () => {
  let reads = 0;
  const timers = [];
  const off = bindTitleSaveWrites(() => { reads += 1; }, { setTimer: (fn) => { timers.push(fn); return 1; }, clearTimer: () => {} });
  bumpSaveStoreGeneration('sf.something.else', 'x');
  assert.equal(timers.length, 0);
  off();
});

test('Load is available for any existing save, even one with almost no play time', () => {
  assert.equal(titleLoadAvailable({ slot: 'quick', meta: { playtimeS: 1 } }), true);
  assert.equal(titleLoadAvailable(null), false);
});

test('a hidden title does not re-read the save index on a store write (it re-reads when shown)', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/ui/screens/mainMenu.js', import.meta.url), 'utf8');
  assert.match(src, /bindTitleSaveWrites\(\(\) => \{ if \(refs && this\._shown\) this\._render\(ctx\); \}\)/,
    'the save-write listener only re-renders a shown title; a hidden one waits for onShow');
});
