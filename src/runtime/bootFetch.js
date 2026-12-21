// Boot downloads a phone can trust.
//
// The watchdog times silence, not total time. It starts when the request goes out, restarts when
// the server answers and on every chunk of the body carrying bytes, and gives up only after
// `idleMs` with nothing new. A main thread held for seconds (a phone compiling the first
// modules, a long frame) therefore never reads as a dead network, which a clock over the
// whole download did: every iPhone launch
// ended on "The opening scenario could not be loaded" with the file already delivered. A request
// or body that truly stalls still fails loudly instead of freezing the loading screen.
//
// Failed attempts are retried; an HTTP error status is not (asking again returns the same answer).
// The last error is thrown: a stall is a DOMException named TimeoutError, an HTTP error carries
// `status`.
export function fetchBootText(url, options) {
  return fetchBoot(url, false, options);
}

export function fetchBootBytes(url, options) {
  return fetchBoot(url, true, options);
}

async function fetchBoot(url, binary, { init = {}, idleMs = 30_000, attempts = 3, label = String(url) } = {}) {
  let lastError = null;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const controller = new AbortController();
    const timeoutError = new DOMException(`${label} received nothing for ${idleMs} ms`, 'TimeoutError');
    // One watchdog race per attempt wraps headers, the no-reader fallback body and the
    // streaming body alike, so a stall fails even where an abort does not reach the body.
    // Timer and reader stay local to this attempt; the next attempt gets fresh ones.
    let timer = null;
    let reader = null;
    // Set synchronously when the watchdog fires (and when the attempt closes): a late
    // header or read completion from this attempt must not re-arm, read on, or touch
    // the next attempt.
    let expired = false;
    let rejectStalled;
    const stalled = new Promise((_, reject) => { rejectStalled = reject; });
    stalled.catch(() => {});
    const arm = () => {
      if (expired) return;
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        expired = true;
        rejectStalled(timeoutError);
        try { controller.abort(timeoutError); } catch { /* the race above already failed the attempt */ }
      }, idleMs);
    };
    const throwIfExpired = () => {
      if (expired) throw timeoutError;
    };
    const attemptPromise = (async () => {
      arm();
      const response = await fetch(url, { ...init, signal: controller.signal });
      throwIfExpired();
      if (!response.ok) {
        const error = new Error(`${label}: HTTP ${response.status}`);
        error.status = response.status;
        throw error;
      }
      arm();
      reader = response.body && typeof response.body.getReader === 'function' ? response.body.getReader() : null;
      if (!reader) {
        const fallback = await (binary ? response.arrayBuffer() : response.text());
        throwIfExpired();
        return fallback;
      }
      const decoder = binary ? null : new TextDecoder();
      const chunks = binary ? [] : null;
      let binaryBytes = 0;
      let text = '';
      for (;;) {
        throwIfExpired();
        const { done, value } = await reader.read();
        throwIfExpired();
        if (done) break;
        const byteLength = value?.byteLength ?? 0;
        if (byteLength > 0) arm();
        if (binary) {
          if (byteLength > 0) {
            chunks.push(value);
            binaryBytes += byteLength;
          }
        } else {
          text += decoder.decode(value, { stream: true });
        }
      }
      if (binary) {
        // A sole chunk spanning its whole backing buffer is already the exact
        // payload: hand that buffer over instead of copying it again. The
        // reader delivered the chunk once and this attempt keeps no other
        // reference after returning, so the span is uniquely owned here.
        // Partial views and multi-chunk bodies still take the copy below.
        const only = chunks.length === 1 ? chunks[0] : null;
        if (only && only.buffer instanceof ArrayBuffer
          && only.byteOffset === 0 && only.byteLength === only.buffer.byteLength) {
          return only.buffer;
        }
        // One exact buffer, copied view by view: set() honours each view's own
        // byteOffset and length, never its whole backing buffer.
        const bytes = new ArrayBuffer(binaryBytes);
        const destination = new Uint8Array(bytes);
        let offset = 0;
        for (const chunk of chunks) {
          destination.set(chunk, offset);
          offset += chunk.byteLength;
        }
        return bytes;
      }
      return text + decoder.decode();
    })();
    try {
      return await Promise.race([attemptPromise, stalled]);
    } catch (error) {
      if (error && Number.isInteger(error.status)) throw error;
      lastError = error;
      // A non-cooperative body must not hold up the next attempt.
      try { reader?.cancel?.(error)?.catch?.(() => {}); } catch { /* best effort */ }
    } finally {
      expired = true;
      try { reader?.releaseLock?.(); } catch { /* pending read */ }
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    }
  }
  throw lastError;
}
