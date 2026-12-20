// Monotonic ownership guard for async new-game/load transitions. A newer begin() invalidates all
// older tokens; a private issued-token brand rejects forged/cloned generation objects, and commit()
// is one-shot so a current transition can publish its route exactly once.

export function createRunTransitionGuard() {
  let generation = 0;
  const issued = new WeakSet();
  const committed = new WeakSet();
  // A token whose launch slot was released can no longer commit, even while
  // its generation is still the latest (the window between a failure release
  // and the next claim). Release is settlement, and settlement is final.
  const released = new WeakSet();
  let launch = null;
  let binding = null;

  function cancelWaitSafe(cancelWait) {
    // Releasing pending work exactly once must never break the supersession
    // that triggered it: a throwing cancel would otherwise abort begin()
    // before the new token exists (stranding the caller in loading).
    try { cancelWait?.(); } catch { /* the slot is already cleared */ }
  }

  function releaseLaunch(token) {
    if (!launch || launch.token !== token) return;
    const { cancelWait } = launch;
    launch = null;
    released.add(token);
    if (binding?.token === token && !committed.has(token)) {
      const retired = binding;
      binding = null;
      cancelWaitSafe(retired.abort);
    }
    cancelWaitSafe(cancelWait);
  }

  return {
    get generation() { return generation; },

    begin(label = '') {
      generation += 1;
      const retired = binding;
      binding = null;
      if (retired && !committed.has(retired.token)) cancelWaitSafe(retired.abort);
      if (launch) releaseLaunch(launch.token);
      const token = Object.freeze({ generation, label: String(label || '') });
      issued.add(token);
      return token;
    },

    // Claim after save serialization, before the worker wait or any progress
    // event. A late ready/failure callback can never mint a new generation.
    claimNewGame(options = {}) {
      // The menu sends plain data. Compare by value across separately emitted
      // clicks, without retaining a potentially mutable setup or NG+ payload.
      let key;
      try { key = JSON.stringify(options); } catch { key = null; }
      if (key != null && launch && launch.key === key) return null;
      const token = this.begin('new-game');
      launch = { key, token, cancelWait: null };
      return token;
    },

    bindWorkerWait(token, cancelWait) {
      // A closed worker can fail synchronously before its cancel handle returns.
      if (launch?.token === token) launch.cancelWait = cancelWait;
      else cancelWaitSafe(cancelWait);
    },

    releaseLaunch,

    // A loading failure can also come from the presenter while readiness is
    // pending. A released (prepared) room remains reusable after a normal failure.
    cancelPendingLaunch() {
      // Continue binds an attempt without claiming a New Game launch.
      // Retire a failed candidate before Retry routes another press to it.
      if (launch || (binding && !committed.has(binding.token))) this.begin('failed-launch');
    },

    bindAttempt(token, { current, abort, ready, publish }) {
      if (!this.isCurrent(token) || committed.has(token) || released.has(token) || binding) return false;
      binding = { token, current, abort, ready, publish };
      return true;
    },

    isCurrent(token) {
      return !!token && issued.has(token) && token.generation === generation
        && (binding?.token !== token || binding.current());
    },

    commit(token, action) {
      if (!token || !issued.has(token) || token.generation !== generation || committed.has(token)
        || released.has(token) || (binding?.token === token && !binding.current())) return false;
      if (typeof action !== 'function') throw new TypeError('run-transition commit action must be a function');
      const attempt = binding?.token === token ? binding : null;
      if (attempt && (!attempt.ready() || binding !== attempt || !attempt.current()
          || committed.has(token) || released.has(token))) return false;
      committed.add(token);
      attempt?.publish();
      if (token.generation === generation) action();
      return true;
    },
  };
}
