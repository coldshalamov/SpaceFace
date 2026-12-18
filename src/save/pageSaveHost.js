import { freshWorkerUrl, runtimeWorkerUrl } from '../core/runtimeWorkerUrls.js';
import { createSaveClient } from './saveClient.js';
import { createSaveFileTransport } from './store/saveFileStore.js';
import { AUTO_SLOTS, notifyCampaignChange } from './saveSlots.js';
import { MAX_SFS_BYTES, saveFolder, validSaveName } from './store/sfsCodec.js';

// The page owns the writer, its control channel and all accepted requests.
// A port belongs to exactly one simulation (or page profile) for its lifetime.
export function createPageSaveHost({
  createWriter = () => new Worker(freshWorkerUrl(runtimeWorkerUrl('save', import.meta.url)),
    { type: 'module', name: 'spaceface-save' }),
  transport = createSaveFileTransport(), onAccepted, onReceipt,
} = {}) {
  let writer, retiring;
  let nextSerial = 0, nextBarrier = 0;
  const clients = new Map();
  const barriers = new Map();
  const relays = new Set();

  function settle(client, id, ok, reason) {
    const row = client.pending.get(id);
    if (!row) return;
    client.pending.delete(id);
    if (client.detached && !client.pending.size) clients.delete(client.serial);
    const receipt = { ...row.request, ok, reason };
    row.resolve(receipt);
    onReceipt?.(receipt);
    if (ok && receipt.scope?.kind === 'campaigns' && ['write', 'delete', 'erase'].includes(receipt.op))
      notifyCampaignChange();
  }

  function fail(source) {
    if (source !== writer) return;
    writer = null;
    source.terminate();
    const reason = 'save_worker_failed';
    for (const client of clients.values()) {
      for (const id of client.pending.keys()) settle(client, id, false, reason);
      try { client.onFailure?.(reason); } catch { /* the simulation also closed */ }
    }
    clients.clear();
    for (const resolve of barriers.values()) resolve([{ ok: false, reason }]);
    barriers.clear();
  }

  async function relay(source, row, request) {
    const { scope, serial, id } = row.request;
    const reply = { kind: 'fileResult', serial, id };
    try {
      // Rebuild the transport call from the page's binding. Never forward
      // the inbound object, a path, an unencoded payload or a client scope.
      const { op, slot, kind, campaignId } = request;
      if (scope?.kind === 'campaigns') {
        const job = row.request;
        const discovery = job.op === 'list' || job.op === 'erase';
        const allowed = discovery
          ? (op === 'campaignIds' && campaignId === null) || op === 'list' || (job.op === 'erase' && op === 'delete')
          : campaignId === job.campaignId && (job.op === 'write'
            ? op === 'list' || (op === 'write' && job.slot === slot)
              || (job.slot === 'auto' && AUTO_SLOTS.includes(slot) && (op === 'write' || op === 'read'))
            : slot === job.slot && (['read', 'preview', 'export'].includes(job.op)
              ? ['read', 'readBackup'].includes(op) : ['delete', 'raw'].includes(job.op) && op === job.op));
        if (kind !== 'campaign' || !allowed || (op !== 'campaignIds' && !validSaveName(campaignId)))
          throw new Error('Invalid campaign scope');
      } else if (!scope || kind !== scope.kind || campaignId !== scope.campaignId
        || op !== row.request.op || slot !== row.request.slot || !['list', 'read', 'write', 'delete'].includes(op))
        throw new Error('Invalid save scope');
      if (!['list', 'campaignIds'].includes(op) && !validSaveName(slot)) throw new Error('Invalid save slot');
      const call = { op, kind, campaignId, slot };
      if (op === 'delete' && request.expectedGeneration !== undefined) {
        if (!Number.isSafeInteger(request.expectedGeneration)) throw new Error('Invalid generation');
        call.expectedGeneration = request.expectedGeneration;
      }
      if (op === 'write') {
        const { bytes, expectedGeneration } = request;
        if (!(bytes instanceof Uint8Array) || bytes.byteLength > MAX_SFS_BYTES
          || (expectedGeneration != null && !Number.isSafeInteger(expectedGeneration)))
          throw new Error('Invalid save bytes or generation');
        Object.assign(call, { bytes, expectedGeneration });
      }
      reply.result = await transport(call);
    } catch (error) { reply.error = error.message || 'Save I/O failed'; }
    if (writer !== source) return;
    try { source.postMessage(reply); }
    catch { fail(source); }
  }

  function receive(source, message) {
    if (source !== writer) return;
    const { kind, serial, id } = message;
    if (kind === 'barrier') {
      const resolve = barriers.get(id);
      barriers.delete(id);
      const jobs = [];
      for (const client of clients.values()) {
        for (const row of client.pending.values()) jobs.push(row.promise);
      }
      resolve?.(Promise.all(jobs));
      return;
    }
    const client = clients.get(serial);
    if (!client) return;
    if (kind === 'accepted' && !client.detached && !client.pending.has(id)) {
      const { type, op, slot, campaignId } = message;
      const request = Object.freeze({ serial, id, scope: client.scope, type, op, slot, ...(client.scope?.kind === 'campaigns' && { campaignId }) });
      let resolve;
      const promise = new Promise(done => { resolve = done; });
      client.pending.set(id, { promise, resolve, request });
      onAccepted?.(request);
    } else if (kind === 'receipt') {
      settle(client, id, message.ok === true, message.reason);
    } else if (kind === 'file') {
      const row = client.pending.get(id);
      if (!row || (row.relayed && client.scope?.kind !== 'campaigns')) return;
      row.relayed = true;
      const work = relay(source, row, message.request);
      relays.add(work);
      work.finally(() => relays.delete(work));
    } else if (kind === 'detached') {
      client.detached = true;
      if (!client.pending.size) clients.delete(serial);
    }
  }

  function connect(binding, onFailure) {
    if (retiring || (!writer && relays.size)) throw new Error('Save writer is draining');
    const scope = binding && Object.freeze({ kind: binding.kind, campaignId: binding.campaignId ?? null });
    if (scope && scope.kind !== 'campaigns') saveFolder(scope);
    if (!writer) {
      const source = writer = createWriter();
      source.onmessage = ({ data }) => receive(source, data);
      source.onerror = source.onmessageerror = () => fail(source);
    }
    const serial = ++nextSerial;
    const client = { serial, scope, onFailure, pending: new Map() };
    const { port1: port, port2 } = new MessageChannel();
    clients.set(serial, client);
    try { writer.postMessage({ kind: 'attach', serial, scope, port: port2 }, [port2]); }
    catch (error) {
      clients.delete(serial);
      port.close();
      port2.close();
      fail(writer);
      throw error;
    }
    function close() {
      if (client.closed || !clients.has(serial)) return;
      client.closed = true;
      client.onFailure = null;
      port.close();
      if (!writer) return; // fail() has already terminated this writer.
      try { writer.postMessage({ kind: 'detach', serial }); }
      catch { fail(writer); }
    }
    client.close = close;
    return { serial, port, close, get connected() { return !client.closed && clients.has(serial); } };
  }

  function sender(scope, type, resultType) {
    // Port loss and writer failure both close the same client. Only the next
    // explicit call opens a replacement. Never replay a posted mutation.
    let client, id = 0;
    function openClient() {
      const link = connect(scope, reason => attached.close(reason));
      const attached = createSaveClient(link.port, () => {
        if (client === attached) client = null;
        link.close();
      });
      return attached;
    }
    return async function send(payload) {
      client ??= openClient();
      const requestId = ++id;
      const request = client.openRequest(requestId);
      if (!request) throw new Error('save_worker_failed');
      return new Promise((resolve, reject) => {
        request.onmessage = ({ data }) => data.type === resultType
          ? resolve(data.result) : reject(new Error(data.reason));
        request.onerror = reject;
        try {
          request.postMessage({ type, id: requestId, payload });
        } catch (error) {
          request.close();
          reject(error);
        }
      });
    };
  }

  function collection(kind) {
    const send = sender({ kind }, 'file', 'file_result');
    return Object.freeze({
      get temporary() { return transport.temporary === true; },
      delete: (slot, expectedGeneration) => send({ op: 'delete', slot, expectedGeneration }),
      read: slot => send({ op: 'read', slot }),
      write: (slot, header, payload, expectedGeneration) =>
        send({ op: 'write', slot, header, payload, expectedGeneration }),
    });
  }

  async function drain() {
    const receipts = writer ? await new Promise(resolve => {
      const id = ++nextBarrier;
      barriers.set(id, resolve);
      try { writer.postMessage({ kind: 'barrier', id }); }
      catch { fail(writer); }
    }) : [];
    // A crash settles the worker's promises immediately, but the host may
    // already be inside a disk commit. Quit must still wait for that call.
    await Promise.all(relays);
    return receipts;
  }

  function dispose() {
    if (retiring) return retiring;
    for (const client of clients.values()) client.close();
    retiring = drain().then(() => {
      writer?.terminate();
      writer = retiring = null;
    });
    return retiring;
  }
  return { connect, prepareLegacyFlight: sender(null, 'prepare_legacy', 'legacy_result'),
    profile: () => collection('profile'), swarm: () => collection('swarm'), drain, dispose };
}

// A one-time import at the title and the subsequent game share one writer.
let pageHost;
export function getPageSaveHost() {
  return pageHost ??= createPageSaveHost();
}
