// One private port per owner. A request may span many posts (bounded capture),
// but has one terminal reply. Retiring a request never retires the writer.
export function createSaveClient(port, onClose) {
  const pending = new Map();
  let closed = false;
  // Highest id this port has actually posted. The worker drops any later
  // request at or below its own watermark, and a reply carries only the id,
  // so reusing a posted id on this port could hang the new waiter (or, with
  // a reply already queued, settle it with the old request's result). All
  // production allocators are monotonic; fail fast instead of reusing.
  let postedThroughId = 0;

  // The single retirement owner for every waiter on this port: reply,
  // messageerror, native close and explicit close all settle through the
  // pending map, deleting the entry before any waiter callback runs.
  function onPortMessage({ data }) {
    const request = pending.get(data.id);
    if (!request) return;
    pending.delete(data.id);
    const onmessage = request.onmessage;
    request.onmessage = request.onerror = null;
    onmessage?.({ data });
  }
  function onPortFailure() { close('save_worker_failed'); }

  function close(reason = 'save_client_closed') {
    if (closed) return;
    closed = true;
    const requests = [...pending.values()];
    pending.clear();
    port.close();
    port.removeEventListener?.('close', onPortFailure);
    for (const request of requests) {
      const onerror = request.onerror;
      request.onmessage = request.onerror = null;
      // One waiter throwing or re-entering must not strand the rest.
      try { onerror?.(new Error(reason)); }
      catch { /* retirement of the remaining requests continues */ }
    }
    onClose?.(reason);
  }

  port.onmessage = onPortMessage;
  port.onmessageerror = onPortFailure;
  port.addEventListener('close', onPortFailure);

  function openRequest(id) {
    if (closed) return null;
    if (pending.has(id)) throw new Error('Duplicate save request');
    if (Number.isSafeInteger(id) && id <= postedThroughId)
      throw new Error('Save request id already posted on this port');
    let posted = false;
    const request = {
      postMessage(message, transfer = []) {
        if (pending.get(id) !== request || message.id !== id) throw new Error('Invalid save request');
        port.postMessage(message, transfer);
        posted = true;
        if (Number.isSafeInteger(id) && id > postedThroughId) postedThroughId = id;
      },
      close() {
        if (pending.get(id) !== request) return;
        pending.delete(id);
        request.onmessage = request.onerror = null;
        // A failed first post left nothing to release. A partial chunk assembly
        // still needs cancellation, and a dispatched write still finishes.
        if (posted && !closed) {
          try { port.postMessage({ id, type: 'cancel' }); }
          catch { /* the port is already gone; the entry above is retired */ }
        }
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
  let attachedPort, onAttachedClose;

  function detachAttachedPort() {
    attachedPort?.removeEventListener?.('close', onAttachedClose);
    attachedPort = onAttachedClose = null;
  }

  function failSaveWriter() {
    if (!client) return;
    reconnecting = new Promise(resolve => { finishReconnect = resolve; });
    client.close('save_worker_failed');
    client = null;
    detachAttachedPort();
  }

  function attachSaveWriter(port) {
    client?.close('save_worker_failed');
    client = null;
    detachAttachedPort();
    if (port) {
      // A native close can beat the page's notice. Mark recovery before
      // createSaveClient's close listener rejects any in-flight request.
      const attachedClose = () => {
        if (client === attached) failSaveWriter();
      };
      port.addEventListener('close', attachedClose);
      attachedPort = port;
      onAttachedClose = attachedClose;
      const attached = createSaveClient(port);
      client = attached;
    }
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
      detachAttachedPort();
      finishReconnect?.();
    },
  };
}
