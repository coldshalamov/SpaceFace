// These effects have no entity pose. Publish with the actors instead of the
// slower domain clock. The first cell names only the sections actually present.
import { createBroodFrameView, writeBroodFrame } from './broodDrawFrames.js';
import { createEmergentFrameView, writeEmergentFrame } from './emergentDrawFrames.js';
import { createCapitalClockView, interpolateCapitalClocks, writeCapitalClocks } from './capitalDrawClocks.js';
import { recentBoltRetirements, RETIRED_BOLT_CELLS } from '../combat/projectileRetirements.js';

const BROOD = 1, SHOTS = 2, BURST = 4, CLOCKS = 8, RETIRED = 16;
const BURSTS = ['gravity', 'lance', 'grip', 'saucer_horizon'];

export function writeCombatEffects(state, dest) {
  const brood = state.swarmBrood, wedge = state.hullBurst;
  let flags = 0, at = 1;
  if (brood && (brood.aliveCount || brood.poolCount || brood.lobCount || brood.segAliveCount || brood.beams?.length)) {
    at = writeBroodFrame(brood, dest, at);
    if (at < 0) return 0;
    flags |= BROOD;
  }
  const end = writeEmergentFrame(state.emergent, dest, at);
  if (end !== at) { flags |= SHOTS; at = end; }
  if (wedge?.phase === 'active') {
    flags |= BURST;
    dest[at++] = BURSTS.indexOf(wedge.kind);
    dest[at++] = wedge.hits | 0;
    dest[at++] = +!!wedge.grip;
  }
  const afterClocks = writeCapitalClocks(state, dest, at);
  if (afterClocks !== at) { flags |= CLOCKS; at = afterClocks; }
  const book = recentBoltRetirements(state);
  if (book && at + book.end - book.start < dest.length) {
    flags |= RETIRED;
    for (let i = book.start; i < book.end; i++) dest[at++] = book.rows[i];
    dest[at++] = book.end - book.start;
  }
  if (!flags || at > dest.length) return 0;
  dest[0] = flags;
  return at;
}

function reader() {
  const brood = createBroodFrameView(), weapons = createEmergentFrameView();
  const active = { picture: weapons.picture }, clocks = createCapitalClockView();
  const wedge = { phase: 'active', kind: null, hits: 0, grip: false };
  const result = { swarmBrood: null, emergent: null, hullBurst: null };
  const retired = { rows: null, start: 0, end: 0 };
  result.read = ({ data, count }) => {
    const flags = count ? data[0] : 0;
    result.boltRetirements = null;
    if (flags & RETIRED) {
      const n = data[--count];
      if (n > 0 && n <= RETIRED_BOLT_CELLS && n % 3 === 0 && n < count) {
        retired.rows = data;
        retired.end = count;
        retired.start = count -= n;
        result.boltRetirements = retired;
      }
    }
    let at = 1;
    if (flags & BROOD) at = brood.read(data, at);
    if (flags & SHOTS && at > 0) at = weapons.read(data, at);
    if (flags & BURST && at > 0) {
      wedge.kind = BURSTS[data[at++]];
      wedge.hits = data[at++];
      wedge.grip = !!data[at++];
    }
    const withClocks = (flags & CLOCKS) && at > 0 && at < count;
    const ok = at === count || withClocks;
    result.capitalDrawClocks = withClocks && clocks.read(data, at) === count ? clocks.view : null;
    result.swarmBrood = ok && (flags & BROOD) ? brood.view : null;
    result.emergent = ok && (flags & SHOTS) ? active : null;
    result.hullBurst = ok && (flags & BURST) ? wedge : null;
  };
  return result;
}

