// The one wall-clock read for everything outside the simulation: presentation, telemetry,
// schedulers, workers. Deterministic code never reads this — simulation paths use state.simTime.
// A leaf with no imports, so any realm (page, worker, Electron) can import it safely, and one
// change to the fallback or to a fake-time seam happens here instead of at every former copy.
export function wallNowMs() {
  return (typeof performance !== 'undefined' && typeof performance.now === 'function')
    ? performance.now()
    : Date.now();
}

// Cross-realm timestamps include the origin so a page and its worker agree.
export function heartbeatClockKind() {
  return typeof globalThis.performance?.now === 'function'
    && Number.isFinite(performance.timeOrigin) ? 'performance' : 'date';
}

export function epochNowMs() {
  return heartbeatClockKind() === 'performance'
    ? performance.timeOrigin + wallNowMs() : Date.now();
}

// Calendar stamps for persisted records. The performance clock above is
// relative to a process start and cannot be compared across sessions.
export function wallNowIso() {
  return new Date().toISOString();
}
