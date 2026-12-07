// Test helper: enters and leaves presentation on a state without going through a screen.
// Carries the exact three-line body the pause route used (flags, state, apply) so the
// camera and renderer pins keep exercising the presentation seam now that the sheet
// no longer owns a surface for it.
import {
  PHOTO_EXPOSURE_DEFAULT,
  PHOTO_FILTERS_DEFAULT,
  applyPhotoPresentation,
  createPhotoModeState,
  restorePhotoPresentation,
} from '../../src/render/camera.js';

export function enterPhotoForTest(state, overrides = {}) {
  const flags = {
    active: true,
    hideHud: true,
    freeCamera: overrides.freeCamera !== false,
    filters: overrides.filters === true ? true : PHOTO_FILTERS_DEFAULT,
    exposure: Number.isFinite(overrides.exposure) ? overrides.exposure : PHOTO_EXPOSURE_DEFAULT,
    kind: overrides.kind || 'store',
  };
  const photoState = createPhotoModeState(state, flags);
  applyPhotoPresentation(state, photoState);
  if (state && state.bus && typeof state.bus.emit === 'function') {
    state.bus.emit('settings:changed', { section: 'video', key: 'exposure', source: 'photo' });
  }
  return photoState;
}

export function exitPhotoForTest(state) {
  restorePhotoPresentation(state);
  if (state && state.bus && typeof state.bus.emit === 'function') {
    state.bus.emit('settings:changed', { section: 'video', key: 'exposure', source: 'photo-exit' });
  }
  return state && state.render && state.render.photoMode;
}