function betweenBodies(a, b, t) {
  // A reused slot or a new wave must appear at its own spawn.
  if (!a || !b || a.wave !== b.wave) return;
  for (let i = 0; i < a.cap; i++) {
    if (!a.alive[i] || !b.alive[i] || a.family[i] !== b.family[i] || a.seedPhase[i] !== b.seedPhase[i]) continue;
    a.px[i] += t * (b.px[i] - a.px[i]);
    a.pz[i] += t * (b.pz[i] - a.pz[i]);
    const da = b.heading[i] - a.heading[i];
    a.heading[i] += t * (da > Math.PI ? da - 2 * Math.PI : da < -Math.PI ? da + 2 * Math.PI : da);
  }
  if (a.lobCount && b.lobCount) for (let i = 0; i < a.lobAlive.length; i++) {
    if (!a.lobAlive[i] || !b.lobAlive[i] || a.lobT[i] > b.lobT[i] || a.lobTurned[i] !== b.lobTurned[i]) continue;
    a.lobX[i] += t * (b.lobX[i] - a.lobX[i]);
    a.lobZ[i] += t * (b.lobZ[i] - a.lobZ[i]);
    a.lobT[i] += t * (b.lobT[i] - a.lobT[i]);
  }
}

function betweenShots(a, b, t, span) {
  if (!a || !b) return;
  let j = 0;
  // Both arrays are in ascending slot order. Reject a newly recycled round.
  for (let i = 0; i < a.length && j < b.length; i++) {
    const p = a[i];
    while (j < b.length && b[j].slot < p.slot) j++;
    const q = b[j];
    if (!q || q.slot !== p.slot || q.kind !== p.kind) continue;
    const dx = q.x - p.x, dy = q.y - p.y, dz = q.z - p.z;
    if (dx * dx + dy * dy + dz * dz > 4 + 2 * span * span * (q.vx * q.vx + q.vy * q.vy + q.vz * q.vz)) continue;
    p.x += dx * t; p.y += dy * t; p.z += dz * t;
  }
}

function buffer() { return { time: -Infinity, data: new Float64Array(0), count: 0 }; }

export function createCombatEffectView() {
  let previous = buffer(), latest = buffer();
  let shown, next, epoch, generation, seen = false, presented = NaN;
  function clear(state) {
    latest.count = previous.count = 0;
    latest.time = previous.time = -Infinity;
    epoch = generation = undefined;
    shown = next = null;
    presented = NaN;
    if (state) state.swarmBrood = state.emergent = state.hullBurst = state.capitalDrawClocks = state.boltRetirements = null;
    seen = false;
  }
  function accept(frame) {
    if (epoch !== frame.epoch || generation !== frame.lifecycleGeneration || frame.simTime < latest.time) {
      previous.time = latest.time = -Infinity;
      previous.count = latest.count = 0;
      shown = next = null;
    }
    epoch = frame.epoch;
    generation = frame.lifecycleGeneration;
    if (frame.simTime !== latest.time) {
      const old = previous; previous = latest; latest = old;
    }
    latest.time = frame.simTime;
    const n = latest.count = frame.effectCount || 0;
    if (n > 0) {
      // The render table recycles its slot copies as soon as this read returns.
      if (latest.data.length < n) latest.data = new Float64Array(Math.max(n, latest.data.length * 2));
      for (let i = 0; i < n; i++) latest.data[i] = frame.effects[i];
    }
    presented = NaN;
  }
  function present(state, time) {
    if (!latest.count && !previous.count && !seen) return;
    const moment = Number.isFinite(time) ? Math.max(previous.time, Math.min(time, latest.time)) : latest.time;
    const old = moment < latest.time && Number.isFinite(previous.time);
    const src = old ? previous : latest;
    if (!src.count) {
      if (seen) state.swarmBrood = state.emergent = state.hullBurst = state.capitalDrawClocks = state.boltRetirements = null;
      seen = false;
      return;
    }
    if (moment !== presented || !seen) {
      shown ??= reader();
      shown.read(src);
      if (old && latest.count && moment > previous.time) {
        next ??= reader();
        next.read(latest);
        const span = latest.time - previous.time, t = (moment - previous.time) / span;
        interpolateCapitalClocks(shown.capitalDrawClocks, next.capitalDrawClocks, t);
        betweenBodies(shown.swarmBrood, next.swarmBrood, t);
        betweenShots(shown.emergent?.picture.projectiles, next.emergent?.picture.projectiles, t, span);
      }
      presented = moment;
    }
    state.swarmBrood = shown.swarmBrood;
    state.emergent = shown.emergent;
    state.hullBurst = shown.hullBurst;
    state.capitalDrawClocks = shown.capitalDrawClocks;
    state.boltRetirements = shown.boltRetirements;
    seen = true;
  }
  return { accept, present, clear };
}
