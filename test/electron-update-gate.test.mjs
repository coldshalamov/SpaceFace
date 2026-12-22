import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { configureAutoUpdate } = require('../electron/autoUpdate.cjs');

const settle = async () => { for (let i = 0; i < 4; i += 1) await new Promise((r) => setImmediate(r)); };

function rig({ response = 0, atTitle = () => true, packaged = true } = {}) {
  const updater = new EventEmitter();
  updater.checkForUpdates = async () => {};
  updater.installs = 0;
  updater.quitAndInstall = () => { updater.installs += 1; };
  const receipts = [];
  const dialogs = [];
  const restarts = [];
  const polls = [];
  const gate = { atTitle };
  const api = configureAutoUpdate({
    appApi: { isPackaged: packaged },
    receipt: (name, data) => receipts.push({ name, ...data }),
    dialogApi: { async showMessageBox(parent, options) { dialogs.push(options); return { response }; } },
    browserWindowApi: { getAllWindows: () => [{}] },
    requestRestart(win, install) { restarts.push(win); install(); },
    updaterModule: { autoUpdater: updater },
    checkForUpdates: false,
    isAtTitle: () => gate.atTitle(),
    schedule: {
      setInterval(fn) { const h = { fn, cleared: false }; polls.push(h); return h; },
      clearInterval(h) { h.cleared = true; },
    },
  });
  const tick = async (n = 1) => { for (let i = 0; i < n; i += 1) { for (const p of polls) if (!p.cleared) p.fn(); await settle(); } };
  const names = (n) => receipts.filter((r) => r.name === n);
  return { updater, receipts, dialogs, restarts, polls, gate, api, tick, names };
}

test('update offer waits for the title: download away from the title shows nothing', async () => {
  const r = rig({ atTitle: () => false });
  r.updater.emit('update-downloaded', { version: '1.0.1' });
  await r.tick(5);
  assert.equal(r.dialogs.length, 0);
  assert.equal(r.names('update-offer-waiting').length, 1);
  assert.equal(r.api.pending(), '1.0.1');
});

test('update offer waits for the title: one title tick is a flicker, not an offer', async () => {
  const seq = [true, false, false];
  const r = rig({ atTitle: () => seq.shift() ?? false });
  r.updater.emit('update-downloaded', { version: '1.0.1' });
  await r.tick(3);
  assert.equal(r.dialogs.length, 0);
});

test('update offer waits for the title: two title ticks open exactly one box and stop the poll', async () => {
  const r = rig({ response: 1 });
  r.updater.emit('update-downloaded', { version: '1.0.1' });
  await r.tick(4);
  assert.equal(r.dialogs.length, 1);
  assert.ok(r.polls.every((p) => p.cleared));
  assert.equal(r.names('update-offered').length, 1);
});

test('update offer waits for the title: Later never installs and keeps install-on-quit', async () => {
  const r = rig({ response: 1 });
  r.updater.emit('update-downloaded', { version: '1.0.1' });
  await r.tick(6);
  assert.equal(r.updater.installs, 0);
  assert.equal(r.updater.autoInstallOnAppQuit, true);
  assert.equal(r.dialogs.length, 1);
});

test('update offer waits for the title: Restart at the title asks for one restart', async () => {
  const r = rig({ response: 0 });
  r.updater.emit('update-downloaded', { version: '1.0.1' });
  await r.tick(2);
  assert.equal(r.restarts.length, 1);
  assert.equal(r.updater.installs, 1);
});

test('update offer waits for the title: Restart after leaving the title is treated as Later', async () => {
  const state = { n: 0 };
  // true, true (offer), then false when the answer is checked
  const r = rig({ response: 0, atTitle: () => (state.n++ < 2) });
  r.updater.emit('update-downloaded', { version: '1.0.1' });
  await r.tick(2);
  assert.equal(r.restarts.length, 0);
  assert.equal(r.updater.installs, 0);
  assert.equal(r.names('update-install-deferred')[0]?.reason, 'left-title');
});

test('update offer waits for the title: a throwing probe never prompts', async () => {
  const r = rig({ atTitle: () => { throw new Error('boom'); } });
  r.updater.emit('update-downloaded', { version: '1.0.1' });
  await r.tick(5);
  assert.equal(r.dialogs.length, 0);
});

test('update offer waits for the title: unpackaged builds never poll', () => {
  const r = rig({ packaged: false });
  assert.equal(r.api.enabled, false);
  assert.equal(r.polls.length, 0);
});

test('a friend build asks no feed: the updater module is never loaded', () => {
  let loads = 0;
  const loadUpdater = () => { loads += 1; return null; };
  const friend = configureAutoUpdate({ appApi: { isPackaged: true }, distribution: 'friend', loadUpdater });
  assert.deepEqual(friend, { enabled: false, reason: 'friend-build' });
  assert.equal(loads, 0);
  const direct = configureAutoUpdate({ appApi: { isPackaged: true }, distribution: 'direct', loadUpdater });
  assert.equal(direct.reason, 'module-missing', 'the direct build still goes looking for its updater');
  assert.equal(loads, 1);
});

test('update offer waits for the title: same version is offered once, a newer one again', async () => {
  const r = rig({ response: 1 });
  r.updater.emit('update-downloaded', { version: '1.0.1' });
  await r.tick(2);
  r.updater.emit('update-downloaded', { version: '1.0.1' });
  await r.tick(4);
  assert.equal(r.dialogs.length, 1);
  r.updater.emit('update-downloaded', { version: '1.0.2' });
  await r.tick(2);
  assert.equal(r.dialogs.length, 2);
});
