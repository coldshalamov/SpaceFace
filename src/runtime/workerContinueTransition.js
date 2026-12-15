// The worker publishes save:loaded while the save generator is still restoring physics.
// Worker restores finalize only after that work commits. Tagged Continue owns its generation.
export function installWorkerContinueTransition(bus, {
  workerActive, isCurrent, finalize,
}) {
  let pendingToken = null;
  bus.on('game:exitToMenu', () => { pendingToken = null; });
  const hasPending = () => pendingToken !== null && isCurrent(pendingToken);

  // Success and recovery consume the same token before any reentrant dispatch.
  function take(payload) {
    if (!workerActive() || !hasPending() || payload?.continueAdmission !== pendingToken.generation) return null;
    const token = pendingToken;
    pendingToken = null;
    return token;
  }
  bus.on('save:restoreCommitted', (payload) => {
    if (payload?.continueAdmission != null) {
      const token = take(payload);
      if (token) finalize(payload, token);
    } else if (workerActive() && !hasPending()) {
      finalize(payload);
    }
  });
  return { take, track(token) { pendingToken = token; } };
}
