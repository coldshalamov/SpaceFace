// The worker publishes save:loaded while the save generator is still restoring physics.
// Worker restores finalize only after that work commits. Tagged Continue owns its generation.
export function installWorkerContinueTransition(bus, {
  workerActive, isCurrent, finalize, fail,
}) {
  let pendingToken = null;
  bus.on('game:exitToMenu', () => { pendingToken = null; });
  const hasPending = () => pendingToken !== null && isCurrent(pendingToken);

  const settle = (action) => (payload) => {
    if (!workerActive() || !hasPending() || payload?.continueAdmission !== pendingToken.generation) return;
    // Consume ownership before invoking callbacks, which can emit or start another route.
    const token = pendingToken;
    pendingToken = null;
    action(payload, token);
  };
  const finalizeTagged = settle(finalize);
  bus.on('save:restoreCommitted', (payload) => {
    if (payload?.continueAdmission != null) {
      finalizeTagged(payload);
    } else if (workerActive() && !hasPending()) {
      finalize(payload);
    }
  });
  bus.on('save:error', settle(fail));

  return (token) => { pendingToken = token; };
}
