// Step p99/max rows for the sim budget gate (fh2-perf-p99-gate), plus the burst segment.
//
// The owner goal is p99 step, not mean (PERFORMANCE-PLAN.md section 2): this row reports the
// overall step p99 and max, and — inside the measured span — a wave-arrival segment (a real
// materializeWaveBatch arrival) and a mass-death segment (the combat owner's own kill path over
// the live hostile ships), each with its own p99/max, so the burst jobs are exercised by every
// budget run. Wall-clock milliseconds are noisy on a shared machine, so these rows are ADVISORY:
// scripts/engine/budget-check.mjs records them per scene in budget.json and the lead reads them
// once per landed batch; the exact counters (budget.mjs) stay the hard gate. Final goals at
// swarm12: p99 at most 8 ms, max at most 33 ms; the hard ceilings owned by the allocation job are
// 150 KB allocated per tick and 6 GC pauses a minute. Recorded current numbers live in
// design/program/engine/budget.json; later jobs tighten them.
//
// The bench child must run under the shell semi-space flags: electron/main.cjs pins the nursery
// at 128 MB per semi-space (--min-semi-space-size=128 --max-semi-space-size=128, js-flags forwarded
// to every isolate) because V8's utilization controller otherwise settles near 16 MB and burst
// scavenges land inside presented frames. budget-check.mjs spawns the bench with those flags.
//
// Active under --profile, --budget or --p99. The burst segment fires only under --budget/--p99/
// --profile on a swarm run (state.run active); a plain --profile spot bench without a run reports
// the overall rows and burst: null. Triggers are measured-tick fractions, so the segment is
// deterministic: the materializer draws from its seeded batch stream and the kills take the live
// hostile ships in entity-list order through combat.kill, the damage router's own kill door.

export const id = 'p99';

export const STEP_P99_ROW = 'stepP99Ms';
export const STEP_MAX_ROW = 'stepMaxMs';
export const WAVE_ARRIVAL_P99_ROW = 'waveArrivalP99Ms';
export const WAVE_ARRIVAL_MAX_ROW = 'waveArrivalMaxMs';
export const MASS_DEATH_P99_ROW = 'massDeathP99Ms';
export const MASS_DEATH_MAX_ROW = 'massDeathMaxMs';
export const P99_ROW_IDS = Object.freeze([
  STEP_P99_ROW, STEP_MAX_ROW, WAVE_ARRIVAL_P99_ROW, WAVE_ARRIVAL_MAX_ROW, MASS_DEATH_P99_ROW, MASS_DEATH_MAX_ROW,
]);
export const SEMI_SPACE_FLAGS = '--min-semi-space-size=128 --max-semi-space-size=128';
export const FINAL_GOALS = Object.freeze({
  swarm12StepP99MsMax: 8, swarm12StepMaxMsMax: 33, allocBytesPerTickMax: 150 * 1024, gcPausesPerMinuteMax: 6,
});

const r3 = (v) => Math.round(v * 1000) / 1000;
const quantile = (sorted, p) => (sorted.length
  ? sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))] : null);

/** p99/max of one tick-time window, with the bench's own quantile rule. Null for an empty window. */
export function stepStats(times) {
  if (!times || !times.length) return { p99: null, max: null, ticks: 0 };
  const sorted = times.slice().sort((a, b) => a - b);
  return { p99: r3(quantile(sorted, 0.99)), max: r3(sorted.at(-1)), ticks: times.length };
}

/**
 * Where the burst segments sit in a measured span of `steps` ticks: arrival on the first third,
 * mass death on the second, each segment the following window. Spans under 90 ticks are too
 * short to burst without swallowing the run, so they report no segments.
 */
export function burstWindows(steps) {
  const n = Math.floor(Number(steps));
  if (!Number.isFinite(n) || n < 90) return null;
  const len = Math.min(120, Math.max(10, Math.floor(n / 10)));
  return {
    waveArrival: { at: Math.floor(n / 3), len },
    massDeath: { at: Math.floor((2 * n) / 3), len },
  };
}

