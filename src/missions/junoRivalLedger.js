// fh2-u-juno-rival (fix round) — the Juno Castellane expiry ledger's pure shape.
// Leaf module (no system imports) so every save seam — missionStoryOps
// serialize/deserializeChunked and saveSystem's fallback restore — normalizes
// the ledger identically. missions.js owns WHEN entries are written; this
// module owns WHAT a valid saved ledger/dedupe looks like.

/** Hard cap: only the newest 60 credits are kept as ledger rows. */
export const JUNO_RIVAL_LEDGER_CAP = 60;

function validLedgerRow(row) {
  return row && typeof row === 'object'
    && typeof row.offerId === 'string' && row.offerId
    && typeof row.stationId === 'string' && row.stationId;
}

/**
 * Old saves have no ledger: the default is an empty array (callers preserve
 * absence in the save; read as empty here). Garbled rows drop, duplicate
 * offer ids keep their newest occurrence, and the result is capped at the
 * newest JUNO_RIVAL_LEDGER_CAP rows.
 */
export function normalizeJunoRivalLedger(value) {
  if (!Array.isArray(value)) return [];
  const byId = new Map();
  for (const row of value) {
    if (!validLedgerRow(row)) continue;
    byId.delete(row.offerId); // re-insert: last occurrence wins, at its place
    byId.set(row.offerId, row);
  }
  return [...byId.values()].slice(-JUNO_RIVAL_LEDGER_CAP);
}

/** The dedupe id list: plain non-empty strings, first occurrence wins. */
export function normalizeJunoRivalCreditedIds(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const out = [];
  for (const id of value) {
    if (typeof id !== 'string' || !id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/** Every offer id currently posted on any board in the bag. */
export function junoRivalBoardOfferIds(boards) {
  const ids = new Set();
  if (!boards || typeof boards !== 'object') return ids;
  for (const board of Object.values(boards)) {
    if (!board || !Array.isArray(board.slots)) continue;
    for (const offer of board.slots) {
      if (offer && typeof offer.id === 'string' && offer.id) ids.add(offer.id);
    }
  }
  return ids;
}

/**
 * Reconcile a missions bag in place: normalize both fields, cap the ledger
 * at the newest 60, and rebuild the dedupe list so trimming can never forget
 * an id whose offer is still posted on a board. Absence is preserved: a bag
 * with neither field stays fieldless (old saves roll bit-identically), and a
 * dedupe list that ends up empty is deleted rather than materialised.
 */
export function reconcileJunoRivalLedger(missionsBag) {
  if (!missionsBag || typeof missionsBag !== 'object') return;
  const hadLedger = Array.isArray(missionsBag.junoRivalLedger);
  const hadIds = Array.isArray(missionsBag.junoRivalCreditedIds);
  if (!hadLedger && !hadIds) {
    delete missionsBag.junoRivalLedger;
    delete missionsBag.junoRivalCreditedIds;
    return;
  }
  // Capture ids BEFORE the cap trims them: a trimmed id still owed dedupe
  // (its offer sits on a saved board) survives in the dedupe list below.
  const preTrimIds = hadLedger
    ? missionsBag.junoRivalLedger
      .filter((row) => row && typeof row.offerId === 'string' && row.offerId)
      .map((row) => row.offerId)
    : [];
  const ledger = normalizeJunoRivalLedger(missionsBag.junoRivalLedger);
  const ledgerIds = new Set(ledger.map((row) => row.offerId));
  const boardIds = junoRivalBoardOfferIds(missionsBag.boards);
  const kept = [];
  const seen = new Set();
  for (const id of [...normalizeJunoRivalCreditedIds(missionsBag.junoRivalCreditedIds), ...preTrimIds]) {
    if (seen.has(id)) continue;
    seen.add(id);
    if (ledgerIds.has(id) || boardIds.has(id)) kept.push(id);
  }
  if (hadLedger) missionsBag.junoRivalLedger = ledger;
  else delete missionsBag.junoRivalLedger;
  if (kept.length || hadIds) missionsBag.junoRivalCreditedIds = kept;
  else delete missionsBag.junoRivalCreditedIds;
}
