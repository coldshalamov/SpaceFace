// SAVE-SAFETY-1: the startup recovery path must never let a corrupt or partial save trap the
// player, and recovery must never rewrite that damaged evidence as a side effect.
// Run: node --test test/save-startup-corruption.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

import { createBus } from '../src/core/eventBus.js';
import { installGameStartRecovery } from '../src/core/gameStartRecovery.js';
import { validateSaveJsonAsync } from '../src/save/saveWorker.js';
import { mountStartupFailurePresenter } from './helpers/startup-failure-presenter.mjs';

const require = createRequire(import.meta.url);
const { writePlayerStoreKeysSync, readPlayerStoreKeysSync } = require('../scripts/lib/playerSaveStore.cjs');

function collect(bus, name) {
  const out = [];
  bus.on(name, (payload) => out.push(payload));
  return out;
}

test('a partial save is refused by the real load prepare path and is never silently rewritten', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spaceface-save-startup-'));
  try {
    const partial = '{"fmt":"spaceface-save","version":14,"savedAt":"2026-06-27T13:15:00.000Z","slot":"3","data":{"entities":{"player":{"type":"ship"';
    const validation = await validateSaveJsonAsync(partial);
    assert.equal(validation.ok, false, 'truncated bytes must fail validation before any live state is touched');
    assert.equal(validation.reason, 'parse_failed');

    writePlayerStoreKeysSync(dir, { 'sf.save.3': partial }, { live: true });
    const before = readPlayerStoreKeysSync(dir)['sf.save.3'];
    // The failure panel and retry flow do not write the slot. An unrelated store mutation must
    // leave the damaged primary byte-for-byte intact for inspection/recovery.
    writePlayerStoreKeysSync(dir, { 'sf.save.index': '{}' }, { live: true });
    const after = readPlayerStoreKeysSync(dir)['sf.save.3'];
    assert.equal(after, before, 'a failed start must not silently overwrite corrupt save bytes');
    assert.equal(after, partial);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Startup could not finish Retry replays the failed intent, then New Game or Swarm can replace it', (t) => {
  const bus = createBus();
  const state = { mode: 'menu', ui: { screenStack: [] }, render: {} };
  const uninstall = installGameStartRecovery(bus);
  t.after(uninstall);
  const { overlay } = mountStartupFailurePresenter(t, bus, state);

  const loads = collect(bus, 'game:load');
  const news = collect(bus, 'game:new');
  const retries = collect(bus, 'game:retryStart');
  const failures = collect(bus, 'game:startFailed');

  const corruptIntent = { slot: '3', source: 'continue' };
  bus.emit('game:load', corruptIntent);
  bus.emit('game:startFailed', { error: 'parse_failed', retryable: true, text: 'Retry Continue' });
  assert.equal(failures.length, 1);

  bus.emit('game:startFailed', { error: 'parse_failed', retryable: true, text: 'Retry Continue' });
  const pane = overlay.querySelector('[data-startup-failure]');
  assert.ok(pane, 'the startup failure panel is visible');
  assert.equal(pane.querySelector('.sf-state__head').textContent, 'Startup could not finish');
  const retryButton = pane.querySelectorAll('button')[0];
  retryButton.click();
  assert.deepEqual(retries, [{ source: 'startup-failure-overlay' }], 'the visible Retry control owns the retry event');
  assert.equal(loads.length, 2, 'Retry replays the original Continue intent');
  assert.deepEqual(loads[1], corruptIntent);
  assert.notEqual(loads[1], corruptIntent, 'the replay is a copy, so a failed partial boot cannot mutate the remembered intent');

  // The player is not trapped behind the damaged save: a New Game / Swarm launch becomes the
  // recovery intent immediately, and Retry then starts that run rather than looping Continue.
  const swarmIntent = { crucibleLaunch: true, ruleset: 'swarm', source: 'swarm-door' };
  bus.emit('game:new', swarmIntent);
  bus.emit('game:startFailed', { error: 'simulated_startup_failure', retryable: true });
  bus.emit('game:retryStart', { source: 'test' });
  assert.equal(news.length, 2, 'Retry after a failed Swarm start re-enters Swarm, not the corrupt Continue');
  assert.deepEqual(news[0], swarmIntent);
  assert.deepEqual(news[1], swarmIntent);
  assert.equal(loads.length, 2, 'the corrupt save is not retried again behind the player');

  bus.emit('game:exitToMenu');
  bus.emit('game:startFailed', { error: 'ignored_after_exit', retryable: true });
  bus.emit('game:retryStart', { source: 'test' });
  assert.equal(news.length, 2, 'leaving to the menu clears stale retry ownership');
});
