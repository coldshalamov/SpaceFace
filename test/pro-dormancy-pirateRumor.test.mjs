import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { partitionUpdateSystems, updateQueueForThisStep } from '../src/core/catchupPolicy.js';
import { getSystemActivityScope } from '../src/core/activityScheduler.js';
import { pirateRumor } from '../src/systems/pirateRumor.js';

const N = 3600;
const DT = 1 / 60;

// Arithmetic from the rejected conversion, retained only as evidence. The
// arithmetic itself passed; it did not make the whole owner's save boundary
// equivalent. No runtime caller uses this candidate.
const bits = new DataView(new ArrayBuffer(8));
function exponent(value) {
  bits.setFloat64(0, value);
  return (bits.getUint32(0) >>> 20) & 2047;
}
function exactDecayCandidate(heat, delta, count) {
  if (!Number.isFinite(heat) || !(heat > 0) || !(delta > 0) || count === 0) return heat;
  let value = heat;
  let remaining = count;
  while (remaining > 0) {
    value = Math.max(0, value - delta);
    remaining--;
    if (value === 0 || remaining === 0) return value;
    const next = Math.max(0, value - delta);
    if (next === value) return value;
    const bin = exponent(value);
    if (next === 0 || exponent(next) !== bin) continue;
    const unit = 2 ** (bin ? bin - 1023 - 52 : -1074);
    const grid = value / unit;
    const lower = bin ? 2 ** 52 : 0;
    const decrement = (value - next) / unit;
    // The lower neighbour at a normal-bin boundary has half this spacing.
    const jump = Math.min(remaining, Math.max(0, Math.floor((grid - lower - 1) / decrement)));
    if (jump > 0) {
      value = (grid - jump * decrement) * unit;
      remaining -= jump;
    }
  }
  return value;
}

function literalDecay(heat, delta, count) {
  for (let i = 0; i < count; i++) {
    if (Number.isFinite(heat) && heat > 0) heat = Math.max(0, heat - delta);
  }
  return heat;
}

test('pirate rumor rejected candidate: exponent-bin arithmetic remains bit-identical in isolation', () => {
  assert.equal(getSystemActivityScope('pirateRumor'), 'global');
  const cases = [
    [0, 0.0015], [1, 0], [1, Infinity], [Number.MIN_VALUE * 7, Number.MIN_VALUE],
    [2 ** -1022, Number.MIN_VALUE], [Number.MAX_VALUE, 0.0015],
    [0.18, 0.003 / 60], [5, 0.003 * 0.49999999999954525],
    [4.450147717014433e-308, 2.5e-323],
  ];
  for (const e of [-100, -5, 0, 3, 10, 500, 1023]) {
    const boundary = 2 ** e;
    const unit = 2 ** (e - 52);
    for (const initial of [boundary - unit / 2, boundary, boundary + unit, boundary * 1.5]) {
      for (const delta of [unit / 2, unit * 1.5, unit * 2.5, boundary / 128]) cases.push([initial, delta]);
    }
  }
  const state = createGameState(4242);
  for (let i = 0; i < 200; i++) {
    const heat = 2 ** Math.floor(state.rng() * 30 - 15) * (1 + state.rng());
    cases.push([heat, heat * state.rng() / 3000]);
  }
  for (const [heat, delta] of cases) {
    for (const count of [0, 1, 2, 7, N]) {
      assert.equal(exactDecayCandidate(heat, delta, count), literalDecay(heat, delta, count),
        `${heat} - ${delta}, repeated ${count} times`);
    }
  }
  assert.equal(exactDecayCandidate(1, Number.MIN_VALUE, 1e12), 1);
});

function fixture(correction = null) {
  const state = { mode: 'flight', tick: 0, simTime: 0, runtime: { profileId: 'production' },
    world: { currentSectorId: 'here' }, pirateRumor: { schemaVersion: 1,
      zones: { 'here:z': { sectorId: 'here', zoneId: 'z', heat: 10 } },
      counterIntelReceipts: [], counterIntelProfileZones: {}, lastRouteFeedbackPlanKey: null } };
  const bus = createBus();
  const owner = Object.create(pirateRumor);
  owner.init({ state, bus });
  let lastOwnerTime = 0;
  let restored = null;
  // The proposed clock continuation is confined to this witness. The actual
  // calendar dispatch and every heat subtraction use the published owners.
  owner.update = function (dt, current) {
    if (restored) {
      if (correction === 'elapsed' || (correction === 'mode-gated' && restored.mode === 'flight')) {
        dt = Math.max(0, current.simTime - restored.lastOwnerTime);
      }
      restored = null;
    }
    lastOwnerTime = current.simTime;
    pirateRumor.update.call(this, dt, current);
  };
  const partitions = partitionUpdateSystems([owner], { state, bus });
  return { state, bus, owner, partitions,
    reloadCandidate() {
      // These are the real calendar reset events. JSON preserves the exact
      // candidate's saved boundary; it is not a shipped pirate-rumor save slot.
      const saved = JSON.parse(JSON.stringify({ bag: state.pirateRumor, lastOwnerTime, mode: state.mode }));
      bus.emit('save:restoring', {});
      state.pirateRumor = saved.bag;
      restored = saved;
      bus.emit('save:loaded', {});
    } };
}

function dispatch(f) {
  for (const owner of updateQueueForThisStep(f.partitions, f.state)) {
    owner.update(f.partitions.updateDt(owner, DT, f.state), f.state);
  }
}

for (const [correction, rejectedHeat] of [['elapsed', 9.9962], ['mode-gated', 9.9967]]) {
  test(`pirate rumor rejected ${correction} clock: docked-save mismatch persists through 3600 ticks`, () => {
    const awake = fixture();
    const saved = fixture(correction);
    try {
      for (let tick = 1; tick <= 75; tick++) {
        for (const f of [awake, saved]) {
          f.state.tick = tick;
          f.state.simTime = tick * DT;
          dispatch(f);
        }
      }
      for (const f of [awake, saved]) { f.state.mode = 'docked'; dispatch(f); }
      saved.reloadCandidate();
      for (const f of [awake, saved]) {
        f.state.mode = 'flight';
        f.state.tick = 76;
        f.state.simTime = 76 * DT;
        f.state.clockWake = { calendar: true };
        dispatch(f);
        delete f.state.clockWake;
      }
      assert.equal(awake.state.pirateRumor.zones['here:z'].heat, 9.99665);
      assert.equal(saved.state.pirateRumor.zones['here:z'].heat, rejectedHeat);
      for (let tick = 77; tick <= N; tick++) {
        for (const f of [awake, saved]) {
          f.state.tick = tick;
          f.state.simTime = tick * DT;
          dispatch(f);
        }
      }
      const message = `pirateRumor rejected ${correction}: first resumed heat ${rejectedHeat} differs from never-saved 9.99665; calendar save boundary is not exact`;
      if (process.env.SF_DORMANCY_REQUIRE_EQUIVALENCE === '1') {
        assert.deepEqual(saved.state.pirateRumor, awake.state.pirateRumor, message);
      } else {
        assert.notDeepEqual(saved.state.pirateRumor, awake.state.pirateRumor, message);
      }
    } finally {
      awake.partitions.dispose(); saved.partitions.dispose();
      awake.owner.destroy(); saved.owner.destroy();
    }
  });
}
