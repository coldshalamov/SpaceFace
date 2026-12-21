// The shared decode budget owns both queue priority and peak-byte admission.
// A worker owns only a dispatched GLB. Losing a transferred input asks the
// loader to re-fetch it, while cancellation never launches a fallback parse.
import { activeDecodeClass, sharedDecodeTaskBudget } from './decodeTasks.js';
import { freshWorkerUrl, runtimeWorkerUrl } from '../core/runtimeWorkerUrls.js';

const WORKER_NAME = 'spaceface-glb-prepass';
const REQUEST_TIMEOUT_MS = 20_000;
const QUEUE_TIMEOUT_MS = 120_000;
// Decode workers cost a resident V8 isolate and decoder heap even when idle, but an idle trim
// retires them during a menu dwell or between the load's own streams and makes the next GLB pay
// worker start-up on a presented frame — the same reasoning that keeps the KTX2 pool resident
// (assetLoader.js). Hosts that explicitly want the trim pass idleTrimMs.
const IDLE_TRIM_MS = 0;

function defaultWorkerUrl() {
  try { return runtimeWorkerUrl('prepass', import.meta.url); }
  catch (_) { return null; }
}

// Resource verification already parsed the GLB header. Count each output
// view once, regardless of accessor aliases. meshopt's WASM sbrk scratch is
// reused serially and rounds each target count up to four (see decode()).
export function glbDecodePeakBytes(glb, json, keepPositions = true) {
  // Reads honour a view's own span without copying it; an ArrayBuffer input
  // keeps byteOffset 0, so every offset below is unchanged for that caller.
  const bytes = ArrayBuffer.isView(glb) ? new Uint8Array(glb.buffer, glb.byteOffset, glb.byteLength) : new Uint8Array(glb);
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (header.byteLength < 20 || header.getUint32(0, true) !== 0x46546c67) return bytes.byteLength;
  const jsonLength = header.getUint32(12, true);
  json ??= JSON.parse(new TextDecoder().decode(new Uint8Array(bytes.buffer, bytes.byteOffset + 20, jsonLength)));
  let output = 0, scratch = 2 * jsonLength;
  const usedViews = new Set((json.accessors || []).map(a => a.bufferView));
  if (keepPositions) {
    const positions = new Set();
    for (const mesh of json.meshes || []) {
      for (const primitive of mesh.primitives || []) positions.add(primitive.attributes?.POSITION);
    }
    for (const index of positions) {
      const accessor = json.accessors?.[index];
      const stride = json.bufferViews?.[accessor?.bufferView]?.byteStride;
      // A dense retained position is never larger than its strided source.
      if (stride) output += accessor.count * stride;
    }
  }
  for (const [index, view] of (json.bufferViews || []).entries()) {
    const spec = view.extensions?.EXT_meshopt_compression || view.extensions?.KHR_meshopt_compression;
    if (spec && spec.buffer === 0) {
      output += spec.count * spec.byteStride;
      scratch = Math.max(scratch, spec.byteLength + Math.ceil(spec.count / 4) * 4 * spec.byteStride);
    } else if (view.buffer === 0 && usedViews.has(index)) {
      output += view.byteLength;
    }
  }
  for (const index of new Set((json.images || []).map(image => image.bufferView))) {
    const view = json.bufferViews?.[index];
    if (view?.buffer === 0 && !Object.keys(view.extensions || {}).length) output += view.byteLength;
  }
  return bytes.byteLength + scratch + output;
}

// The transferable span of a handoff: the backing buffer itself when it is
// exactly the view (zero copied bytes, uniquely owned by the caller hand-off),
// otherwise one exact copy of the view's span. A partial buffer is never
// transferred, so no prefix/suffix bytes ride along and the caller's larger
// buffer is never detached by a sub-span decode.
function exactSpanBuffer(input) {
  if (input instanceof ArrayBuffer || !ArrayBuffer.isView(input)) return input;
  const { buffer, byteOffset, byteLength } = input;
  if (buffer instanceof ArrayBuffer && byteOffset === 0 && byteLength === buffer.byteLength) return buffer;
  return new Uint8Array(buffer, byteOffset, byteLength).slice().buffer;
}

