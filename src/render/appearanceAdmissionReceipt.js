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
