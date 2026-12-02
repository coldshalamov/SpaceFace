const MIN_RENDER_SCALE = 0.5;
const MAX_RENDER_SCALE = 2;

export function parseRenderScaleRequest(value) {
  if (value == null) return null;
  if (typeof value === 'boolean' || value === '') {
    throw new Error('--render-scale requires a numeric value from 0.5 through 2');
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < MIN_RENDER_SCALE || parsed > MAX_RENDER_SCALE) {
    throw new Error(`--render-scale must be finite and within ${MIN_RENDER_SCALE}..${MAX_RENDER_SCALE}`);
  }
  return parsed;
}

export function buildRenderScaleApplyExpression(value) {
  const requested = parseRenderScaleRequest(value);
  if (requested == null) throw new Error('--render-scale application requires an explicit value');
  return `(() => {
    const sf = window.SF || null;
    const state = sf && sf.state;
    const render = state && state.render;
    if (!render) return { requested: ${requested}, applied: null, changed: false };
    const scale = render.renderScaleOverride;
    const previous = Number.isFinite(scale) && scale >= ${MIN_RENDER_SCALE} && scale <= ${MAX_RENDER_SCALE}
      ? scale : null;
    let profileSettingsRaw = null;
    try {
      profileSettingsRaw = localStorage.getItem('sf.settings.profile.v1');
    } catch (_) {}
    const changed = previous !== ${requested};
    render.renderScaleOverride = ${requested};
    if (typeof window.dispatchEvent === 'function' && typeof window.Event === 'function') {
      window.dispatchEvent(new window.Event('resize'));
    }
    return { requested: ${requested}, applied: render.renderScaleOverride, previous, changed, profileSettingsRaw };
  })()`;
}

export function buildRenderScaleRestoreExpression(application) {
  const previous = application?.previous;
  if (previous !== null && (!Number.isFinite(previous) || previous < MIN_RENDER_SCALE || previous > MAX_RENDER_SCALE)) {
    throw new Error('render-scale restoration requires the previous runtime value');
  }
  const profileSettingsRaw = application && typeof application.profileSettingsRaw === 'string'
    ? application.profileSettingsRaw
    : null;
  return `(() => {
    const sf = window.SF || null;
    const state = sf && sf.state;
    const render = state && state.render;
    if (render) {
      if (${previous} === null) delete render.renderScaleOverride;
      else render.renderScaleOverride = ${previous};
    }
    if (render && typeof window.dispatchEvent === 'function' && typeof window.Event === 'function') {
      window.dispatchEvent(new window.Event('resize'));
    }
    const profileSettingsRaw = ${JSON.stringify(profileSettingsRaw)};
    let profileRestored = false;
    try {
      profileRestored = localStorage.getItem('sf.settings.profile.v1') === profileSettingsRaw;
    } catch (_) {}
    return { restored: render?.renderScaleOverride ?? null, profileRestored };
  })()`;
}
