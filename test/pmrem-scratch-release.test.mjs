// The PMREM ping-pong target is scratch for one environment bake: 1536x2048 half-float, 24 MB, at
// the 512 capture size. Upstream three keeps it on the GPU until the generator is disposed, and the
// renderer keeps its generator for the whole context, so a phone tab carried it for the whole flight.
import assert from 'node:assert/strict';
import test from 'node:test';

import { PMREMGenerator, Scene, WebGLRenderTarget } from '../vendor/three.module.js';

function fakeRenderer(log) {
  let target = null;
  return {
    xr: { enabled: false },
    autoClear: true,
    toneMapping: 0,
    state: { buffers: { depth: { getReversed: () => false } } },
    getRenderTarget: () => target,
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    getClearColor: (color) => color.setRGB(0, 0, 0),
    setRenderTarget(next) { target = next; },
    render() { log.push({ type: 'draw', target }); },
  };
}

test('each environment bake releases the PMREM scratch target and keeps the baked map', (t) => {
  const log = [];
  const original = WebGLRenderTarget.prototype.dispose;
  t.mock.method(WebGLRenderTarget.prototype, 'dispose', function dispose() {
    log.push({ type: 'dispose', target: this });
    return original.call(this);
  });
  const generator = new PMREMGenerator(fakeRenderer(log));
  const bake = () => {
    log.length = 0;
    const output = generator.fromScene(new Scene(), 0, 0.1, 100, { size: 512 });
    return { output, entries: [...log] };
  };

  const first = bake();
  const scratch = generator._pingPongRenderTarget;
  const second = bake();

  assert.equal(generator._pingPongRenderTarget, scratch, 'the scratch object is reused, only its GPU storage goes');
  assert.deepEqual([scratch.width, scratch.height], [1536, 2048]);
  assert.notEqual(second.output, first.output);
  for (const { output, entries } of [first, second]) {
    assert.notEqual(output, scratch);
    assert.ok(entries.some((entry) => entry.type === 'draw' && entry.target === scratch),
      'the bake draws through the scratch target');
    const disposed = entries.filter((entry) => entry.type === 'dispose').map((entry) => entry.target);
    assert.equal(disposed.length, 1, 'one release per bake');
    assert.equal(disposed[0], scratch, 'the release is the scratch, never the baked map');
    assert.equal(entries.at(-1).type, 'dispose', 'nothing draws after the release');
  }
});
