// A site exposes an action only while the corresponding operation is available.

export function worldSiteOperationReadiness(manifest, record, componentId, verb = null) {
  const live = record && record.components && record.components[componentId];
  if (!live) return { operation: null, reason: 'component-missing', candidates: [] };
  const operations = array(manifest && manifest.operations).filter((operation) => operation.componentId === componentId
    && (!verb || operation.verb === verb)
    && array(operation.from).includes(live.status)
    && !(record.completedOperations && record.completedOperations[operation.id]));
  let reason = operations.length ? 'state-unavailable' : array(manifest && manifest.operations)
    .some((operation) => operation.componentId === componentId
      && (!verb || operation.verb === verb)
      && record.completedOperations && record.completedOperations[operation.id])
    ? 'complete'
    : 'state-unavailable';
  for (const operation of operations) {
    if (structuralBraceUnavailable(manifest, record, operation)) {
      reason = 'section-already-cut';
      continue;
    }
    if (!array(operation.dependsOn).every((id) => record.completedOperations && record.completedOperations[id])) {
      if (reason === 'state-unavailable') reason = 'dependency-incomplete';
      continue;
    }
    if (operation.receiverId) {
      const payload = record.payloads && record.payloads[operation.payloadId];
      const receiver = record.receivers && record.receivers[operation.receiverId];
      if (!payload || payload.status !== 'released') {
        reason = 'payload-not-ready';
        continue;
      }
      if (!receiver || receiver.status === 'settled' || receiver.settledReceiptId) {
        reason = 'receiver-settled';
        continue;
      }
    }
    return { operation, reason: null, candidates: operations };
  }
  return { operation: null, reason, candidates: operations };
}

export function array(value) { return Array.isArray(value) ? value : []; }

// A clamp can support an attached section, but cannot recapture a free mass remotely.
export function structuralBraceUnavailable(manifest, record, operation) {
  return array(manifest.payloads).some((payload) => payload.structural
    && payload.structural.supportComponentId === operation.componentId
    && operation.to === payload.structural.supportStatus
    && record.completedOperations?.[payload.releaseOperationId]);
}
