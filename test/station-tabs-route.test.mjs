import assert from 'node:assert/strict';
import test from 'node:test';
import { installCspSafePlaywrightPolling } from '../scripts/lib/playwrightCspPolling.mjs';
import { dockFromPlayableFlight, readMarketHitbox, stationTabsProfile } from '../scripts/lib/stationTabsRoute.mjs';

import { bootstrapProfileSettingsBeforeRegistry } from '../src/core/graphicsProfileBootstrap.js';

test('the station motion check boots with an explicit System preference', () => {
  function boot(profile) {
    const state = { settings: {} };
    bootstrapProfileSettingsBeforeRegistry(state, { getItem: () => JSON.stringify(profile) });
    return state.settings.accessibility.motionPreference;
  }
  const profile = stationTabsProfile();
  assert.equal(boot(profile), 'system');
  delete profile.settings.accessibility.motionDefaultVersion;
  assert.equal(boot(profile), 'full', 'the legacy seed would silently disable the OS switch');
});

test('first dock waits for playable flight and propagates a rejected launch without docking', async t => {
  const session = { paint: { firstPlayableFrameAt: 0 }, veil: { holdsSim: true } };
  const state = {
    mode: 'flight', playerId: 1, entities: new Map([[1, { alive: true, hull: 1, mesh: {} }]]),
    render: { loadSession: session, worldSubmittedFrames: 0 },
    entityList: [
      { type: 'station', data: { stationId: 'gate', isGate: true } },
      { type: 'station', data: { stationId: 'helios' } },
    ],
  };
  const events = [];
  let step = 0;
  globalThis.window = { SF: { state, bus: { emit: (...args) => events.push([step, ...args]) } } };
  globalThis.document = {
    querySelector: () => null,
    getElementById: id => id === 'screens' ? { getAttribute: () => 'true' }
      : { classList: { contains: () => step >= 2 } },
  };
  globalThis.getComputedStyle = () => ({ display: 'flex' });
  t.after(() => { delete globalThis.window; delete globalThis.document; delete globalThis.getComputedStyle; });
  const page = installCspSafePlaywrightPolling({
    evaluate: (fn, arg) => fn(arg),
    waitForTimeout() {
      if (++step === 1) state.render.worldSubmittedFrames = session.paint.firstPlayableFrameAt = 1;
      if (step === 3) session.veil.holdsSim = false;
    },
  });
  assert.deepEqual(await dockFromPlayableFlight(page, 1000), { stationId: 'helios' });
  assert.deepEqual(events, [[3, 'dock:docked', { stationId: 'helios' }]]);
  document.querySelector = () => ({ getAttribute: () => 'launch rejected' });
  await assert.rejects(dockFromPlayableFlight(page, 1000), /launch rejected/);
  assert.equal(events.length, 1);
});

test('Market owns its centre only once the overlay lifts, even if its hitbox moved during docking', t => {
  const box = { x: 416.953125, y: 835.40625, width: 195.625, height: 64.59375 };
  const icon = {};
  const tile = { getBoundingClientRect: () => box, contains: node => node === tile || node === icon };
  let hit = { tagName: 'DIV', id: 'boot-overlay', className: '' };
  let point;
  globalThis.document = {
    querySelector: () => tile,
    elementFromPoint(x, y) { point = [x, y]; return hit; },
  };
  t.after(() => { delete globalThis.document; });
  assert.equal(readMarketHitbox(), false);
  assert.deepEqual(point, [514.765625, 867.703125]);
  assert.equal(readMarketHitbox(true).blocker.id, 'boot-overlay');
  hit = { id: 'sf-dock-overlay' };
  assert.equal(readMarketHitbox(), false);
  box.x += 8;
  hit = icon;
  assert.deepEqual(readMarketHitbox(), box);
  assert.deepEqual(point, [522.765625, 867.703125]);
  hit = null;
  assert.equal(readMarketHitbox(), false);
});
