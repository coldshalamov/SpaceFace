// Only serializable card fields cross the save boundary. Labels and stills
// live beside data on the envelope and stay outside the checksum.
export const SLOT_LABEL_MAX = 48;
export const SLOT_THUMB_MAX_BYTES = 24 * 1024;

export function isSafeSlotThumbnail(value) {
  if (typeof value !== 'string' || !value.startsWith('data:image/')) return false;
  const comma = value.indexOf(',');
  return comma >= 0 && Math.ceil((value.length - comma - 1) * 3 / 4) <= SLOT_THUMB_MAX_BYTES;
}

/** Omitted fields inherit the previous card. Explicit invalid fields clear it. */
export function stampSlotCard(envelope, options = {}, previous = {}) {
  if (!envelope || typeof envelope !== 'object') return envelope;
  const prior = previous && typeof previous === 'object' ? previous : {};
  if (options.label !== undefined) {
    const label = String(options.label).trim().slice(0, SLOT_LABEL_MAX);
    if (label) envelope.label = label;
    else delete envelope.label;
  } else if (typeof prior.label === 'string' && prior.label.trim()) {
    envelope.label = prior.label.trim().slice(0, SLOT_LABEL_MAX);
  }
  if (options.thumbnail !== undefined) {
    if (isSafeSlotThumbnail(options.thumbnail)) envelope.thumbnail = options.thumbnail;
    else delete envelope.thumbnail;
  } else if (isSafeSlotThumbnail(prior.thumbnail)) {
    envelope.thumbnail = prior.thumbnail;
  }
  return envelope;
}
