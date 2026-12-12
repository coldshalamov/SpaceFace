// Only the dedicated entry owns a listener. Importing the codec in the
// simulation worker must never subscribe that worker to save RPCs.
import { handleSaveWorkerRequestAsync } from './saveWorker.js';

self.addEventListener('message', async ({ data }) => {
  try {
    const response = await handleSaveWorkerRequestAsync(data);
    if (!response) return;
    const transfer = response.buffer instanceof ArrayBuffer ? [response.buffer] : [];
    self.postMessage(response, transfer);
  } catch {
    self.postMessage({ id: data?.id, type: 'error', reason: 'worker_failed' });
  }
});
