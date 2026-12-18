const QUOTA_RE = /quota|enospc|edquot|no space|disk full/i;
const fallbackQuotaWarned = new WeakSet();

export function isQuotaFailure(errorOrReason) {
  if (!errorOrReason) return false;
  if (typeof errorOrReason === 'string') {
    return errorOrReason === 'quota' || QUOTA_RE.test(errorOrReason);
  }
  if (typeof errorOrReason === 'object') {
    if (errorOrReason.quota === true || errorOrReason.reason === 'quota') return true;
    const name = typeof errorOrReason.name === 'string' ? errorOrReason.name : '';
    if (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED') return true;
    const code = errorOrReason.code;
    if (code === 22 || code === 1014 || code === 'ENOSPC' || code === 'EDQUOT') return true;
    const message = typeof errorOrReason.message === 'string' ? errorOrReason.message : '';
    return !!message && QUOTA_RE.test(message);
  }
  return false;
}

function formatQuotaFailure({ error, source = 'profile', slot = null } = {}) {
  const message = typeof error === 'string'
    ? error
    : (typeof error?.message === 'string' && error.message ? error.message : 'Storage quota exceeded');
  return Object.freeze({ source, slot, reason: 'quota', message });
}

export function reportStorageQuotaFailure({ bus, health, error, source = 'profile', slot = null } = {}) {
  if (health && typeof health.reportQuotaFailure === 'function') {
    return health.reportQuotaFailure({ error, source, slot });
  }
  if (bus && typeof bus.emit === 'function' && !fallbackQuotaWarned.has(bus)) {
    fallbackQuotaWarned.add(bus);
    if (typeof bus.once === 'function') {
      bus.once('save:completed', () => { fallbackQuotaWarned.delete(bus); });
    }
    bus.emit('toast', {
      text: 'Storage is full. Could not save your profile settings or preferences. Free disk space or export a backup.',
      kind: 'warn',
      ttl: 5000,
    });
  }
  return true;
}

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
  let quotaWarned = false;
  let quotaFailure = null;
  let disposed = false;
  let pending = null;
  async function refresh({ requestPersist = true } = {}) {
    let next = null;
    try {
      let persisted = await storage.persisted();
      if (requestPersist && !persisted && !asked && !disposed) {
        asked = true;
        persisted = await storage.persist();
      }
      const { usage, quota } = await storage.estimate();
      if (typeof persisted === 'boolean' && Number.isFinite(usage) && usage >= 0
          && Number.isFinite(quota) && quota > 0) {
        const rawFraction = usage / quota;
        next = quotaFailure
          ? { persisted, usedBytes: usage, quotaBytes: quota, fraction: Math.max(rawFraction, 1), quotaExceeded: true }
          : { persisted, usedBytes: usage, quotaBytes: quota, fraction: rawFraction };
      }
    } catch { /* Private browsing can expose the API but reject every call. */ }
    if (disposed || (status?.persisted === next?.persisted && status?.usedBytes === next?.usedBytes
        && status?.quotaBytes === next?.quotaBytes && status?.quotaExceeded === next?.quotaExceeded)) return;
    status = next;
    bus.emit('storage:health', status);
    if (requestPersist && status && !status.persisted && status.fraction >= .8 && !warned) {
      warned = true;
      bus.emit('toast', { text: 'Browser storage is almost full. Export a backup from Save.', kind: 'warn', ttl: 5000 });
    }
  }
  function scheduleRefresh(options) {
    if (disposed) return null;
    const prev = pending;
    const next = (prev ? prev.then(() => refresh(options)) : refresh(options))
      .finally(() => { if (pending === next) pending = null; });
    pending = next;
    return next;
  }
  function clearQuotaFailure() {
    quotaFailure = null;
    quotaWarned = false;
  }
  function reportQuotaFailure({ error, source = 'profile', slot = null } = {}) {
    if (disposed) return false;
    quotaFailure = formatQuotaFailure({ error, source, slot });
    if (!quotaWarned) {
      quotaWarned = true;
      bus.emit('toast', {
        text: 'Storage is full. Could not save your profile settings or preferences. Export a backup from Save.',
        kind: 'warn',
        ttl: 5000,
      });
    }
    scheduleRefresh({ requestPersist: false });
    return true;
  }
  const unsubscribe = bus.on('save:completed', () => {
    const hadQuota = quotaFailure !== null;
    clearQuotaFailure();
    if (hadQuota) scheduleRefresh({ requestPersist: true });
    else if (!pending) scheduleRefresh({ requestPersist: true });
  });
  return {
    get status() { return status; },
    get lastQuotaFailure() { return quotaFailure; },
    reportQuotaFailure,
    clearQuotaFailure,
    dispose() { disposed = true; unsubscribe(); },
  };
}
