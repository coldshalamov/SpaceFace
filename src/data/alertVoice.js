// Short status alerts already spoken by the arbiter. Keep tutorial copy and transaction receipts separate.
export const VOICE_OWNED_ALERT_TEXTS = Object.freeze([
  'Hold full. Dock to sell.',
  'Shield down — protect the hull',
  'Taking fire',
  'Out of fuel',
]);

/** Normalize a status line for ownership compare (case/punct-insensitive exact short match). */
export function normalizeAlertToastText(text) {
  return String(text || '')
    .trim()
    .toLowerCase()
    .replace(/[!.,…:]+$/g, '')
    .trim();
}

const voiced = new Set(VOICE_OWNED_ALERT_TEXTS.map(normalizeAlertToastText));

export function isVoiceOwnedAlertToast(text) {
  return voiced.has(normalizeAlertToastText(text));
}
