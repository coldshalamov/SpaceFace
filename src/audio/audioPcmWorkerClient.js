// Main-thread client for audioPcmWorker.js: one lazily spawned module worker serving both
// composed-bed primes and bark renders, so neither render runs sample-by-sample on the main
// thread in play. Requests resolve null when no worker is available (headless tests, a host
// without module workers) — callers keep their existing non-PCM fallbacks (oscillator carrier
// for beds, the register sample voice for barks); there is deliberately no main-thread render
// fallback. A worker error or timeout fails the pending requests with null and the next
// request respawns a fresh worker.
import { freshWorkerUrl, runtimeWorkerUrl } from '../core/runtimeWorkerUrls.js';

const REQUEST_TIMEOUT_MS = 15000;

export function createAudioPcmWorkerClient(options = {}) {
  const WorkerImpl = Object.hasOwn(options, 'WorkerImpl') ? options.WorkerImpl : globalThis.Worker;
  const workerUrl = Object.hasOwn(options, 'workerUrl')
    ? options.workerUrl
    : defaultWorkerUrl();
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
    ? options.timeoutMs
    : REQUEST_TIMEOUT_MS;
  const setTimer = options.setTimer || setTimeout;
  const clearTimer = options.clearTimer || clearTimeout;
  let worker = null;
  let nextId = 1;
  const pending = new Map();

  function defaultWorkerUrl() {
    try { return runtimeWorkerUrl('audioPcm', import.meta.url); }
    catch (_) { return null; }
  }

  function settle(id, pcm) {
    const entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    clearTimer(entry.timer);
    entry.resolve(pcm);
  }

  function failAll() {
    for (const id of [...pending.keys()]) settle(id, null);
    if (worker) {
      try { worker.terminate(); } catch (_) { /* already gone */ }
      worker = null;
    }
  }

  function spawn() {
    if (typeof WorkerImpl !== 'function' || !workerUrl) return false;
    try {
      worker = new WorkerImpl(freshWorkerUrl(workerUrl), { name: 'spaceface-audio-pcm', type: 'module' });
    } catch (_) {
      worker = null;
      return false;
    }
    worker.addEventListener('message', (event) => {
      const data = event?.data || {};
      if (data.ok === true) {
        const pcm = data.kind === 'band' || data.kind === 'orbit' ? data.pcm : data.kind === 'bed'
          ? (data.pcm instanceof Float32Array ? data.pcm : new Float32Array(data.pcm || []))
          : (data.pcm instanceof Float64Array ? data.pcm : new Float64Array(data.pcm || []));
        settle(data.id, pcm);
      } else {
        settle(data.id, null);
      }
    });
    worker.addEventListener('error', () => failAll());
    worker.addEventListener('messageerror', () => failAll());
    return true;
  }

  function request(message) {
    if (!worker && !spawn()) return Promise.resolve(null);
    const id = nextId++;
    return new Promise((resolve) => {
      const timer = setTimer(() => {
        if (!pending.has(id)) return;
        pending.delete(id);
        resolve(null);
        failAll();
      }, timeoutMs);
      pending.set(id, { resolve, timer });
      try {
        worker.postMessage({ ...message, id });
      } catch (_) {
        settle(id, null);
      }
    });
  }

  return {
    requestOrbitPcm(place, role) {
      return request({ kind: 'orbit', place, role });
    },
    requestBarkPcm(resolved) {
      if (!resolved) return Promise.resolve(null);
      return request({ kind: 'bark', resolved, sampleRate: 16000 });
    },
    requestBedPcm(bedId) {
      if (typeof bedId !== 'string' || !bedId) return Promise.resolve(null);
      return request({ kind: 'bed', bedId });
    },
    requestBandPcm(voice, drawn) {
      return request({ kind: 'band', voice, drawn });
    },
    dispose() {
      failAll();
    },
  };
}

let sharedClient = null;

/** Process-wide client shared by the bed and bark PCM caches. */
export function sharedAudioPcmWorkerClient() {
  if (!sharedClient) sharedClient = createAudioPcmWorkerClient();
  return sharedClient;
}

/** Test seam: replace the shared client (pass null to restore the lazy real one). */
export function configureSharedAudioPcmWorkerClient(client) {
  const previous = sharedClient;
  sharedClient = client || null;
  if (previous && previous !== client && typeof previous.dispose === 'function') {
    previous.dispose();
  }
  return sharedClient;
}
