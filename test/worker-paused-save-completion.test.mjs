import test from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { readFileSync } from 'node:fs';
import { campaignStore } from './helpers/campaignStore.mjs';
import { saveWriterHarness } from './helpers/save-worker-bundle.mjs';
import { SimWorkerHost } from '../src/runtime/simWorkerChannel.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { laneRpc, laneSetMode, laneWriteSetting } from '../src/core/simLaneCommands.js';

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

function savedEconomy(envelope) {
  const sourceItems = envelope?.data?.cargo?.items;
  return {
    credits: Number(envelope?.data?.player?.credits),
    cargoItems: Object.fromEntries(Object.entries(sourceItems && typeof sourceItems === 'object' ? sourceItems : {})
      .filter(([id, quantity]) => typeof id === 'string' && Number.isFinite(quantity))
      .sort(([a], [b]) => a.localeCompare(b))),
  };
}

// Adapt only the Worker event surface. The browser worker, channel, save
// ports, writer and file store are the same ones used during play.
class BrowserWorker extends Worker {
  constructor() {
    const entry = new URL('../src/core/wholeSimBrowserWorker.js', import.meta.url).href;
    super(`
      const { parentPort } = require('node:worker_threads');
      // Initialize Undici before Rapier temporarily replaces Function.
      void globalThis.MessageEvent;
      globalThis.self = globalThis;
      globalThis.postMessage = (data, transfer) => parentPort.postMessage(data, transfer || []);
      const pending = [];
      parentPort.on('message', data => self.onmessage ? self.onmessage({ data }) : pending.push(data));
      import(${JSON.stringify(entry)}).then(() => {
        for (const data of pending) self.onmessage({ data });
      });
    `, { eval: true });
    this.on('message', data => this.onmessage?.({ data }));
    this.on('error', error => this.onerror?.({ error }));
  }
}

async function open(host) {
  const page = new SimWorkerHost(host);
  const channel = page.start({ WorkerImpl: BrowserWorker });
  const bus = createBus();
  const state = createGameState(4242);
  state.timeScale = 0;
  const lane = createSimLaneRuntime({ host: page, state, registry: {}, bus,
    flags: { lane: 'worker', warnings: [], sab: false },
    helpers: { scenarioContract: JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8')) },
  });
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

test('paused saves wait for the file receipt, preserve a prior generation on quota and reopen in a fresh worker',
  { timeout: 90000 }, async t => {
    const { request, store } = await campaignStore(t);
    const gate = Promise.withResolvers();
    let writing, full = false;
    const { host } = saveWriterHarness(t, { transport: async call => {
      if (call.op === 'write') {
        if (full) throw new Error('QuotaExceededError');
        writing = call;
        await gate.promise;
      }
      return request(call);
    } });
    const first = await open(host);
    const { bus, lane, state } = first;
    const completed = [], errors = [];
    bus.on('save:completed', row => completed.push(row));
    bus.on('save:error', row => errors.push(row));
    let saved;
    try {
      const boot = await laneRpc('newGameBoot', { opts: { seed: 4242 }, newGamePlus: null });
      assert.equal(boot.ok, true);
      laneSetMode(state, bus, 'paused');
      laneWriteSetting(state, 'timeScale', 0);
      await until(() => !lane.getDiagnostics().workerClockCommandInFlight, 'paused command acknowledgement');
      const before = await laneRpc('probeState');
      assert.equal(before.result.mode, 'paused');
      bus.emit('game:save', { slot: 'quick', label: 'Paused worker' });
      await until(() => writing || errors.length, 'writer request');
      assert.deepEqual(errors, []);
      assert.deepEqual(completed, []);
      assert.equal(writing.slot, 'quick');
      const folder = store.campaign(writing.campaignId);
      assert.equal(await folder.read('quick'), null);
      gate.resolve();
      await until(() => completed.length || errors.length, 'file receipt');
      assert.deepEqual(errors, []);
      assert.equal(completed[0].slot, 'quick');
      const row = await folder.read('quick');
      saved = JSON.parse(new TextDecoder().decode(row.payload));
      assert.equal(saved.data.entities.player.type, 'ship');
      assert.equal(saved.data.entities.player.id, state.playerId);
      assert.equal(saved.savedAt, completed[0].savedAt);
      full = true;
      bus.emit('game:save', { slot: 'quick', label: 'Rejected replacement' });
      await until(() => errors.length, 'quota failure');
      assert.equal(errors.length, 1);
      assert.equal(errors[0].reason, 'quota');
      assert.equal(completed.length, 1);
      assert.deepEqual(await folder.read('quick'), row);
      const after = await laneRpc('probeState');
      assert.equal(after.result.tick, before.result.tick);
      assert.equal(after.result.simTime, before.result.simTime);
      assert.equal(after.result.mode, 'paused');
    } finally {
      gate.resolve();
      await first.close();
    }
    full = false;
    const second = await open(host);
    try {
      let loaded, committed, failure;
      second.bus.on('save:loaded', row => { loaded = row; });
      second.bus.on('save:restoreCommitted', row => { committed = row; });
      second.bus.on('save:error', row => { failure = row; });
      second.bus.emit('game:load', { slot: 'latest' });
      await until(() => committed || failure, 'cold restore', 45000);
      assert.equal(failure, undefined);
      assert.match(committed.slot, /:quick$/);
      assert.equal(loaded.slot, committed.slot);
      assert.deepEqual(loaded.restoredEconomy, savedEconomy(saved));
      const player = saved.data.entities.player;
      assert.deepEqual(committed.restoredMotion.pos, { x: player.pos.x, z: player.pos.z });
      assert.deepEqual(committed.restoredMotion.vel, { x: player.vel.x, z: player.vel.z });
      second.state.entities.get(second.state.playerId).vel.x += 10;
      second.state.player.cargo.items.cmdty_ore_iron = 999;
      assert.equal(committed.restoredMotion.vel.x, player.vel.x);
      assert.deepEqual(loaded.restoredEconomy, savedEconomy(saved));
    } finally { await second.close(); }
  });
