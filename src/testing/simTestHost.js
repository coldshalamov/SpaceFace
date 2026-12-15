// Single-world fixtures keep synchronous access to state. Transition fixtures
// send the same commands to a fresh production worker and read detached data.
import { Worker, parentPort, workerData, threadId } from 'node:worker_threads';
import { newGameDoor } from '../core/newGameBoot.js';
import { defaultSettings } from '../core/defaultSettings.js';
import { createBrowserChannel, buildSimInitPayload } from '../runtime/simWorkerChannel.js';
import { createSimCommandRing, pushLaneCommand } from '../sim/runtime/simCommandChannel.js';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSimHost } from '../runtime/laneSimulationService.js';
import { installRealmFs, realmFsAvailable } from '../sim/runtime/simRealm.js';

// Node adapter duty (same seam scripts/test-kit/simHost.mjs installs): the
// production init reads the 47-A scenario contract off disk through the
// realm fs shim. Install it once unless the calling test already did.
if (!realmFsAvailable()) {
  installRealmFs({ readFileSync, resolve, root: resolve(dirname(fileURLToPath(import.meta.url)), '..', '..') });
}

// Both transports feed the production ring and acknowledge the last pack.
function directiveSender(tick, ready, beforeSend) {
  const ring = createSimCommandRing();
  let ackJournalEnd = ready.initRebuild?.end ?? 0;
  let directiveTick = 0;
  return async (steps = 0, ...commands) => {
    for (const command of commands) {
      if (command?.kind === 'input') ring.pushInput(command.input);
      else pushLaneCommand(ring, command);
    }
    const directive = { tick: ++directiveTick, steps, ackJournalEnd, commands: ring.drain() };
    beforeSend?.(directive, commands);
    const reply = await tick(directive);
    if (Number.isSafeInteger(reply.journalEnd)) ackJournalEnd = reply.journalEnd;
    return reply;
  };
}

async function bootRun(send, opts, newGamePlus) {
  const id = 'simtesthost-boot';
  const reply = await send(0,
    { kind: 'mode', mode: 'loading' },
    { kind: 'rpc', id, op: 'newGameBoot', args: { opts, newGamePlus } });
  const ack = reply.rpcAcks?.find(row => row.id === id);
  if (!ack?.ok || !ack.result?.ok) {
    throw new Error('sim test host boot refused: ' + JSON.stringify(ack)?.slice(0, 300));
  }
  return ack;
}

/**
 * Boot the production worker host in-process and step it by hand.
 *
 * @param {object} [options]
 * @param {number} [options.seed=47]
 * @param {{kind:'adventure'|'swarm', opts?:object}|null} [options.boot]
 *   Adventure boot by default (mode loading + newGameBoot rpc, the same
 *   staging scripts/test-kit/simHost.mjs uses); null boots nothing.
 * @param {boolean} [options.enterFlight=true] after an adventure boot, stage
 *   the flight mode command (and require the physics backend ready).
 * @param {object} [options.hostOptions] passed to createSimHost (onStep, ...).
 * @param {object} [options.initExtra] extra init directive fields.
 */
