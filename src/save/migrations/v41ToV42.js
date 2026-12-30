// INHERIT-CASH: a cleared episode's payment is final. Pre-v42 clears can lack the
// purseClaimed stamp (missions backfills it at load for the same reason) and the
// rankRewarded stamp entirely; migrating both to claimed preserves the one-payment
// rule across Continue — no late rank grant, no salvage top-up, no second purse
// for a clear whose receipts may already have rolled off the log. Clears that
// already carry either stamp keep it untouched.
export function migrateV41ToV42(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return;
  const episodes = data.missions?.episodes;
  if (!episodes || typeof episodes !== 'object' || Array.isArray(episodes)) return;
  for (const record of Object.values(episodes)) {
    if (!record || typeof record !== 'object' || record.clearedAt == null) continue;
    if (record.purseClaimed == null) record.purseClaimed = true;
    if (record.rankRewarded == null) record.rankRewarded = true;
  }
}
