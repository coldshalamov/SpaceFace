// W2-TITLE-DWELL-1: the sliced salvo builds the same group as the synchronous one, yielding between sections.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createVfxPrecompileSalvo, buildVfxPrecompileSalvoSliced, VFX_SALVO_SECTION_LABELS } from '../src/render/vfx.js';

const shape = (g) => g.children.map((c) => `${c.type}:${c.name}`);

test('sliced salvo has identical children, names, types and order, and yields between sections', async () => {
  assert.ok(VFX_SALVO_SECTION_LABELS.length >= 6 && VFX_SALVO_SECTION_LABELS.length <= 14);
  const sync = createVfxPrecompileSalvo();
  let yields = 0;
  const sliced = await buildVfxPrecompileSalvoSliced({}, async () => { yields++; });
  assert.equal(sliced.name, sync.name);
  assert.deepEqual(shape(sliced), shape(sync));
  assert.ok(sync.children.length > 10);
  assert.equal(yields, VFX_SALVO_SECTION_LABELS.length - 1);
});

test('a measured slice fills the tick: sections yield only after sliceMs of work, same group', async () => {
  const sync = createVfxPrecompileSalvo();
  let clock = 0; let yields = 0;
  // Each section costs 1 ms of the fake clock; the slice is 3 ms, so a yield lands every third section.
  const sliced = await buildVfxPrecompileSalvoSliced({}, async () => { yields++; }, {
    sliceMs: 3,
    now: () => clock++,
  });
  assert.deepEqual(shape(sliced), shape(sync));
  assert.ok(yields >= 1 && yields < VFX_SALVO_SECTION_LABELS.length - 1, `sliced yields ${yields}`);
});
