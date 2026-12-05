// "The owner of this admission went away" is one event, whichever layer noticed it first:
// the exact-target touch (SF_EXACT_TARGET_OWNER_INACTIVE), the receipt check below
// (SF_APPEARANCE_OWNER_INACTIVE) or the texture upload (GPU_RESIDENCY_OWNER_INACTIVE). All three
// are AbortError-class supersedes, never admission failures, so a caller that tolerates the
// cancellation must recognise every one of them. A gate that knew only one code failed the
// whole Swarm launch when its own deadline lapsed mid-admit on a slow device.
const OWNER_INACTIVE_CODES = new Set([
  'SF_EXACT_TARGET_OWNER_INACTIVE',
  'SF_APPEARANCE_OWNER_INACTIVE',
  'GPU_RESIDENCY_OWNER_INACTIVE',
]);

export function isOwnerInactiveCancellation(error) {
  return !!error && typeof error === 'object' && OWNER_INACTIVE_CODES.has(error.code);
}

export function assertCompleteAppearanceAdmission(receipt, coversEmptyColorDraw = null) {
  const visit = (value) => {
    if (Array.isArray(value)) { for (const entry of value) visit(entry); return; }
    const allowedSkip = value?.reason === 'no drawable geometry'
      || (value?.excluded === true && value.reason === 'no-selected-color-draw' && coversEmptyColorDraw?.() === true);
    if (!value || typeof value !== 'object'
        || value.contextLost === true || value.partial === true || value.cancelled === true
        || value.incomplete === true || value.readinessTimedOut === true
        || (value.skipped === true && !allowedSkip)) {
      const reason = value?.reason || 'missing/partial receipt';
      const error = new Error(`Incomplete appearance admission: ${reason}`);
      if (value?.readinessTimedOut === true && value.contextLost !== true
          && value.cancelled !== true) error.code = 'SF_PIPELINE_READINESS_TIMEOUT';
      if (value?.skipped === true && value.reason === 'owner-inactive') {
        error.name = 'AbortError';
        error.code = 'SF_APPEARANCE_OWNER_INACTIVE';
      }
      throw error;
    }
    for (const key of ['pipelines', 'gpuResidency', 'geometryResidency', 'results']) {
      if (key in value) visit(value[key]);
    }
  };
  visit(receipt);
  return receipt;
}
