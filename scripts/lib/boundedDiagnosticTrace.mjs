const MiB = 1024 * 1024;
const CHUNK_BYTES = 64 * 1024;
const END_MARK = '__sfProbeTraceEnd';

async function within(promise, ms, label) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

// Chromium can serialize its trace into a CDP stream instead of sending every event
// to Node. Bound both the recorder and the serialized copy that the summaries read.
export async function startBoundedDiagnosticTrace(cdp, includedCategories, {
  maxBytes = 16 * MiB, maxEvents = 64_000, bufferSizeInKb = 4096, requirePageEndMark = true,
  allowDataLoss = false, selectEvent, selectEvents, streamFormat = 'json',
} = {}) {
  if (streamFormat === 'proto' && (requirePageEndMark || selectEvent || selectEvents)) {
    throw new Error('Native trace requires offline event selection and validation');
  }
  let notifyComplete;
  const completed = new Promise(resolve => { notifyComplete = resolve; });
  cdp.once('Tracing.tracingComplete', notifyComplete);
  try {
    await within(cdp.send('Tracing.start', {
      transferMode: 'ReturnAsStream', streamFormat, streamCompression: 'none',
      traceConfig: { recordMode: 'recordUntilFull', traceBufferSizeInKb: bufferSizeInKb,
        includedCategories, excludedCategories: ['*'] },
    }), 5000, 'Tracing.start');
  } catch (error) {
    cdp.off('Tracing.tracingComplete', notifyComplete);
    throw error;
  }

  return async function finish() {
    let stream;
    try {
      // A trace whose buffer filled early may still have valid JSON. Require a
      // marker from the end of the measured period before summarizing it.
      if (requirePageEndMark) {
        await within(cdp.send('Runtime.evaluate', {
          expression: `performance.mark('${END_MARK}').startTime`, returnByValue: true,
        }), 3000, 'diagnostic trace end mark').catch(() => {});
      }
      await within(cdp.send('Tracing.end'), 5000, 'Tracing.end');
      const receipt = await within(completed, 15_000, 'trace flush');
      stream = receipt.stream;
      const dataLossOccurred = receipt.dataLossOccurred === true;
      if (dataLossOccurred && !allowDataLoss) throw new Error('Chromium lost trace data');
      if (!stream) throw new Error('Chromium returned no trace stream');
      if (streamFormat === 'proto' && receipt.traceFormat !== 'proto') {
        throw new Error('Chromium did not return a native trace stream');
      }

      const raw = Buffer.allocUnsafe(maxBytes);
      const deadline = performance.now() + 20_000;
      let offset = 0;
      for (;;) {
        const remaining = deadline - performance.now();
        if (remaining <= 0) throw new Error('Trace stream exceeded its drain deadline');
        const part = await within(cdp.send('IO.read', { handle: stream, size: CHUNK_BYTES }),
          Math.min(5000, remaining), 'trace stream read');
        const bytes = Buffer.from(part.data, part.base64Encoded ? 'base64' : 'utf8');
        if (bytes.length > raw.length - offset) throw new Error('Trace stream exceeded its byte budget');
        if (!bytes.length && !part.eof) throw new Error('Trace stream made no progress');
        offset += bytes.copy(raw, offset);
        if (part.eof) break;
      }
      if (streamFormat === 'proto') {
        if (!offset) throw new Error('Chromium returned an empty native trace');
        return { nativeTrace: raw.subarray(0, offset), bytes: offset,
          ...(allowDataLoss ? { dataLossOccurred } : null) };
      }
      const { traceEvents } = JSON.parse(raw.toString('utf8', 0, offset));
      if (!Array.isArray(traceEvents)) throw new Error('Chromium returned no trace events');
      if (requirePageEndMark && !traceEvents.some(event => event.name === END_MARK)) {
        throw new Error('Trace did not reach the end mark');
      }
      const events = selectEvents ? selectEvents(traceEvents) : selectEvent ? traceEvents.filter(selectEvent) : traceEvents;
      if (events.length > maxEvents) throw new Error('Trace stream exceeded its event budget');
      return { events, bytes: offset, ...(allowDataLoss ? { dataLossOccurred } : null) };
    } finally {
      cdp.off('Tracing.tracingComplete', notifyComplete);
      if (stream) await within(cdp.send('IO.close', { handle: stream }), 3000, 'trace stream close').catch(() => {});
    }
  };
}