export function createGlbPrepasser(options = {}) {
  const WorkerImpl = Object.hasOwn(options, 'WorkerImpl') ? options.WorkerImpl : globalThis.Worker;
  const workerUrl = options.workerUrl || defaultWorkerUrl();
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : REQUEST_TIMEOUT_MS;
  const queueTimeoutMs = Number.isFinite(options.queueTimeoutMs) ? options.queueTimeoutMs : QUEUE_TIMEOUT_MS;
  const idleTrimMs = Number.isFinite(options.idleTrimMs) ? options.idleTrimMs : IDLE_TRIM_MS;
  const setTimer = options.setTimer || setTimeout, clearTimer = options.clearTimer || clearTimeout;
  const budget = options.budget || sharedDecodeTaskBudget();
  const workers = [], pending = new Set();
  let unavailable = typeof WorkerImpl !== 'function' || !workerUrl, nextId = 1;
  let idleTrimTimer = null;

  const passthrough = glb => ({ glb, bufferViews: null, sourceBytes: null });
  const finish = (job, result, error = null) => {
    if (!pending.delete(job)) return;
    clearTimer(job.timer);
    job.signal?.removeEventListener('abort', job.cancel);
    job.controller.abort();
    if (job.worker) job.worker.current = null;
    if (job.release && result && job.holdBytes && job.release.workerDone) {
      job.release.workerDone();
      result.releaseBytes = job.release;
    } else {
      job.release?.();
    }
    if (error) job.reject(error);
    else job.resolve(result);
    if (!pending.size && workers.length) scheduleIdleTrim();
  };
  // One shortened-span predicate for every loss verdict (dispatch, queue
  // timer, settleLost): a handoff span whose ArrayBuffer length no longer
  // matches spanBytes (detached to 0, or resizable-shortened to a nonzero
  // prefix) settles lost for loader refetch, never passthrough. spanBytes is
  // null for non-ArrayBuffer spans (e.g. SharedArrayBuffer), which have no
  // exact-length handoff to violate and pass through intact when nonzero.
  const spanShortened = job => job.spanBytes !== null && job.glb instanceof ArrayBuffer && job.glb.byteLength !== job.spanBytes;
  const settleLost = job => finish(job, spanShortened(job) ? null : job.glb?.byteLength > 0 ? passthrough(job.glb) : null);
  const trimIdleWorkers = () => {
    let retired = 0;
    if (pending.size > 0) return { retired, instantiated: workers.length };
    for (let i = workers.length - 1; i >= 0; i--) {
      const worker = workers[i];
      if (worker.current) continue;
      try { worker.object.terminate(); } catch (_) { /* already gone */ }
      workers.splice(i, 1);
      retired += 1;
    }
    return { retired, instantiated: retired + workers.length };
  };
  const scheduleIdleTrim = () => {
    if (idleTrimMs <= 0 || unavailable || idleTrimTimer !== null) return;
    idleTrimTimer = setTimer(() => {
      idleTrimTimer = null;
      if (!unavailable && workers.some((worker) => !worker.current) && pending.size === 0) {
        trimIdleWorkers();
      }
      if (!unavailable && workers.length > 0) scheduleIdleTrim();
    }, idleTrimMs);
  };
  const retire = () => {
    unavailable = true;
    if (idleTrimTimer !== null) { clearTimer(idleTrimTimer); idleTrimTimer = null; }
    for (const worker of workers.splice(0)) {
      try { worker.object.terminate(); } catch (_) { /* already gone */ }
    }
    for (const job of pending) settleLost(job);
  };
  const removeWorker = (worker) => {
    const index = workers.indexOf(worker);
    if (index < 0) return false;
    workers.splice(index, 1);
    try { worker.object.terminate(); } catch (_) { /* already gone */ }
    return true;
  };
  // One bad isolate loses only the GLB it was handed. While another instantiated
  // worker remains the pool stays available and only that worker's current job
  // settles lost; losing the last worker is the pool-wide retirement above.
  // Removing first (never proactively respawning here) means the budget grant
  // freed by settleLost dispatches queued work on a survivor or a fresh worker.
  const failWorker = (worker) => {
    if (!workers.includes(worker)) return;
    if (workers.length < 2) { retire(); return; }
    const job = worker.current;
    removeWorker(worker);
    if (job) settleLost(job);
  };
  const spawn = () => {
    let object;
    try { object = new WorkerImpl(freshWorkerUrl(workerUrl), { name: WORKER_NAME, type: 'module' }); }
    catch (_) { retire(); return false; }
    const worker = { object, current: null };
    object.addEventListener('message', event => {
      if (!workers.includes(worker)) return; // late reply from a removed isolate
      const data = event?.data || {}, job = worker.current;
      if (!job || data.id !== job.id) return;
      if (data.ok === true) finish(job, {
        glb: data.glb, bufferViews: new Map(data.decoded || []), sourceBytes: new Map(data.images || []),
        attributes: data.attributes || [],
      });
      else finish(job, data.glb ? passthrough(data.glb) : null);
    });
    const failed = () => failWorker(worker);
    object.addEventListener('error', event => { event?.preventDefault?.(); failed(); });
    object.addEventListener('messageerror', failed);
    workers.push(worker);
    return worker;
  };
  const dispatch = (job, release) => {
    if (!pending.has(job)) { release(); return; }
    job.release = release;
    try {
      if (job.isLive && !job.isLive()) { finish(job, null); return; }
      // A replacement owner may have transferred/shortened this exact span
      // while queued: settle lost without touching a worker — never post a
      // detached (or otherwise shortened) buffer and never expose it.
      if (spanShortened(job)) {
        finish(job, null);
        return;
      }
      const worker = workers.find(w => !w.current) || spawn();
      if (!worker) return; // spawn failure retired all pending requests
      worker.current = job;
      job.worker = worker;
      clearTimer(job.timer);
      job.timer = timeoutMs > 0 ? setTimer(() => {
        // Capture this dispatch: a stale timer for a finished job must not
        // retire the same isolate while it is serving its next job.
        if (!pending.has(job) || job.worker !== worker || worker.current !== job) return;
        failWorker(worker);
      }, timeoutMs) : null;
      worker.object.postMessage({ id: job.id, glb: job.glb, keepPositions: job.keepPositions }, [job.glb]);
    } catch (error) {
      if (job.worker) settleLost(job);
      else finish(job, null, error);
    }
  };
  const prepasser = {
    get usingWorker() { return !unavailable && workers.length > 0; },
    promote(token, decodeClass) { return budget.promote(decodeClass, token); },
    prepass(glb, request = {}) {
      const { signal, token, isLive, holdBytes, keepPositions = false } = request;
      if (signal?.aborted) return Promise.reject(signal.reason);
      if (unavailable) return Promise.resolve(passthrough(glb));
      return new Promise((resolve, reject) => {
        const span = exactSpanBuffer(glb);
        const peakBytes = glbDecodePeakBytes(span, request.json, keepPositions);
        const job = { id: nextId++, glb: span, spanBytes: span instanceof ArrayBuffer ? span.byteLength : null,
          resolve, reject, signal, isLive, holdBytes, keepPositions,
          controller: new AbortController() };
        pending.add(job);
        job.cancel = () => {
          // Only a dispatched job owns a worker. Terminating that isolate
          // retires its transferred bytes without touching a sibling decode.
          if (job.worker) removeWorker(job.worker);
          finish(job, null, signal.reason);
        };
        signal?.addEventListener('abort', job.cancel, { once: true });
        if (queueTimeoutMs > 0) job.timer = setTimer(() => {
          // Mirror dispatch: a span transferred/shortened while queued settles
          // lost for loader refetch, never passthrough a detached/shortened buffer.
          if (spanShortened(job)) {
            finish(job, null);
          } else {
            finish(job, passthrough(span));
          }
        }, queueTimeoutMs);
        if (!workers.length && !spawn()) return;
        budget.acquire({ decodeClass: request.decodeClass || activeDecodeClass(), token, peakBytes,
          signal: job.controller.signal }).then(release => dispatch(job, release),
          error => finish(job, null, error));
      });
    },
    trimIdleWorkers,
    dispose: retire,
  };
  return prepasser;
}

let sharedPrepasser = null;
/** Process-wide pre-pass pool shared by every render-package decode. */
export function sharedGlbPrepasser() {
  if (!sharedPrepasser) sharedPrepasser = createGlbPrepasser();
  return sharedPrepasser;
}
