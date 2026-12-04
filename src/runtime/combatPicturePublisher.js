export function postCombatPictureTransfer(endpoint, writer, admissionGeneration, now, retry) {
  const transfer = writer?.takeTransfer();
  if (!transfer) return;
  try {
    endpoint.postMessage({
      kind: 'combatDrawPacket', admissionGeneration, workerSentAtMs: now(), ...transfer,
    }, [transfer.buffer]);
  } catch {
    writer.returnUndeliveredTransfer(transfer);
    retry();
  }
}

function postSourceStatus(port, identity, status, reason) {
  port.postMessage({ kind: 'combatPictureSource', ...identity, status, reason });
}

export function rejectCombatPictureSource(port, identity, reason) {
  try {
    postSourceStatus(port, identity, 'rejected', reason);
  } catch {
    // The recipient may already have abandoned the candidate.
  } finally {
    port.close();
  }
}

export function stageCombatPictureSource(port, identity, descriptor, now, initialWavePlan, initialAdventureScene,
  initialFoundryStreamHint) {
  let active = true;
  let inFlightSequence = 0;
  let inFlightBytes = 0;
  let recycled;
  let publishedWavePlan;
  let publishedFoundryStreamHint;
  let publishedAdventureScene;

  function retire(reason) {
    if (!active) return;
    active = false;
    recycled = undefined;
    port.onmessage = null;
    port.onmessageerror = null;
    try {
      postSourceStatus(port, identity, 'retired', reason);
    } catch {
      // A failed endpoint still relinquishes its staging credit.
    } finally {
      port.close();
    }
  }

  function publishWavePlan(wavePlan) {
    if (!active || !wavePlan || wavePlan === publishedWavePlan) return;
    try {
      port.postMessage({ kind: 'combatPictureWavePlan', ...identity, ...wavePlan });
      publishedWavePlan = wavePlan;
    } catch {
      retire('post-failed');
    }
  }

  function publishFoundryStreamHint(hint) {
    if (!active || !hint || hint === publishedFoundryStreamHint) return;
    try {
      port.postMessage({ kind: 'combatPictureFoundryStream', ...identity, ...hint });
      publishedFoundryStreamHint = hint;
    } catch {
      retire('post-failed');
    }
  }

  function publishAdventureScene(scene) {
    if (!active || !scene || scene === publishedAdventureScene) return;
    try {
      // Pose updates in one ledger do not clone the unchanged scenery/field
      // payloads. This authenticated MessagePort preserves descriptor order.
      port.postMessage({ kind: 'combatPictureAdventureScene', ...identity, ...scene,
        previousRevision: publishedAdventureScene?.revision ?? null,
        placePicture: scene.placePicture === publishedAdventureScene?.placePicture ? undefined : scene.placePicture,
        fieldPicture: ledgerUpdate(scene.fieldPicture, publishedAdventureScene?.fieldPicture, 'rocks'),
        farPicture: ledgerUpdate(scene.farPicture, publishedAdventureScene?.farPicture, 'actors'),
      });
      publishedAdventureScene = scene;
    } catch {
      retire('post-failed');
    }
  }

  function ledgerUpdate(next, previous, rowsKey) {
    if (next === previous) return undefined;
    if (next?.status !== 'ready' || previous?.status !== 'ready') return next;
    const rows = next[rowsKey];
    const old = previous[rowsKey];
    if (rows.length !== old.length) return next;
    const updates = [];
    for (let index = 0; index < rows.length; index++) {
      if (rows[index].id !== old[index].id) return next;
      if (rows[index] !== old[index]) updates.push([index, rows[index]]);
    }
    return updates.length < rows.length ? { status: 'delta', updates } : next;
  }

  if (!descriptor) {
    port.onmessage = ({ data }) => {
      if (!active || !inFlightSequence || data?.kind !== 'combatDrawCredit' || data.epoch !== identity.epoch
        || data.sequence !== inFlightSequence || !(data.buffer instanceof ArrayBuffer)) return;
      // Matching credit confirms delivery even when the returned buffer cannot be the next copy
      // target. A non-recyclable return must not strand the lease on its last complete picture.
      recycled = data.buffer.byteLength === inFlightBytes ? data.buffer : undefined;
      inFlightSequence = 0;
    };
  }
  port.onmessageerror = () => retire('message-error');

  try {
    postSourceStatus(port, identity, 'attached');
    publishWavePlan(initialWavePlan);
    publishFoundryStreamHint(initialFoundryStreamHint);
    publishAdventureScene(initialAdventureScene);
    if (active && descriptor) {
      port.postMessage({
        kind: 'combatDrawShared', epoch: identity.epoch, admissionGeneration: identity.admissionGeneration, descriptor,
      });
    }
  } catch {
    retire('post-failed');
  }

  return {
    get active() { return active; },
    token: identity.token,
    retire,
    publishWavePlan,
    publishFoundryStreamHint,
    publishAdventureScene,
    publish(writer) {
      if (!active || descriptor || inFlightSequence) return false;
      try {
        const transfer = writer.copyPendingTransfer(recycled);
        if (!transfer) return false;
        recycled = undefined;
        const byteLength = transfer.buffer.byteLength;
        port.postMessage({
          kind: 'combatDrawPacket', admissionGeneration: identity.admissionGeneration,
          workerSentAtMs: now(), ...transfer,
        }, [transfer.buffer]);
        inFlightSequence = transfer.sequence;
        inFlightBytes = byteLength;
        return true;
      } catch {
        retire('post-failed');
        return false;
      }
    },
  };
}
