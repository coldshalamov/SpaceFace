import test from 'node:test';
import assert from 'node:assert/strict';
import { precompileFlightTable, flightTablePending } from '../src/render/pipelineReadiness.js';
import { flightProgramFactory } from '../src/render/programTable.js';

test('a replaced context cannot finish or retire the new table while sharing the same GL object', async () => {
  const gl = { isContextLost: () => false };
  const renderer = {
    getContext: () => gl, info: { programs: [] }, spacefaceProgramFactory: flightProgramFactory,
    compileFlightPrograms(recipes) {
      return this.info.programs = recipes.map(() => ({
        program: {}, isReady: () => true, getUniforms() {},
      }));
    },
  };
  const render = {};
  const old = precompileFlightTable(renderer, render);
  assert.equal(flightTablePending(renderer), true);
  renderer.info = { programs: [] };
  const current = precompileFlightTable(renderer, render);
  await assert.rejects(old, { code: 'GPU_CONTEXT_LOST' });
  assert.equal(current, precompileFlightTable(renderer, render));
  await current;
  assert.equal(flightTablePending(renderer), false);
});
