// What the mine does when its board does not arrive. A load that fails is tried again by itself a
// couple of times. After that, or when a load has gone quiet, the pilot is offered the choice.
const RETRY_AFTER_S = [1, 3];
const QUIET_S = 30; // a slow load is left running past this; only the offer appears

/** `rebuild()` throws the current board away; the frame loop builds the next one. */
export function createBoardRecovery({ rebuild }) {
  let tries = 0;
  let waitedS = 0;
  let stage = '';
  let offered = false;
  const restart = () => {
    waitedS = 0;
    stage = '';
    offered = false;
    rebuild();
  };
  return {
    /** True while the pilot should be offered another try. */
    get offered() { return offered; },
    reset() { tries = 0; waitedS = 0; stage = ''; offered = false; },
    /** Feed the board's readiness once per frame. */
    update({ ready, failed, terrain, rover }, dt) {
      if (ready) { this.reset(); return; }
      const now = failed ? 'failed' : `${!!terrain}:${!!rover}`;
      if (now !== stage) { stage = now; waitedS = 0; offered = false; }
      waitedS += dt;
      if (!failed) offered = waitedS >= QUIET_S;
      else if (tries >= RETRY_AFTER_S.length) offered = true;
      else if (waitedS >= RETRY_AFTER_S[tries]) { tries++; restart(); }
    },
    retry() { tries = 0; restart(); },
  };
}
