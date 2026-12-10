// parseBenchArgs --time: timed bench modes parse instead of throwing "Unknown option --time",
// and a timed batch names its mode in the report instead of silently looking like plain stills.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import { parseBenchArgs, runUiBenchBatch } from '../scripts/lib/uiBenchBatch.mjs';

function temp(t) { const dir = mkdtempSync(join(tmpdir(), 'sf-bench-args-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; }

test('parseBenchArgs accepts --time in both forms and leaves shots and viewports alone', () => {
  const equals = parseBenchArgs(['--shot=flight', '--time=flight-hud-fight', '--viewports=960x540']);
  assert.equal(equals.time, 'flight-hud-fight');
  assert.deepEqual(equals.shots, ['flight']);
  assert.deepEqual(equals.viewport, { width: 960, height: 540 });
  const spaced = parseBenchArgs(['--time', 'flight-hud-fight', '--shot=pause']);
  assert.equal(spaced.time, 'flight-hud-fight');
  assert.deepEqual(spaced.shots, ['pause']);
  assert.equal(parseBenchArgs(['--shot=pause']).time, null);
});

test('parseBenchArgs rejects an unknown, missing or duplicated --time', () => {
  assert.throws(() => parseBenchArgs(['--time=bogus']), /Unknown --time bogus; known: flight-hud-fight/);
  assert.throws(() => parseBenchArgs(['--time']));
  assert.throws(() => parseBenchArgs(['--time=flight-hud-fight', '--time=flight-hud-fight']));
});

test('a timed batch honours --time: shots run and the report names the mode', async t => {
  const root = temp(t);
  const shotIds = [];
  const browser = {
    async newContext() {
      const page = new EventEmitter(); page.setDefaultTimeout = () => {};
      return { async newPage() { return page; }, async close() {} };
    },
    async close() {},
  };
  const result = await runUiBenchBatch({
    root,
    args: parseBenchArgs(['--shot=pause', '--time=flight-hud-fight']),
    startServer: async () => ({ baseUrl: 'http://127.0.0.1:9000/', close: async () => {} }),
    loadPlaywright: async () => ({ chromium: { launch: async () => browser } }),
    shoot: async (page, id) => { shotIds.push(id); return { ok: true }; },
  });
  assert.deepEqual(shotIds, ['pause']);
  assert.equal(result.ok, true);
  assert.equal(result.timeMode, 'flight-hud-fight');
  assert.equal(JSON.parse(readFileSync(join(root, '.devshots/ui-bench/report.json'), 'utf8')).timeMode, 'flight-hud-fight');
});
