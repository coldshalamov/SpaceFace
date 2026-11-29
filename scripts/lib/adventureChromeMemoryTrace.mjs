import { startBoundedDiagnosticTrace } from './boundedDiagnosticTrace.mjs';

const MEMORY_CATEGORY = 'disabled-by-default-memory-infra';
const MAX_CHECKPOINTS = 3;

async function within(promise, milliseconds, label) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out`)), milliseconds);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

/** Collect explicit browser-wide allocator dumps on the Adventure probe. */
export async function startAdventureChromeMemoryTrace(browser) {
  let cdp;
  let stopTrace;
  let startupFailure;
  const checkpoints = [];
  const labels = new Set();
  let pending = Promise.resolve();
  let completion;

  try {
    cdp = await within(browser.newBrowserCDPSession(), 3000, 'Browser CDP session');
    // Add an explicit config because enabling memory-infra without one can
    // schedule default periodic dumps. Keep the shared trace drain and budgets.
    const adapter = {
      once: (name, handler) => cdp.once(name, handler),
      off: (name, handler) => cdp.off(name, handler),
      send(method, params) {
        if (method !== 'Tracing.start') return cdp.send(method, params);
        return cdp.send(method, {
          ...params,
          traceConfig: {
            ...params.traceConfig,
            memoryDumpConfig: { triggers: [] },
          },
        });
      },
    };
    stopTrace = await startBoundedDiagnosticTrace(adapter, [MEMORY_CATEGORY], {
      maxBytes: 7 * 1024 * 1024,
      maxEvents: 4096,
      bufferSizeInKb: 4096,
      requirePageEndMark: false,
      allowDataLoss: true,
      selectEvent: event => event.ph === 'M' || event.cat?.split(',').includes(MEMORY_CATEGORY),
    });
  } catch (error) {
    startupFailure = String(error?.message ?? error);
    if (cdp) await within(cdp.detach(), 2000, 'Browser CDP detach').catch(() => {});
  }

  return {
    checkpoint(label) {
      const skip = reason => Promise.resolve({ label, wallMs: Date.now(), completedWallMs: null,
        dumpGuid: null, success: false, reason });
      if (!stopTrace) return skip(startupFailure);
      if (completion) return skip('trace already finishing');
      if (typeof label !== 'string' || !label.trim() || label.length > 80) return skip('invalid checkpoint label');
      if (labels.has(label)) return skip('duplicate checkpoint label');
      if (labels.size >= MAX_CHECKPOINTS) return skip('checkpoint limit reached');
      labels.add(label);
      const result = pending.then(async () => {
        const sample = { label, wallMs: Date.now(), completedWallMs: null, dumpGuid: null, success: false };
        try {
          const dump = await within(cdp.send('Tracing.requestMemoryDump', {
            deterministic: false, levelOfDetail: 'light',
          }), 4000, 'Chromium memory dump');
          sample.dumpGuid = typeof dump.dumpGuid === 'string' && dump.dumpGuid ? dump.dumpGuid : null;
          sample.success = dump.success === true && sample.dumpGuid !== null;
          if (!sample.success) sample.reason = 'Chromium did not complete the memory dump';
        } catch (error) {
          sample.reason = String(error?.message ?? error);
        }
        sample.completedWallMs = Date.now();
        checkpoints.push(sample);
        return sample;
      });
      pending = result;
      return result;
    },
    finish() {
      completion ??= pending.then(async () => {
        const empty = { checkpoints: checkpoints.slice(), events: [], bytes: 0 };
        if (!stopTrace) return { ...empty, status: 'unavailable', reason: startupFailure };
        try {
          const { events, bytes, dataLossOccurred } = await stopTrace();
          const hasDump = events.some(event => event.ph === 'v' || event.ph === 'V' || event.args?.dumps);
          const complete = hasDump && !dataLossOccurred && checkpoints.length > 0
            && checkpoints.every(sample => sample.success);
          const reason = dataLossOccurred ? 'Chromium lost trace data; retained events may be incomplete'
            : !hasDump ? 'Trace has no memory dump events' : null;
          return { ...empty, events, bytes, dataLossOccurred, status: complete ? 'complete' : 'partial',
            ...(reason ? { reason } : null) };
        } catch (error) {
          return { ...empty, status: checkpoints.some(sample => sample.success) ? 'partial' : 'unavailable',
            reason: String(error?.message ?? error) };
        } finally {
          await within(cdp.detach(), 2000, 'Browser CDP detach').catch(() => {});
        }
      });
      return completion;
    },
  };
}