const BURST_COUNT = 8;

export async function collect({ argv, scene, host, state, profile }) {
  const active = profile === true || argv.profile === true || argv.budget === true || argv.p99 === true;
  if (!active) return null;
  const steps = Number(argv.steps || 3600);
  const windows = burstWindows(steps);
  const burst = {
    waveArrival: { triggered: false, admitted: 0, requested: BURST_COUNT },
    massDeath: { triggered: false, killed: 0, considered: BURST_COUNT },
  };
  const segmentTimes = { waveArrival: [], massDeath: [] };
  const segmentArmed = { waveArrival: false, massDeath: false };
  let overallTimes = null;
  let materializeWaveBatch = null;
  let cohortTag = 'survival';

  function fireWaveArrival() {
    burst.waveArrival.triggered = true;
    try {
      const run = state && state.run;
      if (!run || run.phase !== 'active') { burst.waveArrival.reason = 'no-active-run'; return; }
      segmentArmed.waveArrival = true;
      const helpers = host && host.runtime && typeof host.runtime.getHelpers === 'function'
        ? host.runtime.getHelpers() : null;
      const waveSys = host && host.registry && typeof host.registry.get === 'function'
        ? host.registry.get('survivalWave') : null;
      const ctx = helpers && helpers.spawnBudget && helpers.spawnEntity
        ? { state, registry: host.registry, bus: host.bus, helpers }
        : (waveSys && waveSys.ctx ? waveSys.ctx : null);
      if (!ctx || !materializeWaveBatch) { burst.waveArrival.reason = 'no-wave-materializer'; return; }
      // The crowd top-up precedent (bench-sim-fight --crowd): lift the live cap to the budget's
      // own hard ceiling so the arrival batch is admitted on its merits, not on room fullness.
      if (state.spawnBudget && Number.isFinite(state.spawnBudget.max) && state.spawnBudget.max < 40) {
        state.spawnBudget.max = 40;
      }
      const receipt = materializeWaveBatch(ctx, {
        swarm: true, enemyId: 'wasp_swarmer', count: BURST_COUNT,
        wave: Number.isInteger(run.wave) ? run.wave : 1, seed: 73311, gateGroup: 'nw',
        ownerId: 'survival-wave:bench-p99-burst', packageIndex: 90, batchIndex: 990,
        role: 'mass',
      });
      burst.waveArrival.admitted = (receipt && receipt.admitted) || 0;
      burst.waveArrival.requested = (receipt && receipt.requested) || BURST_COUNT;
    } catch (err) {
      burst.waveArrival.reason = String((err && err.message) || err).slice(0, 200);
    }
  }

  function fireMassDeath() {
    burst.massDeath.triggered = true;
    try {
      // Same guard as the arrival: outside a swarm run (Adventure) there is no burst segment to
      // sample, and killing ambient ships there would spend story entities on a bench artifact.
      if (!state || !state.run || state.run.phase !== 'active') { burst.massDeath.reason = 'no-active-run'; return; }
      segmentArmed.massDeath = true;
      const player = state && state.entities && state.playerId != null
        ? state.entities.get(state.playerId) : null;
      const combat = host && host.registry && typeof host.registry.get === 'function'
        ? host.registry.get('combat') : null;
      let killed = 0;
      for (const e of (state && state.entityList) || []) {
        if (killed >= BURST_COUNT) break;
        if (!e || e.alive === false || e.type !== 'ship' || e.id === state.playerId) continue;
        if (player && e.team === player.team) continue;
        // Run-cohort hulls only, never a boss record: the segment samples the ordinary
        // death-payout burst (wrecks, chips, receipts), not encounter-end machinery.
        if (!e.data || e.data.runCohort !== cohortTag || e.data.boss) continue;
        const before = e.alive !== false;
        if (combat && typeof combat.kill === 'function') combat.kill(e, state.playerId, {});
        else e.alive = false;
        if (before && e.alive === false) killed++;
      }
      burst.massDeath.killed = killed;
    } catch (err) {
      burst.massDeath.reason = String((err && err.message) || err).slice(0, 200);
    }
  }

  return {
    async start() {
      // Loaded lazily (budget.mjs precedent): a bench that never bursts must not pay the
      // materializer's import graph, and --help stays light.
      if (windows && (argv.budget === true || argv.p99 === true || argv.profile === true)) {
        const mod = await import('../../../src/systems/waveMaterialization.js');
        materializeWaveBatch = mod.materializeWaveBatch;
        if (typeof mod.SURVIVAL_COHORT_TAG === 'string') cohortTag = mod.SURVIVAL_COHORT_TAG;
      }
    },
    beforeStep(at) {
      if (!windows) return;
      if (at === windows.waveArrival.at) fireWaveArrival();
      if (at === windows.massDeath.at) fireMassDeath();
    },
    afterStep(at, _t0, dt) {
      if (!windows) return;
      if (segmentArmed.waveArrival
        && at >= windows.waveArrival.at && at < windows.waveArrival.at + windows.waveArrival.len) {
        segmentTimes.waveArrival.push(dt);
      }
      if (segmentArmed.massDeath
        && at >= windows.massDeath.at && at < windows.massDeath.at + windows.massDeath.len) {
        segmentTimes.massDeath.push(dt);
      }
    },
    afterRun(_out, times) {
      overallTimes = times;
    },
    finish(out) {
      const overall = stepStats(overallTimes);
      const wave = stepStats(segmentTimes.waveArrival);
      const death = stepStats(segmentTimes.massDeath);
      out.p99Rows = {
        scene,
        [STEP_P99_ROW]: overall.p99,
        [STEP_MAX_ROW]: overall.max,
        ticks: overall.ticks,
        ...(wave.ticks ? { [WAVE_ARRIVAL_P99_ROW]: wave.p99, [WAVE_ARRIVAL_MAX_ROW]: wave.max } : {}),
        ...(death.ticks ? { [MASS_DEATH_P99_ROW]: death.p99, [MASS_DEATH_MAX_ROW]: death.max } : {}),
        burst: {
          waveArrival: { ...burst.waveArrival, windowTicks: wave.ticks },
          massDeath: { ...burst.massDeath, windowTicks: death.ticks },
        },
        semiSpaceFlags: SEMI_SPACE_FLAGS,
        finalGoals: FINAL_GOALS,
      };
    },
  };
}

