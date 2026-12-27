// Cosmetic evidence of a hostile budget eviction. Lives outside state and keeps
// no entity references. A short overlap covers coalesced draw publications.
const ledgers = new WeakMap();
export const RETIRED_BOLT_SECONDS = .15;
export const RETIRED_BOLT_CELLS = 64 * 3; // id, occupant generation, sim time

export function noteBoltRetirement(state, shot) {
  if (!Number.isSafeInteger(shot.occupantGeneration) || !Number.isFinite(state.simTime)) return;
  let book = ledgers.get(state);
  if (!book) {
    book = { rows: new Float64Array(RETIRED_BOLT_CELLS), start: 0, end: 0 };
    ledgers.set(state, book);
  }
  const { rows } = book;
  if (book.end && state.simTime < rows[book.end - 1]) book.start = book.end = 0;
  if (book.end === rows.length) {
    // In a burst the first casualties are the oldest, most likely already drawn.
    if (rows[2] === state.simTime) return;
    const skip = Math.max(book.start, 3);
    rows.copyWithin(0, skip);
    book.start = 0;
    book.end -= skip;
  }
  rows[book.end++] = shot.id;
  rows[book.end++] = shot.occupantGeneration;
  rows[book.end++] = state.simTime;
}

export function recentBoltRetirements(state) {
  const book = ledgers.get(state);
  if (!book) return null;
  while (book.start < book.end && state.simTime - book.rows[book.start + 2] >= RETIRED_BOLT_SECONDS) book.start += 3;
  if (book.start < book.end && book.rows[book.end - 1] <= state.simTime) return book;
  book.start = book.end = 0;
  return null;
}
