// Tiny telemetry seam for rare hitch evidence producers. Render/asset modules can report a
// package decode or upload without importing the presentation loop or owning a frame recorder;
// the hitch recorder installs one sink while it is alive. Events are rare by contract — never
// call this per frame or per entity. Events emitted before the loop boots are buffered so boot
// decodes/uploads still appear in the first report.

const pending = [];

export function setHitchTelemetrySink(sink) {
  if (typeof globalThis === 'undefined') return;
  if (typeof sink === 'function') {
    globalThis.__SF_HITCH_TELEMETRY_SINK__ = sink;
    while (pending.length) {
      const event = pending.shift();
      try { sink(event.kind, event.detail); } catch (_) { /* diagnostics never interrupt boot */ }
    }
  } else if (globalThis.__SF_HITCH_TELEMETRY_SINK__) {
    delete globalThis.__SF_HITCH_TELEMETRY_SINK__;
  }
}

export function noteHitchTelemetryEvent(kind, detail) {
  try {
    const sink = typeof globalThis !== 'undefined' ? globalThis.__SF_HITCH_TELEMETRY_SINK__ : null;
    if (typeof sink === 'function') {
      sink(kind, detail);
    } else {
      if (pending.length >= 64) pending.shift();
      const at = (typeof performance !== 'undefined' && performance && typeof performance.now === 'function')
        ? performance.now() : Date.now();
      const stamped = detail && typeof detail === 'object'
        ? { ...detail, telemetryPerformanceMs: at }
        : { telemetryPerformanceMs: at };
      pending.push({ kind, detail: stamped });
    }
  } catch (_) { /* diagnostics never interrupt asset work */ }
}
