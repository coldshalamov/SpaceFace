// Main-thread owner for the experimental WebNN worker. Latest-frame-wins:
// while one inference is in flight, new captures are dropped rather than queued
// into a growing latency backlog.
export function createNpuFilterClient(handlers = {}) {
  let worker = null;
  let ready = false;
  let initToken = 0;
  let requestId = 0;
  let inFlight = null;
  let resolveInit = null;
  let rejectInit = null;
  const stats = {
    submitted: 0,
    completed: 0,
    dropped: 0,
    errors: 0,
    compileMs: 0,
    deviceType: '',
    mode: '',
  };

  function ensureWorker() {
    if (worker) return worker;
    worker = new Worker(new URL('./npuFilterWorker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (event) => {
      const message = event.data || {};
      if (message.type === 'ready') {
        if (message.token !== initToken) return;
        ready = true;
        stats.compileMs = message.compileMs || 0;
        stats.deviceType = message.deviceType || '';
        stats.mode = message.mode || '';
        resolveInit?.(message);
        resolveInit = null;
        rejectInit = null;
        handlers.ready?.(message, { ...stats });
      } else if (message.type === 'init-error') {
        if (message.token !== initToken) return;
        ready = false;
        stats.errors += 1;
        rejectInit?.(new Error(message.error || 'WebNN initialization failed'));
        resolveInit = null;
        rejectInit = null;
        handlers.error?.(message, { ...stats });
      } else if (message.type === 'frame') {
        const latencyMs = inFlight ? performance.now() - inFlight.submittedAt : 0;
        inFlight = null;
        stats.completed += 1;
        handlers.frame?.(message, { ...stats, latencyMs });
      } else if (message.type === 'frame-error') {
        inFlight = null;
        stats.errors += 1;
        handlers.error?.(message, { ...stats });
      } else if (message.type === 'destroyed') {
        ready = false;
      }
    };
    worker.onerror = (event) => {
      stats.errors += 1;
      handlers.error?.({ error: event.message || 'WebNN worker error' }, { ...stats });
    };
    return worker;
  }

  async function init(config) {
    ensureWorker();
    if (rejectInit) rejectInit(new Error('WebNN initialization superseded'));
    resolveInit = null;
    rejectInit = null;
    ready = false;
    inFlight = null;
    initToken += 1;
    const token = initToken;
    const promise = new Promise((resolve, reject) => {
      resolveInit = resolve;
      rejectInit = reject;
    });
    worker.postMessage({ type: 'init', token, ...config });
    return promise;
  }

  function submitFrame({ width, height, pixels, bitmap, params }) {
    if (!ready || inFlight || !worker || (!pixels && !bitmap)) {
      stats.dropped += 1;
      handlers.dropped?.({ ...stats });
      return false;
    }
    requestId += 1;
    inFlight = { requestId, submittedAt: performance.now() };
    stats.submitted += 1;
    const message = { type: 'frame', requestId, width, height, params };
    const transfer = [];
    if (pixels) {
      message.pixels = pixels;
      transfer.push(pixels);
    } else {
      message.bitmap = bitmap;
      transfer.push(bitmap);
    }
    worker.postMessage(message, transfer);
    return true;
  }

  function dispose() {
    if (!worker) return;
    try { worker.postMessage({ type: 'destroy' }); } catch (_) { /* worker may already be gone */ }
    worker.terminate();
    worker = null;
    ready = false;
    inFlight = null;
  }

  return {
    init,
    submitFrame,
    dispose,
    get ready() { return ready; },
    get busy() { return !!inFlight; },
    stats: () => ({ ...stats }),
  };
}
