// fh2-u-champion-bounties (fix round) — the champion bounty completion ledger's pure shape.
// Leaf module (no system imports) so every save seam — missionStoryOps
// serialize/deserializeChunked and saveSystem's fallback restore — normalizes
// the ledger identically, exactly like junoRivalLedger.js. missions.js owns
// WHEN entries are written (the lazy stamp at bounty completion); this module
// owns WHAT a valid saved ledger looks like.

/**
 * Known champion ids that can ever appear in the ledger. Mirrors the one-row
 * catalogue CHAMPION_BOUNTY_CHAMPIONS in src/systems/survivalRecords.js (and
 * the single id missions.js hard-checks in _syncChampionBountyOffer); unknown
 * ids are dropped, which also bounds the saved size to this list.
 */
export const CHAMPION_BOUNTY_LEDGER_IDS = Object.freeze(['iron_maw']);

/**
 * Normalize a saved championBountyLedger to an object of known champion ids
 * to their completed stamp. Old saves have no ledger: the default is {}
 * (callers preserve absence in the save; read as empty here). A bare `true`
 * completed flag reads as a stamp with no sim time; garbage rows drop.
 */
export function normalizeChampionBountyLedger(value) {
  const out = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const id of CHAMPION_BOUNTY_LEDGER_IDS) {
    const row = value[id];
    if (row === true) {
      out[id] = { atSimTime: null };
    } else if (row && typeof row === 'object' && !Array.isArray(row)) {
      out[id] = {
        atSimTime: Number.isFinite(row.atSimTime) && row.atSimTime >= 0 ? row.atSimTime : null,
      };
    }
  }
  return out;
}
