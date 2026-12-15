// Loaded only by the save worker when the player has an older flight to recover.
export async function prepareLegacyFlight(raw) {
  const { decodeSaveEnvelopeText, restorePrepareSaveJson, SAVE_IMPORT_MAX_BYTES, saveImportByteLength }
    = await import('../saveWorker.js');
  if (saveImportByteLength(raw) > SAVE_IMPORT_MAX_BYTES) return { reason: 'import_too_large' };
  const decoded = await decodeSaveEnvelopeText(raw);
  if (!decoded.ok) return decoded;
  const prepared = restorePrepareSaveJson(decoded.text);
  if (!prepared.ok) return prepared;
  const { env } = prepared;
  const { slotCardFromEnvelopeData, runMigrations } = await import('../saveSystem.js');
  const { savedContentIssue } = await import('../saveContentCheck.js');
  const card = slotCardFromEnvelopeData(env.slot, env);
  if (!Number.isFinite(Date.parse(card.savedAt)) || card.playtimeS < 0) return { reason: 'bad_format' };
  // Migrate the parsed candidate for validation only. Keep the exact original
  // envelope and checksum for the ordinary restore path and player exports.
  if (!runMigrations(env.data, env.version)) return { reason: 'migration_failed' };
  const reason = savedContentIssue(env.data);
  if (reason) return { reason };
  const meta = env.data.meta;
  const identity = meta?.campaignId || env.campaignId || (Number.isSafeInteger(meta?.seed)
    ? [meta.seed, meta.createdAt || ''] : [env.savedAt, env.checksum]);
  return { identity, card, text: decoded.text };
}
