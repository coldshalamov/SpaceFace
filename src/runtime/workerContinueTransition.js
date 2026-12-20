// The worker publishes save:loaded while the save generator is still restoring physics.
// Worker restores finalize only after that work commits. Tagged Continue owns its generation.
export function installWorkerContinueTransition(bus, {
  workerActive, isCurrent, finalize, currentChannel,
}) {
  let owner = null;
  let pendingToken = null;
  bus.on('game:exitToMenu', () => { pendingToken = null; });

  // A matching-generation take always discharges the pending attempt, even when
  // the attempt is already superseded or the worker is inactive: the abandoned
  // save/error receipt must not linger and publish (or block its successor)
  // when the lane comes back. Only a current token on a live worker is handed
  // to the caller; a legitimate retry re-tracks under a NEW token.
  function take(payload) {
    if (!pendingToken || payload?.continueAdmission !== pendingToken.generation) return null;
    if (owner && (payload.attemptId !== owner.attemptId || payload.incarnation !== owner.incarnation
        || (owner.slot !== 'latest' && payload.slot !== owner.slot))) return null;
    const token = pendingToken;
    pendingToken = null;
    const channel = currentChannel?.();
    if (owner && (!channel || channel.incarnation !== owner.incarnation || channel.attemptId !== owner.attemptId)) return null;
    if (!workerActive() || !isCurrent(token)) return null;
    return token;
  }
  bus.on('save:restoreCommitted', (payload) => {
    if (payload?.continueAdmission != null) {
      const token = take(payload);
      if (token) finalize(payload, token);
    } else if (workerActive() && pendingToken === null) {
      // Untagged worker imports finalize only when no tracked Continue is
      // outstanding. A superseded-but-undischarged pending token still blocks
      // them: untagged carries no generation proving it is the selected save.
      finalize(payload);
    }
  });
  return {
    take,
    track(token, identity = null, slot = 'latest') {
      // Only the current intent may own the pending slot. A late track from an
      // abandoned attempt must not displace (or poison with a stale token) the
      // attempt that superseded it.
      if (isCurrent(token)) {
        pendingToken = token;
        owner = identity && { ...identity, slot };
      }
    },
  };
}