export function format(res, { section }) {
  if (section === 'summary' && res.p99Rows) {
    const r = res.p99Rows;
    const burst = r.burst || {};
    const wa = burst.waveArrival || {};
    const md = burst.massDeath || {};
    return { lines: [
      'P99_ROWS ' + JSON.stringify(r),
      `step p99 ${r[STEP_P99_ROW]} ms  max ${r[STEP_MAX_ROW]} ms (advisory; final goals swarm12 p99 <= ${FINAL_GOALS.swarm12StepP99MsMax} ms, max <= ${FINAL_GOALS.swarm12StepMaxMsMax} ms; hard ceilings alloc <= ${FINAL_GOALS.allocBytesPerTickMax} B/tick, GC <= ${FINAL_GOALS.gcPausesPerMinuteMax}/min)`
        + `  wave-arrival p99 ${r[WAVE_ARRIVAL_P99_ROW] ?? '-'} max ${r[WAVE_ARRIVAL_MAX_ROW] ?? '-'} (admitted ${wa.admitted ?? 0}/${wa.requested ?? 0}${wa.reason ? ', ' + wa.reason : ''})`
        + `  mass-death p99 ${r[MASS_DEATH_P99_ROW] ?? '-'} max ${r[MASS_DEATH_MAX_ROW] ?? '-'} (killed ${md.killed ?? 0}${md.reason ? ', ' + md.reason : ''})`
        + `  semi-space ${SEMI_SPACE_FLAGS} (electron/main.cjs shell flags)`,
    ] };
  }
}