export async function createSimTestHost({
  seed = 47,
  boot = { kind: 'adventure' },
  enterFlight = true,
  hostOptions = undefined,
  initExtra = {},
} = {}) {
  const lane = createSimHost(hostOptions);
  const opts = boot?.kind === 'swarm' ? boot.opts : { seed };
  const door = boot ? newGameDoor(opts) : null;
  const ready = await lane.init({ profile: 'production', seed, door, ...initExtra });
  const host = {
    lane,
    host: lane.host,
    state: lane.host.state,
    bus: lane.host.bus,
    registry: lane.host.registry,
    runtime: lane.host.runtime,
    input: lane.host.registry && lane.host.registry.get ? lane.host.registry.get('input') : null,
    onDirective: null,
  };

  host.send = directiveSender(lane.tick, ready, (directive, commands) => {
    host.onDirective?.(directive, commands, host.state.timeScale);
  });
  host.step = (n = 1, ...commands) => host.send(n, ...commands);
  host.advance = host.step;

  // Live input injection: the same ingestLaneDomEvent seam the golden tape
  // driver feeds (gamepadFrame / cursorProjection / keydown descriptors).
  host.injectInput = (event) => {
    const input = host.registry && host.registry.get ? host.registry.get('input') : null;
    if (!input || typeof input.ingestLaneDomEvent !== 'function') {
      throw new Error('sim test host: live input system is unavailable');
    }
    return input.ingestLaneDomEvent(event);
  };

  host.dispose = () => {
    try { lane.shutdown(); } catch (_) { /* teardown */ }
  };
  host.close = host.dispose;

  if (!boot) return host;
  try {
    await bootRun(host.send, opts || {});
    if (enterFlight && boot.kind === 'adventure') {
      await host.send(0, { kind: 'mode', mode: 'flight' });
      if (host.state.physicsRuntime?.diagnostics?.sg02Ready !== true) {
        throw new Error('sim test host entered flight before SG-02 was ready');
      }
    }
  } catch (error) {
    host.dispose();
    throw error;
  }
  return host;
}

// Minimal Worker surface used by the production channel, including its boot
// queue, native receipt checks and rejection of outstanding calls on close.
class NodeSimWorker extends Worker {
  constructor(url) {
    super(url, { workerData: { simTestHost: url.href === import.meta.url } });
    this.on('message', data => this.onmessage?.({ data }));
    this.on('messageerror', error => this.onmessageerror?.(error));
    this.on('error', error => this.onerror?.({ error }));
    this.exited = new Promise(resolve => this.once('exit', code => {
      resolve();
      this.onerror?.({ error: new Error('sim worker exited: ' + code) });
    }));
  }
}

export function createSimTestChannel(workerUrl = new URL(import.meta.url)) {
  const channel = createBrowserChannel({ WorkerImpl: NodeSimWorker, url: workerUrl });
  let seq = 0;
  channel.onError(error => channel.release(error.message));
  channel.onMessage(msg => {
    const call = channel.pending.get(msg.seq);
    if (!call || (msg.kind !== 'error' && msg.kind !== call.expected)) return;
    channel.pending.delete(msg.seq);
    if (msg.kind === 'error') call.reject(new Error(msg.message));
    else call.resolve(msg);
  });
  function request(message, expected) {
    if (channel.closed) return Promise.reject(new Error('sim test channel closed'));
    const call = Promise.withResolvers();
    const id = ++seq;
    channel.pending.set(id, { ...call, expected });
    const timer = channel.schedule(() => {
      channel.pending.delete(id);
      call.reject(new Error('timed out waiting for sim worker ' + expected));
      channel.terminate();
    }, 90_000);
    try { channel.post({ ...message, seq: id }); }
    catch (error) { channel.pending.delete(id); call.reject(error); }
    return call.promise.finally(() => channel.cancel(timer));
  }
  async function dispose() {
    channel.terminate();
    await channel.raw.exited;
  }
  return { channel, request, dispose };
}

/**
 * One serial owner for cross-run tests. A cold comparison retires its worker
 * before allocating another. Each operation reads the current run at dispatch.
 * An optional worker module calls serveSimTestWorker to extend the digest.
 */
