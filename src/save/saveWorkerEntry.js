// Only the dedicated entry owns a listener. Importing the codec in the
// simulation worker must never subscribe that worker to save RPCs.
import { discardSaveAssembly, handleSaveWorkerRequestAsync } from './saveWorker.js';
import { createSaveFileStore } from './store/saveFileStore.js';

import { createCampaignQueue } from './store/saveIoWorker.js';

const campaignRequest = createCampaignQueue();
const clients = new Map();
const files = new Map();
const report = message => self.postMessage(message);

// Only the page has the selected transport (in particular the Electron
// preload). The handle encodes and checks the file here before asking for I/O.
async function fileRequest(scope, serial, id, message) {
  const { op, slot, header, payload, expectedGeneration } = message;
  const key = serial + ':' + id;
  const store = createSaveFileStore(request => new Promise((resolve, reject) => {
    files.set(key, { resolve, reject });
    self.postMessage({ kind: 'file', serial, id, request }, request.bytes ? [request.bytes.buffer] : []);
  }));
  try {
    if (scope.kind === 'campaigns') {
      return { type: 'file_result', result: await campaignRequest(store, message) };
    }
    const handle = scope.kind === 'campaign' ? store.campaign(scope.campaignId)
      : scope.kind === 'profile' ? store.profile() : store.swarm();
    let result;
    if (op === 'read') result = await handle.read(slot);
    else if (op === 'write') await handle.write(slot, header, payload, expectedGeneration);
    else if (op === 'list') result = await handle.list();
    else if (op === 'delete') await handle.delete(slot, expectedGeneration);
    else throw new Error('Invalid save operation');
    return { type: 'file_result', result };
  } finally { files.delete(key); }
}

// The port carries the large payloads directly. Only the owning page can
// attach ports and choose their serial and scope. It always gets a receipt,
// even when a simulation dies while the storage transaction is pending.
export function serveSavePort(port, serial, scope, notify = report) {
  let closed = false;
  let lastId = 0;
  const assembling = new Set();
  const key = id => serial + ':' + id;
  function discard(id) {
    if (assembling.delete(id)) discardSaveAssembly(key(id));
  }
  port.onmessage = async ({ data }) => {
    if (closed) return;
    const { id, type, payload } = data;
    if (!Number.isSafeInteger(id) || id <= 0) return;
    if (type === 'cancel') return discard(id);
    if (!assembling.has(id)) {
      if (id <= lastId) return;
      lastId = id;
      if (type === 'encode_begin' || type === 'validate_begin') assembling.add(id);
    }
    let response;
    try {
      if (type === 'prepare_legacy' && !scope && !assembling.has(id)) {
        notify({ kind: 'accepted', serial, id, type });
        const { prepareLegacyFlight } = await import('./store/legacyFlight.js');
        try {
          response = { type: 'legacy_result', result: await prepareLegacyFlight(payload) };
        } catch (error) {
          if (!(error instanceof RangeError)) throw error;
          response = { type: 'legacy_result', result: { reason: 'bad_format' } };
        }
      } else if (type === 'file') {
        if (!scope || assembling.has(id)) throw new Error('Invalid save scope');
        notify({ kind: 'accepted', serial, id, type, op: payload.op, slot: payload.slot, campaignId: payload.campaignId });
        response = await fileRequest(scope, serial, id, payload);
      } else {
        const work = handleSaveWorkerRequestAsync({ id: key(id), type, payload });
        if (!work) return;
        discard(id);
        notify({ kind: 'accepted', serial, id, type });
        response = await work;
      }
    } catch (error) {
      discard(id);
      response = { type: 'error', reason: error?.message || 'worker_failed' };
    }
    notify({ kind: 'receipt', serial, id, ok: response.type !== 'error' && response.ok !== false
      && response.deleted !== false && response.result?.ok !== false,
      reason: response.reason ?? response.result?.reason });
    if (closed) return;
    // Transfer — never clone — bytes the response already owns: an exact-fit
    // view moves its buffer to the receiver and detaches here. A view over a
    // larger backing store keeps the structured-clone copy, so no sibling
    // view is detached or retained by accident.
    const viewBuffer = view => (view instanceof Uint8Array
      && view.byteOffset === 0 && view.buffer.byteLength === view.byteLength
      ? view.buffer : undefined);
    const buffer = response.buffer ?? viewBuffer(response.result?.payload)
      ?? viewBuffer(response.result);
    port.postMessage({ ...response, id }, buffer instanceof ArrayBuffer ? [buffer] : []);
  };
  return () => {
    closed = true;
    for (const id of assembling) discard(id);
    port.close();
  };
}

self.addEventListener('message', ({ data }) => {
  const { kind, serial, id } = data;
  if (kind === 'attach') {
    clients.set(serial, serveSavePort(data.port, serial, data.scope && Object.freeze(data.scope)));
  } else if (kind === 'detach') {
    clients.get(serial)?.();
    clients.delete(serial);
    report({ kind: 'detached', serial });
  } else if (kind === 'barrier') {
    // Same FIFO as acceptance and receipts. The page waits for the accepted
    // requests preceding this marker, including those from detached clients.
    report({ kind, id });
  } else if (kind === 'fileResult') {
    const pending = files.get(serial + ':' + id);
    if (data.error) pending?.reject(new Error(data.error));
    else pending?.resolve(data.result);
  }
});
