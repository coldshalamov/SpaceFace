import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('rebind, fence-pack, and frame-task drains share the paced frame wallet', () => {
  const renderer = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  assert.match(renderer, /rebindBudgetMs = Math\.min\(4,\s*Math\.max\(0, PACED_FRAME_BUDGET_MS - pacedFrameSpend\(\)\)\)/);
  assert.match(renderer, /packBudgetMs = Math\.min\(4,\s*Math\.max\(0, PACED_FRAME_BUDGET_MS - pacedFrameSpend\(\)\)\)/);
  assert.match(renderer, /frameTaskBudgetMs = Math\.min\(taskLaneBudgetMs,\s*Math\.max\(0, PACED_FRAME_BUDGET_MS - pacedFrameSpend\(\)\)\)/);
  assert.match(renderer, /const frameTaskSpentMs = tasks\.run\(frameTaskBudgetMs\);\s*if \(frameTaskSpentMs > 0\) notePacedFrameSpend\(frameTaskSpentMs\);/);
});
