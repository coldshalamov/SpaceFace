// One private port per owner. A request may span many posts (bounded capture),
// but has one terminal reply. Retiring a request never retires the writer.
export function createSaveClient(port, onClose) {
  const pending = new Map();
  let closed = false;

  function close(reason = 'save_client_closed') {
    if (closed) return;
    closed = true;
    port.close();
    for (const request of pending.values()) request.onerror?.(new Error(reason));
    pending.clear();
    onClose?.(reason);
  }

  port.onmessage = ({ data }) => {
    const request = pending.get(data.id);
    if (!request) return;
    pending.delete(data.id);
    request.onmessage?.({ data });
  };
  port.onmessageerror = () => close('save_worker_failed');
  port.addEventListener('close', () => close('save_worker_failed'));

  function openRequest(id) {
    if (closed) return null;
    if (pending.has(id)) throw new Error('Duplicate save request');
    let posted = false;
    const request = {
      postMessage(message, transfer = []) {
        if (pending.get(id) !== request || message.id !== id) throw new Error('Invalid save request');
        port.postMessage(message, transfer);
        posted = true;
      },
      close() {
        if (pending.get(id) !== request) return;
        pending.delete(id);
        // A failed first post left nothing to release. A partial chunk assembly
        // still needs cancellation, and a dispatched write still finishes.
        if (posted && !closed) port.postMessage({ id, type: 'cancel' });
      },
    };
    pending.set(id, request);
    return request;
  }
  return { openRequest, close };
}

// The simulation keeps one binding across campaign writer replacements.
// Each underlying client still owns just its port and its own requests.
export function createCampaignSaveClient() {
  let client, reconnecting, finishReconnect;

  function failSaveWriter() {
    if (!client) return;
    reconnecting = new Promise(resolve => { finishReconnect = resolve; });
    client.close('save_worker_failed');
    client = null;
  }

  function attachSaveWriter(port) {
    client?.close('save_worker_failed');
    if (port) {
      // A native close can beat the page's notice. Mark recovery before
      // createSaveClient's close listener rejects any in-flight request.
      port.addEventListener('close', () => {
        if (client === attached) failSaveWriter();
      });
      const attached = createSaveClient(port);
      client = attached;
    } else client = null;
    finishReconnect?.();
    reconnecting = finishReconnect = null;
  }

  return {
    attachSaveWriter,
    failSaveWriter,
    openRequest: id => client?.openRequest(id),
    get reconnecting() { return reconnecting; },
    close() {
      client?.close();
      client = null;
      finishReconnect?.();
    },
  };
}
