// Main-thread client for audioPcmWorker.js, so no PCM render runs sample-by-sample on the main
// thread in play. Two lanes, each with its own lazily spawned worker: speech, and everything that
// belongs to the music. A bark waits 150 ms at most for its body and one orbit part can take twice
// that, so speech never stands behind one. The first music request also starts the speech worker,
// which has it loaded before anyone speaks.
//
// Requests resolve null when no worker is available (headless tests, a host without module
// workers) — callers keep their existing non-PCM fallbacks (oscillator carrier for beds, the
// register sample voice for barks). A lane posts one request at a time. A request that fails or
// takes too long settles null by itself and the next one goes on, to a fresh worker if the old one
// hung; a worker that dies takes its lane's queue with it, because the script itself is broken.
import { freshWorkerUrl, runtimeWorkerUrl } from '../core/runtimeWorkerUrls.js';
import { dedupWarn } from '../core/warnDedup.js';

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
  let nextId = 1;

  function defaultWorkerUrl() {
    try { return runtimeWorkerUrl('audioPcm', import.meta.url); }
    catch (_) { return null; }
  }

  function createLane(name) {
    let worker = null;
    let current = null; // { id, message, resolve, timer }
    const queue = [];

    const report = (what, error) => dedupWarn(`audio worker ${what}`, `[audio] worker failed: ${what}`, error);

    function stop() {
      try { worker?.terminate(); } catch (_) { /* already gone */ }
      worker = null;
    }

    function settle(pcm) {
      const done = current;
      current = null;
      clearTimer(done.timer);
      done.resolve(pcm);
      pump();
    }

    function failAll() {
      stop();
      const lost = current ? [current, ...queue] : [...queue];
      if (current) clearTimer(current.timer);
      current = null;
      queue.length = 0;
      for (const entry of lost) entry.resolve(null);
    }

    function spawn() {
      if (worker) return true;
      if (typeof WorkerImpl !== 'function' || !workerUrl) return false;
      let made;
      try {
        made = new WorkerImpl(freshWorkerUrl(workerUrl), { name: `spaceface-audio-${name}`, type: 'module' });
      } catch (error) {
        report(name, error);
        return false;
      }
      worker = made;
      made.addEventListener('message', (event) => {
        const data = event?.data || {};
        if (worker !== made || data.id !== current?.id) return;
        if (data.ok === true) settle(received(data));
        else {
          report(current.message.kind, new Error(String(data.error || 'no reason given')));
          settle(null);
        }
      });
      const died = (event) => {
        if (worker !== made) return;
        report(name, event?.error || new Error(event?.message || 'the worker stopped'));
        failAll();
      };
      made.addEventListener('error', died);
      made.addEventListener('messageerror', died);
      return true;
    }

    function pump() {
      if (current || !queue.length) return;
      if (!spawn()) { failAll(); return; }
      current = queue.shift();
      const entry = current;
      entry.timer = setTimer(() => {
        if (current !== entry) return;
        report(entry.message.kind, new Error(`no answer in ${timeoutMs} ms`));
        stop();
        settle(null);
      }, timeoutMs);
      try {
        worker.postMessage({ ...entry.message, id: entry.id });
      } catch (error) {
        report(entry.message.kind, error);
        settle(null);
      }
    }

    return {
      spawn,
      failAll,
      request(message) {
        return new Promise((resolve) => {
          queue.push({ id: nextId++, message, resolve, timer: null });
          pump();
        });
      },
    };
  }

  function received({ kind, pcm }) {
    if (kind === 'band' || kind === 'orbit') return pcm;
    const Samples = kind === 'bed' ? Float32Array : Float64Array;
    return pcm instanceof Samples ? pcm : new Samples(pcm || []);
  }

  const music = createLane('music');
  const speech = createLane('speech');
  const requestMusic = (message) => {
    speech.spawn();
    return music.request(message);
  };

  return {
    requestOrbitPcm(place, role) {
      return requestMusic({ kind: 'orbit', place, role });
    },
    requestBarkPcm(resolved) {
      if (!resolved) return Promise.resolve(null);
      return speech.request({ kind: 'bark', resolved, sampleRate: 16000 });
    },
    requestBedPcm(bedId) {
      if (typeof bedId !== 'string' || !bedId) return Promise.resolve(null);
      return requestMusic({ kind: 'bed', bedId });
    },
    requestBandPcm(voice, drawn) {
      return requestMusic({ kind: 'band', voice, drawn });
    },
    dispose() {
      music.failAll();
      speech.failAll();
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
