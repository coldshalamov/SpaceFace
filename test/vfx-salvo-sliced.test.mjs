// W2-TITLE-DWELL-1: the sliced salvo builds the same group as the synchronous one, yielding between sections.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createVfxPrecompileSalvo, buildVfxPrecompileSalvoSliced } from '../src/render/vfx.js';
import { VFX_SALVO_SECTION_LABELS } from '../src/render/vfx/salvoSections.js';

const shape = (g) => g.children.map((c) => `${c.type}:${c.name}`);

test('sliced salvo has identical children, names, types and order, and yields between sections', async () => {
  assert.ok(VFX_SALVO_SECTION_LABELS.length >= 6 && VFX_SALVO_SECTION_LABELS.length <= 14);
  const sync = createVfxPrecompileSalvo();
  let yields = 0;
  const sliced = await buildVfxPrecompileSalvoSliced({}, async () => { yields++; });
  assert.equal(sliced.name, sync.name);
  assert.deepEqual(shape(sliced), shape(sync));
  assert.ok(sync.children.length > 10);
  for (const group of [sync, sliced]) {
    const payloads = group.getObjectByName('SF_EmergentPayloads');
    assert.ok(payloads?.children.length >= 12, 'stage every retained payload family');
    for (const mesh of payloads.children) {
      const color = mesh.geometry.getAttribute('color');
      assert.ok(mesh.visible && mesh.count === 1 && mesh.material.vertexColors, mesh.name);
      assert.ok(color.isInstancedBufferAttribute && color.itemSize === 4, mesh.name);
      assert.deepEqual(Array.from(color.array.subarray(0, 4)), [1, 1, 1, 1], mesh.name);
    }
    assert.ok(group.getObjectByName('SF_StructuralPlatePool')?.visible,
      'the salvo continues into the structural effects after the payloads');
  }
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
