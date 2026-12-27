import { isSwarmIronMawFight } from '../combat/capitalBossGeometry.js';

// One count followed by at most three scores. The slow fight mirror still owns
// the actual move, shapes and gameplay state. Never advance a score from wall time.
const MAX_FIGHTS = 3, STRIDE = 14;

// Existing score identifiers are strings. Keep them off the numeric pose lane.
function key(value) {
  if (!value) return 0;
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  return hash >>> 0;
}

function live(f) {
  return f?.started === true && !f.suspended && f.terminal == null && !f.bossKilled;
}

export function writeCapitalClocks(state, dest, start) {
  const fights = state.capitalBossEncounters?.fights;
  if (!fights) return start;
  let at = start + 1, count = 0;
  for (const id in fights) {
    const f = fights[id];
    if (!live(f) || !Number.isSafeInteger(f.bossId) || !Number.isSafeInteger(f.clock) || f.clock < 0) continue;
    const boss = state.entities?.get(f.bossId);
    if (!boss?.alive || !Number.isSafeInteger(boss.occupantGeneration ?? 0) ||
        !Number.isSafeInteger(f.wave ?? 0) || !Number.isSafeInteger(f.actIndex ?? -1)) continue;
    const move = f.cast || f.recovery;
    if (move && !Number.isSafeInteger(move.startedAt)) continue;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const fed = isSwarmIronMawFight(f) ? state.swarm?.mawFedAt : null;
    dest[at++] = f.bossId;
    dest[at++] = boss.occupantGeneration ?? 0;
    dest[at++] = f.wave ?? 0;
    dest[at++] = key(f.fightId);
    dest[at++] = key(f.encounterId);
    dest[at++] = f.actIndex ?? -1;
    dest[at++] = key(f.phase);
    dest[at++] = key(f.cast?.id);
    dest[at++] = key(move?.beatId);
    dest[at++] = move?.startedAt ?? -1;
    dest[at++] = f.recovery?.cancelled ? 1 : 0;
    dest[at++] = f.clock;
    dest[at++] = now;
    dest[at++] = Number.isFinite(fed) && fed <= now && now - fed < 0.5 ? fed : -1;
    if (++count === MAX_FIGHTS) break;
  }
  if (!count) return start;
  dest[start] = count;
  return at;
}

export function createCapitalClockView() {
  const result = { count: 0, rows: [{}, {}, {}] };
  return {
    get view() { return result.count ? result : null; },
    read(src, start) {
      result.count = 0;
      if (!src || !Number.isInteger(start) || start < 0) return -1;
      const count = src[start];
      if (!Number.isInteger(count) || count < 1 || count > MAX_FIGHTS) return -1;
      const end = start + 1 + STRIDE * count;
      if (end > src.length) return -1;
      let at = start + 1;
      for (let i = at; i < end; i++) if (!Number.isFinite(src[i])) return -1;
      for (let i = 0; i < count; i++) {
        const row = result.rows[i];
        row.bossId = src[at++];
        row.life = src[at++];
        row.wave = src[at++];
        row.fight = src[at++];
        row.encounter = src[at++];
        row.act = src[at++];
        row.phase = src[at++];
        row.cast = src[at++];
        row.beat = src[at++];
        row.startedAt = src[at++];
        row.cancelled = src[at++];
        row.clock = src[at++];
        row.simTime = src[at++];
        row.fedAt = src[at++];
        if (!Number.isSafeInteger(row.bossId) || !Number.isSafeInteger(row.life) ||
            !Number.isSafeInteger(row.clock) || row.clock < 0 || row.startedAt > row.clock ||
            row.fedAt > row.simTime || (row.cancelled !== 0 && row.cancelled !== 1)) return -1;
      }
      result.count = count;
      return at;
    },
  };
}

export function interpolateCapitalClocks(earlier, later, t) {
  if (!earlier || !later || !(t > 0 && t <= 1)) return;
  for (let i = 0; i < earlier.count; i++) {
    const a = earlier.rows[i];
    for (let j = 0; j < later.count; j++) {
      const b = later.rows[j];
      if (a.bossId !== b.bossId || a.life !== b.life || a.wave !== b.wave ||
          a.fight !== b.fight || a.encounter !== b.encounter || a.act !== b.act ||
          a.phase !== b.phase || a.cast !== b.cast || a.beat !== b.beat ||
          a.startedAt !== b.startedAt || a.cancelled !== b.cancelled ||
          b.clock < a.clock || b.simTime < a.simTime) continue;
      a.clock += (b.clock - a.clock) * t;
      a.simTime += (b.simTime - a.simTime) * t;
      break;
    }
  }
}

// Feed is stamped in simulation seconds and can straddle a score transition.
export function capitalDrawSample(state, fight) {
  const view = state?.capitalDrawClocks;
  if (!view || !live(fight)) return null;
  for (let i = 0; i < view.count; i++) {
    const row = view.rows[i];
    if (row.bossId !== fight.bossId || row.wave !== (fight.wave ?? 0) ||
        row.fight !== key(fight.fightId) || row.encounter !== key(fight.encounterId)) continue;
    const boss = state.entities?.get(row.bossId);
    if (boss?.alive && (boss.occupantGeneration ?? 0) === row.life) return row;
  }
  return null;
}

export function capitalDrawClock(state, fight, warning = null, row = capitalDrawSample(state, fight)) {
  if (row) {
    // The bus can already have the next telegraph before its slow mirror arrives.
    if (warning) {
      if (row.cast && row.cast === key(warning.castId) && row.startedAt === warning.startedAt) return row.clock;
    } else {
      const move = fight.cast || fight.recovery;
      if (row.act === (fight.actIndex ?? -1) && row.phase === key(fight.phase) &&
          row.cast === key(fight.cast?.id) && row.beat === key(move?.beatId) &&
          row.startedAt === (move?.startedAt ?? -1) && row.cancelled === (fight.recovery?.cancelled ? 1 : 0)) return row.clock;
    }
  }
  return fight?.clock;
}
