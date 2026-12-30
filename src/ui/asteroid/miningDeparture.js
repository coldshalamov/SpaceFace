// Leaving the rock: one session end, one close, one extraction report.
//
// The report is built from the session-ended receipt, never from the board on screen. Ending the
// session sets off a charge left cooking, and in the worker build that ore is only known once the
// receipt comes back, which can be after the screen has closed.
const FADE_MS = 400;

/** `close()` shuts the mine if it is still the front screen and says whether it did. */
export function createMiningDeparture({ close, schedule = setTimeout }) {
  let visit = null;   // the session on the board
  let parting = null; // the last one left, whose receipt may still be on its way
  const newVisit = (requestId = null) => ({ requestId, ending: false, leaving: false, closed: false, receipt: undefined, report: null });
  const end = (v, endSession) => {
    if (v.ending) return;
    v.ending = true;
    endSession();
  };
  const settle = (v) => {
    if (!v.closed || v.receipt === undefined || !v.report) return;
    const { report } = v;
    v.report = null;
    report(v.receipt);
  };
  return {
    get leaving() { return !!visit?.leaving; },
    begin(requestId) { visit = newVisit(requestId); },
    /** Feed every session-ended receipt here; only the one for this visit counts. */
    receive(receipt) {
      if (receipt?.requestId == null) return;
      for (const v of [visit, parting]) {
        if (v?.requestId === receipt.requestId) { v.receipt = receipt; settle(v); return; }
      }
    },
    /** `report(receipt)` runs once, after the close; receipt is null when there was no session to end. */
    leave({ owned, endSession, report }) {
      visit ||= newVisit();
      if (visit.leaving) return false;
      const v = parting = visit;
      v.leaving = true;
      v.report = report;
      end(v, endSession);
      if (!owned && v.receipt === undefined) v.receipt = null;
      schedule(() => { v.closed = close(); settle(v); }, FADE_MS);
      return true;
    },
    /** The screen went away, by leaving or otherwise. */
    stop(endSession) {
      if (visit) end(visit, endSession);
      visit = null;
    },
  };
}
