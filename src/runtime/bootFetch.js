// Boot downloads a phone can trust.
//
// The watchdog times silence, not total time. It starts when the request goes out, restarts when
// the server answers and on every chunk of the body, and gives up only after `idleMs` with nothing
// new. A main thread held for seconds (a phone compiling the first modules, a long frame) therefore
// never reads as a dead network, which a clock over the whole download did: every iPhone launch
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
    const stalled = new Promise((_, reject) => {
      controller.signal.addEventListener('abort', () => reject(timeoutError), { once: true });
    });
    stalled.catch(() => {});
    // Every wait races the watchdog, so a stall fails even where an abort does not reach the body.
    const watched = (promise) => Promise.race([promise, stalled]);
    let timer = null;
    const arm = () => {
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => controller.abort(timeoutError), idleMs);
    };
    let reader = null;
    try {
      arm();
      const response = await watched(fetch(url, { ...init, signal: controller.signal }));
      if (!response.ok) {
        const error = new Error(`${label}: HTTP ${response.status}`);
        error.status = response.status;
        throw error;
      }
      arm();
      reader = response.body && typeof response.body.getReader === 'function' ? response.body.getReader() : null;
      if (!reader) return await watched(binary ? response.arrayBuffer() : response.text());
      const decoder = binary ? null : new TextDecoder();
      const chunks = binary ? [] : null;
      let text = '';
      for (;;) {
        const { done, value } = await watched(reader.read());
        if (done) break;
        arm();
        if (binary) chunks.push(value);
        else text += decoder.decode(value, { stream: true });
      }
      if (binary) return new Blob(chunks).arrayBuffer();
      return text + decoder.decode();
    } catch (error) {
      if (error && Number.isInteger(error.status)) throw error;
      lastError = error;
      if (reader) reader.cancel(error).catch(() => {});
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
  }
  throw lastError;
}
