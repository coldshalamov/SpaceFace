// One private port per owner. A request may span many posts (bounded capture),
// but has one terminal reply. Retiring a request never retires the writer.
export function createSaveClient(port) {
  const pending = new Map();
  let closed = false;

  function close(reason = 'save_client_closed') {
    if (closed) return;
    closed = true;
    port.close();
    for (const request of pending.values()) request.onerror?.(new Error(reason));
    pending.clear();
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
    const request = {
      postMessage(message, transfer = []) {
        if (pending.get(id) !== request || message.id !== id) throw new Error('Invalid save request');
        port.postMessage(message, transfer);
      },
      close() {
        if (!pending.delete(id) || closed) return;
        // Release an incomplete chunk assembly. A dispatched write still finishes.
        port.postMessage({ id, type: 'cancel' });
      },
    };
    pending.set(id, request);
    return request;
  }
  return { openRequest, close };
}
