import { buildSync } from 'esbuild';
import { fileURLToPath } from 'node:url';

// Execute the real worker entry in the browser-realm fixtures. Expose only
// the three codec calls needed by the compression stream boundary tests.
export const SAVE_WORKER_SOURCE = buildSync({
  stdin: {
    contents: `import './saveWorkerEntry.js';
      export { decodeSaveEnvelopeText, restorePrepareSaveJsonAsync, encodeSavePayloadFinal }
        from './saveWorker.js';`,
    resolveDir: fileURLToPath(new URL('../../src/save/', import.meta.url)),
  },
  bundle: true, write: false, platform: 'browser', target: 'es2022',
  format: 'iife', globalName: 'saveWorkerTestApi',
}).outputFiles[0].text
  + '\nconst { decodeSaveEnvelopeText, restorePrepareSaveJsonAsync, encodeSavePayloadFinal } = saveWorkerTestApi;';
