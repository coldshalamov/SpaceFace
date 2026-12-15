// Page-only canvas capture. The writer and import workers share the plain fields.
import { isSafeSlotThumbnail, stampSlotCard as stampFields } from './slotCardFields.js';
export { isSafeSlotThumbnail, SLOT_LABEL_MAX, SLOT_THUMB_MAX_BYTES } from './slotCardFields.js';

/**
 * Write-side capture, one small encode: draw the live canvas once into a 160×90 2D canvas and
 * JPEG it there (about a millisecond at this size). The Save click used to PNG-encode the full
 * canvas and hand the oversized result to a redraw; the small canvas is the only encode now.
 * The caller keeps the WebGL drawing buffer alive into this task (renderer.drawPreparedFrame,
 * the photo-mode capture contract) so the draw reads pixels, not the cleared buffer. A missing
 * canvas, a failed encode or a still over the budget means omit — never a partial write.
 */
export function captureSlotStill(canvas) {
  if (typeof document === 'undefined' || !canvas) return undefined;
  try {
    const thumb = document.createElement('canvas');
    thumb.width = 160;
    thumb.height = 90;
    const ctx = thumb.getContext && thumb.getContext('2d');
    if (!ctx || typeof ctx.drawImage !== 'function' || typeof thumb.toDataURL !== 'function') return undefined;
    ctx.drawImage(canvas, 0, 0, 160, 90);
    const jpeg = thumb.toDataURL('image/jpeg', 0.7);
    if (isSafeSlotThumbnail(jpeg)) return jpeg;
  } catch { /* omit rather than store a still the slot cannot carry */ }
  return undefined;
}

/**
 * Keep a still only when it is an image data URL within 24 KB.
 * An oversized still can be redrawn from the same canvas at 160×90; that is
 * the existing canvas, not a new renderer. No canvas and too big means omit.
 */
export function boundSlotThumbnail(dataUrl, source) {
  if (typeof dataUrl !== 'string' || dataUrl.indexOf('data:image/') !== 0) return undefined;
  if (isSafeSlotThumbnail(dataUrl)) return dataUrl;
  return typeof source?.toDataURL === 'function' ? captureSlotStill(source) : undefined;
}

/** Write label and thumbnail onto the envelope object. Never touches `data` or `checksum`. */
export function stampSlotCard(envelope, options = {}, previous = {}) {
  if (!envelope || typeof envelope !== 'object') return envelope;
  if (options.thumbnail === undefined || !options.thumbnailSource) return stampFields(envelope, options, previous);
  return stampFields(envelope, {
    label: options.label,
    thumbnail: boundSlotThumbnail(options.thumbnail, options.thumbnailSource) ?? null,
  }, previous);
}
