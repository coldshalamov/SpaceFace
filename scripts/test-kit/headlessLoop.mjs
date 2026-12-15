// Synchronous adapter for Node lifecycle fixtures and offline catch-up probes.
// The browser supplies its worker to startLoop directly. These fixtures step
// a caller-owned registry synchronously, so one pending count and cursor serve
// every completed step between paints.
import { FixedStepClock } from '../../src/core/clock.js';
import { createInputCommandSnapshotQueue } from '../../src/core/inputCommandSnapshot.js';
import { advanceFixedTimestep, LOOP_FIXED_DT, MAX_CATCHUP_STEPS, startLoop } from '../../src/core/loop.js';

export function createHeadlessRunner(state, registry, deps = {}) {
  const clock = new FixedStepClock();
  const queue = createInputCommandSnapshotQueue(1);
  const journal = deps.presentationJournal;
  const result = { steps: 0, shedBacklog: false, shedSteps: 0, accumulator: state.accumulator || 0 };
  const idleResult = { steps: 0, shedBacklog: false, shedSteps: 0, accumulator: state.accumulator || 0 };
  let cursor = journal?.getWriteSequence() ?? 0;
  let pending = 0, sequence = 0, generation = 0;
  let advanceUnreported = false;
  const boundary = {
    publishInputCommand(input, tick) { queue.capture(sequence, input, tick); },
  };

  function step(dt) {
    queue.reserve(++sequence, (state.tick || 0) + 1, generation);
    try {
      registry.step(dt, boundary);
      const error = queue.consume(sequence, deps.onInputCommandSnapshot);
      if (error) throw error;
    } catch (error) {
      queue.cancel(sequence);
      throw error;
    }
    state.simCatchupIndex++;
    pending++;
  }

  return {
    fixedDt: LOOP_FIXED_DT, maxSteps: MAX_CATCHUP_STEPS,
    setLifecycleGeneration(value) { generation = value; },
    advance(frameDt, scale = state.timeScale, cap = MAX_CATCHUP_STEPS) {
      state.simCatchupIndex = 0;
      const episodes = clock.shedEpisodes;
      advanceFixedTimestep(state.accumulator, frameDt, scale, step, result, LOOP_FIXED_DT, cap, clock);
      if (clock.shedEpisodes > episodes) state.paceShedSequence = (state.paceShedSequence || 0) + 1;
      state.accumulator = result.accumulator;
      advanceUnreported = true;
      return result;
    },
    // The headless clock already advanced in noteAnimationFrame, before presentationRunner
    // sampled this result for the frame. Report that advance as-is instead of resetting it
    // to zero steps; a later call with no intervening advance reports the idle zero result.
    prepareWithoutAdvance() {
      if (!advanceUnreported) {
        idleResult.accumulator = state.accumulator || 0;
        return idleResult;
      }
      advanceUnreported = false;
      return result;
    },
    interpolationAlpha() { return Math.min(1, Math.max(0, (state.accumulator || 0) / LOOP_FIXED_DT)); },
    consumeLatestCompletedTick(out) {
      if (!pending) return 0;
      out.sequence = out.inputSequence = sequence;
      out.tick = state.tick;
      out.simTime = state.simTime;
      out.lifecycleGeneration = generation;
      out.journalStart = cursor;
      out.journalEnd = cursor = journal?.getWriteSequence() ?? 0;
      const count = pending;
      pending = 0;
      return count;
    },
  };
}

export function startHeadlessLoop(state, registry, deps) {
  const inner = createHeadlessRunner(state, registry, deps);
  let active = true;
  let heldError = null;
  let frameNow = null;
  let lastNow = Number.isFinite(deps.nowMs?.()) ? deps.nowMs() : 0;
  const simulationRunner = {
    ...inner,
    clockOwner: 'worker-local',
    setClockActive(next) {
      const was = active;
      active = next === true;
      if (!active) { lastNow = null; return; }
      if (!was || lastNow === null) {
        const now = deps.nowMs?.();
        lastNow = Number.isFinite(now) ? now : (frameNow ?? 0);
      }
    },
    noteAnimationFrame(now) {
      if (Number.isFinite(now)) frameNow = now;
      if (!active) return;
      const at = Number.isFinite(now) ? now : frameNow;
      if (!Number.isFinite(at)) return;
      if (!Number.isFinite(lastNow)) { lastNow = at; return; }
      const dtMs = Math.max(0, at - lastNow);
      lastNow = at;
      if (dtMs > 0 && !heldError) {
        // presentationRunner calls noteAnimationFrame inside a catch-all, so a sim throw
        // here would vanish. Hold it instead: prepareWithoutAdvance below rethrows it as a
        // closed runner (mirroring the live lane's failLane/assertLaneOpen), landing the
        // throw in frame()'s catch where frameErrorCount records it.
        try { inner.advance(dtMs / 1000, state.timeScale); }
        catch (error) { heldError = error; }
      }
    },
    prepareWithoutAdvance: () => {
      if (heldError) {
        throw new Error(`SimulationRunner is closed — ${heldError?.message ?? String(heldError)}`);
      }
      return inner.prepareWithoutAdvance();
    },
  };
  return startLoop(state, registry, { ...deps, simulationRunner });
}