export function createSimTransitionHost({ workerUrl, seed = 47, prepareCount = 1 } = {}) {
  let current = null;
  let tail = Promise.resolve();
  let disposed = false;
  function serial(fn) {
    const result = tail.then(() => {
      if (disposed) throw new Error('sim transition host disposed');
      return fn();
    });
    tail = result.catch(() => {});
    return result;
  }
  function active() {
    if (!current) throw new Error('no active simulation worker');
    return current;
  }
  async function retire() {
    const previous = current;
    current = null;
    await previous?.dispose();
  }
  async function fresh(runSeed, start, door) {
    await retire();
    if (disposed) throw new Error('sim transition host disposed');
    const worker = current = createSimTestChannel(workerUrl);
    try {
      for (let i = 0; i < prepareCount; i++) await worker.request({ kind: 'prepare' }, 'prepared');
      const ready = await worker.request(buildSimInitPayload({
        seed: runSeed, door, settings: defaultSettings(), clockMode: 'explicit', shipInputSnapshots: true,
      }), 'ready');
      worker.send = directiveSender(directive => worker.request({ kind: 'tick', ...directive }, 'tickDone'), ready);
      const result = await start(worker);
      await worker.send(0, { kind: 'mode', mode: 'flight' });
      return result;
    } catch (error) {
      await retire();
      throw error;
    }
  }
  return {
    newGame(opts = {}, newGamePlus = null) {
      const runSeed = opts.seed ?? seed;
      return serial(() => fresh(runSeed, worker => bootRun(worker.send, { ...opts, seed: runSeed }, newGamePlus), newGameDoor(opts)));
    },
    load(bytes) {
      return serial(() => fresh(seed, worker => worker.request({ kind: 'fixtureLoad', bytes }, 'loaded'), 'campaign'));
    },
    save: () => serial(async () => (await active().request({ kind: 'fixtureSave' }, 'saved')).bytes),
    command: (...commands) => serial(() => active().send(0, ...commands)),
    step: (steps = 1, ...commands) => serial(() => active().send(steps, ...commands)),
    digest: () => serial(async () => (await active().request({ kind: 'fixtureDigest' }, 'digest')).value),
    async dispose() {
      // Interrupt a pending init or RPC instead of waiting behind its reply.
      disposed = true;
      await Promise.all([retire(), tail]);
    },
  };
}

// Node-only fixture operations stay outside the browser message surface.
// The client waits for a reply before sending another directive.
export async function serveSimTestWorker(observe) {
  globalThis.self = globalThis;
  globalThis.postMessage = (message, transfer) => parentPort.postMessage(message, transfer);
  globalThis.close = () => parentPort.close();
  const { currentWorkerHost } = await import('../core/wholeSimBrowserWorker.js');
  const { snapshotSimState } = await import('../core/simSnapshot.js');
  const { hashSnapshot, preparePhysicsBackend } = await import('../sim/runtime/simScenarioDriver.js');
  parentPort.on('messageerror', self.onmessageerror);
  parentPort.on('message', async data => {
    const { kind, seq } = data;
    try {
      const host = currentWorkerHost();
      if (kind === 'fixtureDigest') {
        const { state } = host;
        const value = {
          threadId, tick: state.tick, seed: state.meta.seed, mode: state.mode, ruleset: state.run?.ruleset,
          playerId: state.playerId, physicsReady: state.physicsRuntime?.diagnostics?.sg02Ready === true,
          hash: await hashSnapshot(snapshotSimState(state)),
          ...observe?.(host.runtime),
        };
        self.postMessage({ kind: 'digest', seq, value });
      } else if (kind === 'fixtureSave') {
        const envelope = host.registry.get('save').serialize('quick');
        const bytes = new TextEncoder().encode(JSON.stringify(envelope));
        self.postMessage({ kind: 'saved', seq, bytes }, [bytes.buffer]);
      } else if (kind === 'fixtureLoad') {
        const envelope = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data.bytes));
        if (!await host.registry.get('save').loadEnvelope(envelope, 'quick')) throw new Error('save envelope refused');
        await preparePhysicsBackend(host.registry, host.state, 'rapier-dynamic', {
          reset: true, sg02Snapshot: envelope.data.physics,
        });
        self.postMessage({ kind: 'loaded', seq, tick: host.state.tick });
      } else {
        self.onmessage({ data });
      }
    } catch (error) {
      self.postMessage({ kind: 'error', seq, message: error.message });
    }
  });
}

if (workerData?.simTestHost) await serveSimTestWorker();
