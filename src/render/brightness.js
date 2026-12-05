// Player-facing display brightness. It is a multiplier on the sector/authored exposure, never
// a replacement for it: dark rooms keep their authored relationship while the whole frame lifts.
export const VIDEO_BRIGHTNESS_DEFAULT = 1;
export const VIDEO_BRIGHTNESS_MIN = 0.6;
export const VIDEO_BRIGHTNESS_MAX = 1.6;

export function normalizeVideoBrightness(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return VIDEO_BRIGHTNESS_DEFAULT;
  return Math.min(VIDEO_BRIGHTNESS_MAX, Math.max(VIDEO_BRIGHTNESS_MIN, n));
}

export function videoBrightness(video) {
  return normalizeVideoBrightness(video && video.brightness);
}

export function exposedWithVideoBrightness(exposure, video) {
  const authored = Number.isFinite(Number(exposure)) ? Number(exposure) : 1;
  return authored * videoBrightness(video);
}
