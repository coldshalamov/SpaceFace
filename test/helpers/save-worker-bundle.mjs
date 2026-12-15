import { buildSync } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { createPageSaveHost } from '../../src/save/pageSaveHost.js';

// Execute the real worker entry in the browser-realm fixtures. Expose only
// the three codec calls needed by the compression stream boundary tests.
export const SAVE_ENTRY_SOURCE = buildSync({
  stdin: {
    contents: `export { serveSavePort } from './saveWorkerEntry.js';
      export { decodeSaveEnvelopeText, restorePrepareSaveJsonAsync, encodeSavePayloadFinal }
        from './saveWorker.js';`,
    resolveDir: fileURLToPath(new URL('../../src/save/', import.meta.url)),
  },
  bundle: true, write: false, platform: 'browser', target: 'es2022',
  format: 'iife', globalName: 'saveWorkerTestApi',
}).outputFiles[0].text
  + '\nconst { decodeSaveEnvelopeText, restorePrepareSaveJsonAsync, encodeSavePayloadFinal } = saveWorkerTestApi;';

// Single-port codec fixtures invoke their captured listener directly. Bind it
// to the same handler a page attachment installs in the dedicated entry.
export const SAVE_WORKER_SOURCE = SAVE_ENTRY_SOURCE + `
  const port = { postMessage: value => self.postMessage(value) };
  saveWorkerTestApi.serveSavePort(port, 1, null, () => {});
  self.addEventListener('message', port.onmessage);`;

// Real module entry and transferable MessagePorts, with only the browser's
// Worker/self event surfaces adapted to worker_threads.
export function saveWriterHarness(t, options = {}) {
  const workers = [];
  const entry = new URL('../../src/save/saveWorkerEntry.js', import.meta.url).href;
  const host = createPageSaveHost({
    ...options,
    createWriter() {
      const worker = new Worker(`
        const { parentPort } = require('node:worker_threads');
        globalThis.self = {
          addEventListener(type, handler) {
            if (type === 'message') parentPort.on('message', data => handler({ data }));
          },
          postMessage: (data, transfer) => parentPort.postMessage(data, transfer),
        };
        import(${JSON.stringify(entry)}).catch(error => { throw error; });
      `, { eval: true });
      workers.push(worker);
      worker.on('message', data => worker.onmessage({ data }));
      worker.on('error', error => worker.onerror(error));
      worker.on('messageerror', error => worker.onmessageerror(error));
      return worker;
    },
  });
  t.after(() => host.dispose());
  return { host, workers };
}
