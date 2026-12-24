// Body admission checks custody before restoration resumes. A replacement
// combat state drops the old batch without retaining previous runs.
export const pendingCeresAttachments = new WeakMap();

export function hasPendingCeresWorkfleetAttachments(state, attachmentId = null) {
  const pending = pendingCeresAttachments.get(state?.combat);
  return attachmentId == null ? !!pending?.size : !!pending?.has(String(attachmentId));
}

export function cancelPendingCeresWorkfleetAttachments(state) {
  if (state?.combat) pendingCeresAttachments.delete(state.combat);
}
