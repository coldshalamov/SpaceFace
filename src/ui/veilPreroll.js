// HITCH-HUNT-2: pre-roll behind the veil.
//
// The flight veil used to lift on the first submitted world frame once pipeline admissions settled.
// The frames right after it were the slowest of the run (soak, first Swarm launch: 217 / 250 / 150 /
// 117 / 167 ms): the first presented flight frames pay first-use costs — the first HUD layout,
// buffer and texture uploads, the first post passes. A shipped game presents those frames behind
// its loading screen. The veil now lifts only after a run of consecutive frames came in under a
// frame budget while the real scene was being presented, with a hard cap so it can never hang.
// Quality is never touched; only when the picture is uncovered.

export const PREROLL_SMOOTH_FRAMES = 4;
export const PREROLL_FRAME_MS = 40;
export const PREROLL_CAP_MS = 2500;

export function createVeilPreroll({
  frames = PREROLL_SMOOTH_FRAMES,
  frameMs = PREROLL_FRAME_MS,
  capMs = PREROLL_CAP_MS,
} = {}) {
  let lastAt = null;
  let run = 0;
  let readySince = null;
  let worstMs = 0;
  let counted = 0;
  return {
    /** One presented frame at time t; `ready` = the real scene is up behind the veil. */
    frame(t, ready) {
      if (!Number.isFinite(t)) return;
      if (!ready) { lastAt = t; run = 0; return; }
      if (readySince === null) readySince = t;
      if (lastAt !== null) {
        const dt = t - lastAt;
        counted += 1;
        if (dt > worstMs) worstMs = dt;
        run = dt <= frameMs ? run + 1 : 0;
      }
      lastAt = t;
    },
    /** True once the run of smooth frames is long enough, or the cap since ready has passed. */
    settled(now) {
      if (run >= frames) return true;
      return readySince !== null && Number.isFinite(now) && now - readySince >= capMs;
    },
    capped(now) {
      return run < frames && readySince !== null && Number.isFinite(now) && now - readySince >= capMs;
    },
    snapshot(now) {
      return { smoothRun: run, framesSeen: counted, worstMs: Math.round(worstMs),
        waitedMs: readySince === null || !Number.isFinite(now) ? 0 : Math.round(now - readySince) };
    },
  };
}
