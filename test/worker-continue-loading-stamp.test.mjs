// Continue on the live route: the real page forwarder, the real browser sim worker and a real saved
// file. The worker restores for a page that owns the finalizer, so its sector:enter must reach the
// page stamped 'loading' (stamped 'menu', the renderer takes it for an in-flight arrival), and the
// page's ordinary flight command must still end the load in flight.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { campaignStore } from './helpers/campaignStore.mjs';
import { saveWriterHarness } from './helpers/save-worker-bundle.mjs';
import { SimWorkerHost } from '../src/runtime/simWorkerChannel.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { laneRpc, laneSetMode } from '../src/core/simLaneCommands.js';

import scenarioContract from '../src/data/scenarios/47a.scenario.json' with { type: 'json' };

function until(predicate, label, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const poll = () => {
      if (predicate()) return resolve();
      if (Date.now() >= deadline) return reject(new Error(`timed out waiting for ${label}`));
      setTimeout(poll, 5);
    };
    poll();
  });
}

async function untilProbe(predicate, label, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    last = (await laneRpc('probeState')).result;
    if (predicate(last)) return last;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw new Error(`timed out waiting for ${label}: ${JSON.stringify(last?.render ?? last)}`);
}

class BrowserWorker extends Worker {
  constructor() {
    // Initialize Node's lazy MessageEvent before Rapier replaces Function.
    const entry = new URL('./fixtures/whole-sim-browser-worker-thread.mjs', import.meta.url);
    super(`void globalThis.MessageEvent; import(${JSON.stringify(entry.href)})`, { eval: true });
    this.on('message', data => this.onmessage?.({ data }));
    this.on('error', error => this.onerror?.({ error }));
  }
}

// A fresh worker and a page still on the title, as a new tab is.
async function openTitle(host) {
  const page = new SimWorkerHost(host);
  const channel = page.start({ WorkerImpl: BrowserWorker });
  const bus = createBus();
  const state = createGameState(4242);
  state.timeScale = 0;
  const lane = createSimLaneRuntime({ host: page, state, registry: {}, bus,
    flags: { lane: 'worker', warnings: [], sab: false }, helpers: { scenarioContract } });
  const pump = setInterval(() => {
    if (!lane.runner.isClosed()) lane.runner.prepareWithoutAdvance();
  }, 10);
  async function close() {
    clearInterval(pump);
    const stopped = new Promise(resolve => channel.raw.once('exit', resolve));
    page.dispose();
    if (channel.raw.threadId !== -1) await stopped;
  }
  try { await lane.readyPromise; }
  catch (error) { await close(); throw error; }
  return { bus, state, lane, close };
}

test('Continue from the title enters its sector stamped loading and then reaches flight',
  { timeout: 90000 }, async t => {
    const { request } = await campaignStore(t);
    const { host } = saveWriterHarness(t, { transport: request });

    const first = await openTitle(host);
    try {
      const completed = [];
      first.bus.on('save:completed', row => completed.push(row));
      assert.equal((await laneRpc('newGameBoot', { opts: { seed: 4242 }, newGamePlus: null })).ok, true);
      laneSetMode(first.state, first.bus, 'flight');
      first.bus.emit('game:save', { slot: 'quick', label: 'Continue me' });
      await until(() => completed.length, 'file receipt');
    } finally { await first.close(); }

    const second = await openTitle(host);
    try {
      const { bus, state } = second;
      assert.equal(state.mode, 'menu');
      assert.equal((await laneRpc('probeState')).result.mode, 'menu');
      const entered = [], modes = [];
      let committed, failure;
      bus.on('sector:enter', () => entered.push(state.mode));
      bus.on('mode:changed', payload => modes.push(payload.mode));
      bus.on('save:restoreCommitted', row => { committed = row; });
      bus.on('save:error', row => { failure = row; });
      bus.emit('game:load', { slot: 'latest' });
      await until(() => committed || failure, 'cold restore', 45000);
      assert.equal(failure, undefined);
      assert.deepEqual(entered, ['loading']);
      assert.deepEqual(modes, ['loading'], 'one loading edge, and no flight before the page admits it');
      const restored = (await laneRpc('probeState')).result;
      assert.equal(restored.mode, 'loading');
      assert.equal(restored.render?.sectorShellAdmission, false, 'restore leaves no arrival hold in the sim');

      // A page hold sampled from a stale restore path must not freeze the restored take-off.
      state.render.loadSession = { holds: { sectorShellAdmission: true } };
      await new Promise(resolve => setTimeout(resolve, 250));
      assert.equal((await laneRpc('probeState')).result.render?.sectorShellAdmission, false,
        'the sim refuses an arrival hold while it is restoring/loading');
      state.render.loadSession.holds.sectorShellAdmission = false;
      await untilProbe(row => row.render?.sectorShellAdmission === false, 'loading hold released');

      // What main.js sends once its visual and physics gates have passed.
      laneSetMode(state, bus, 'flight');
      await until(() => state.mode === 'flight', 'flight admission');
      assert.equal((await laneRpc('probeState')).result.mode, 'flight');

      // A real in-flight arrival hold still reaches the sim and its release clears it.
      state.render.loadSession.holds.sectorShellAdmission = true;
      await untilProbe(row => row.render?.sectorShellAdmission === true, 'in-flight arrival hold applied');
      state.render.loadSession.holds.sectorShellAdmission = false;
      await untilProbe(row => row.render?.sectorShellAdmission === false, 'in-flight arrival hold released');
    } finally { await second.close(); }
  });
