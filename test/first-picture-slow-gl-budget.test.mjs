import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareMobileOpeningFirstPicture } from '../src/render/pipelineReadiness.js';

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('mobile first picture survives a program-linking drain slower than any clock would allow', async () => {
  const plan = { complete: true, firstPlayablePipelineSet: { complete: true }, drawLeaves: [] };
  const programs = [];
  const render = {
    renderer: { info: { programs } },
    async prepareOpeningFirstPicture() { return true; },
    captureOpeningSubmissionPlan() { return plan; },
    async drainOpeningSubmissionPlan() {
      for (let i = 0; i < 5; i += 1) { await delay(12); programs.push({ diagnostics: { runnable: true } }); }
      return { materials: 5 };
    },
    async prepareOpeningGpuResources() { return { skipped: false }; },
  };
  const result = await prepareMobileOpeningFirstPicture(render, { yieldToMain: async () => {} });
  assert.equal(result.plan, plan);
  assert.equal(programs.length, 5);
});
