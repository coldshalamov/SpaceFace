// Grep guard: the title scheduler and the title-time blocks of main.js / uiRoot.js never read a
// program's link status, a shader parameter, or pixels, and never call warmupStage. Readiness is
// COMPLETION_STATUS through bloom.js isReady(), which is allow-listed because it reads LINK_STATUS
// only after the completion flag is true. A green guard is not proof the title never blocks; the
// T4 run is. This guard only scans the files the title path owns.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const FORBIDDEN = ['getProgramParameter(', 'LINK_STATUS', 'getShaderParameter', 'readPixels', 'gl.finish', 'warmupStage(', 'warmScenePipelinesForRenderTarget'];

function region(src, from, to) {
  const a = src.indexOf(from);
  assert.ok(a >= 0, 'region start missing: ' + from);
  const b = to ? src.indexOf(to, a) : src.length;
  assert.ok(b > a, 'region end missing: ' + to);
  return src.slice(a, b);
}

test('the runner and lane files read no link status, shader parameter or pixels', () => {
  for (const file of ['src/render/titleDwellRunner.js', 'src/render/titleDwellLanes.js']) {
    const src = read(file);
    for (const word of FORBIDDEN) assert.equal(src.includes(word), false, `${file} contains ${word}`);
  }
});

test('the main.js title block and the uiRoot screen-prewarm region stay clear of sync GPU reads', () => {
  const main = read('src/main.js');
  const title = region(main, 'const dwellRunner = getTitleDwellRunner();', '// expose for debugging');
  const ui = region(read('src/ui/uiRoot.js'), '_drainScreenPrewarmQueue(registrationCycle', '// Push a screen that may still be in a deferred');
  for (const word of FORBIDDEN) {
    assert.equal(title.includes(word), false, `main.js title block contains ${word}`);
    assert.equal(ui.includes(word), false, `uiRoot prewarm region contains ${word}`);
  }
});

test('the title block has no private pacing: no 150 ms poll, no setTimeout yield in the global compile', () => {
  const title = region(read('src/main.js'), 'const dwellRunner = getTitleDwellRunner();', '// expose for debugging');
  assert.equal(/setTimeout\(resolve, (0|150)\)/.test(title), false);
  assert.equal(title.includes("name === 'title-interactive'"), false);
});

test('allow-list: programBinaryCache reads LINK_STATUS only after COMPLETION_STATUS; pipelineReadiness reads no program parameter', () => {
  const cache = read('src/render/programBinaryCache.js');
  assert.ok(cache.indexOf('COMPLETION_STATUS_KHR') < cache.indexOf('gl.getProgramParameter(program, gl.LINK_STATUS)'),
    'the completion poll must come before the first link-status read');
  // pipelineReadiness only mentions LINK_STATUS inside an error string.
  assert.equal(read('src/render/pipelineReadiness.js').includes('getProgramParameter('), false);
});
