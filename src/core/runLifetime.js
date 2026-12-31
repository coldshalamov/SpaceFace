// The run owner publishes a new envelope on each award, purchase and
// transition. Transient combat receipts and pending shop actions follow
// that one run. Starting again with the same seed gets a new identity.
const lifetimes = new WeakMap();

export function runLifetime(run) {
  return run && typeof run === 'object' ? lifetimes.get(run) || null : null;
}

// Only runSession binds the envelopes it creates. Never persisted.
export function bindRunLifetime(run, previous = null) {
  lifetimes.set(run, runLifetime(previous) || {});
}
