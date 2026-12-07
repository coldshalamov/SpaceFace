// The one forgiveness table for aiming and latching. Pure data, no imports.
//
// Every number here answers "how wrong may the player's aim or timing be and still get what they
// meant". The rope's ranking, its preview stabiliser and its press admission read this table, so
// the sight shown before the press and the latch taken at the press cannot disagree.
export const INPUT_WINDOWS = Object.freeze({
  // The Line may start this far past its real length: the reach test is maxLength * (1 + this)
  // plus the target radius, for ranking, preview and press alike. The rope itself is not longer.
  rangeMarginFrac: 0.12,
  // A near-tie challenger must lead by switchMargin for holdS seconds before the sight moves to it;
  // a lead of instantMargin moves it on the spot.
  switchMargin: 0.06,
  holdS: 0.14,
  instantMargin: 0.16,
  // In a crowded aim (denseCount or more candidates inside the aim cone) a decisive lead has to be
  // wider, so a rough aim keeps the mark on the one meant instead of trading between neighbours.
  instantMarginDense: 0.24,
  denseCount: 4,
});
