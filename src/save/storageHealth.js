// This belongs to the browser session. A worker's successful compression or
// staged write is not a reason to ask for storage permission.
export function createStorageHealth({ nav, bus, shell }) {
  if (shell) return null;
  let storage;
  try { storage = nav?.storage; } catch { return null; }
  if (!storage || ['persisted', 'persist', 'estimate'].some(k => typeof storage[k] !== 'function')) return null;

  let status = null;
  let asked = false;
  let warned = false;
  let disposed = false;
  let pending = null;
  async function refresh() {
    let next = null;
    try {
      let persisted = await storage.persisted();
      if (!persisted && !asked && !disposed) {
        asked = true;
        persisted = await storage.persist();
      }
      const { usage, quota } = await storage.estimate();
      if (typeof persisted === 'boolean' && Number.isFinite(usage) && usage >= 0
          && Number.isFinite(quota) && quota > 0) {
        next = { persisted, usedBytes: usage, quotaBytes: quota, fraction: usage / quota };
      }
    } catch { /* Private browsing can expose the API but reject every call. */ }
    if (disposed || (status?.persisted === next?.persisted && status?.usedBytes === next?.usedBytes
        && status?.quotaBytes === next?.quotaBytes)) return;
    status = next;
    bus.emit('storage:health', status);
    if (status && !status.persisted && status.fraction >= .8 && !warned) {
      warned = true;
      bus.emit('toast', { text: 'Browser storage is almost full. Export a backup from Save.', kind: 'warn', ttl: 5000 });
    }
  }
  const unsubscribe = bus.on('save:completed', () => {
    pending ??= refresh().finally(() => { pending = null; });
  });
  return {
    get status() { return status; },
    dispose() { disposed = true; unsubscribe(); },
  };
}
