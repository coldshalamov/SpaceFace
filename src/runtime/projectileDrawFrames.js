import { COMBAT_DRAW_ROW as ROW } from './combatDrawPacket.js';
import { RENDER_GROUP_OVERFLOW } from '../core/renderTable.js';
import { weaponDrawKey, isWeaponDrawKey } from '../data/vfxProfiles.js';
import { orderedProjectileStoreFor } from '../core/projectileFlight.js';
import { finite } from '../core/math.js';

export const PROJECTILE_DRAW_SCOPE = 1;
// Projectile rows carry no hull, so the HULL column carries the row's fold count: how many past-cap
// shots the sim folded into this bolt. The presenter draws a folded bolt fatter (damage conserved).
const FOLD_COUNT = ROW.HULL;
// A live shot can change colour without snapping its motion or changing its weapon.
const SNAP = 1, GOLD_THREAD = 2, HOT_STREAK = 4;
// The remaining three hull-only columns carry the start of the last flight
// segment. A zero duration denotes a newborn or body-driven projectile.
const PREV_X = ROW.HULL_MAX, PREV_Z = ROW.SHIELD, SEGMENT_TICKS = ROW.SHIELD_MAX;
// An overhead bolt can reach the flight plane and lose all vertical
// velocity before its first picture. Projectile rows have no attachments.
const LEVEL_FROM_Y = ROW.ATTACHMENT_START;

/** Project the existing projectile working set without consulting the presentation journal. */
export function createProjectileDrawWriter() {
  const lives = new WeakMap();
  let store, rows, capacity, rowCount, tick;
  function write(entity, slot) {
    if (rowCount === capacity) { ++rowCount; return false; }
    const at = rowCount++ * ROW.STRIDE;
    const generation = entity.occupantGeneration;
    const bound = slot >= 0;
    const flown = bound && store.flightReady[slot];
    if (bound) {
      if (store.styleData[slot] !== entity.data) {
        const key = weaponDrawKey(entity.data?.weaponId, entity.data);
        store.styleRevision[slot] = !store.styleData[slot] ? 0
          : store.styleRevision[slot] + Number(store.styleKey[slot] !== key);
        store.styleData[slot] = entity.data;
        store.styleKey[slot] = key;
      }
      rows[at + ROW.BIRTH_TICK] = store.spawnTick[slot];
      rows[at + ROW.VISUAL_KEY] = store.styleKey[slot];
      rows[at + ROW.APPEARANCE_REVISION] = store.styleRevision[slot];
    } else {
      let life = lives.get(entity);
      if (!life || life.generation !== generation) {
        life = {
          generation,
          birthTick: tick,
          data: entity.data,
          key: weaponDrawKey(entity.data?.weaponId, entity.data),
          revision: 0,
        };
        lives.set(entity, life);
      } else if (life.data !== entity.data) {
        life.data = entity.data;
        const key = weaponDrawKey(entity.data?.weaponId, entity.data);
        if (life.key !== key) {
          life.key = key;
          life.revision++;
        }
      }
      rows[at + ROW.BIRTH_TICK] = life.birthTick;
      rows[at + ROW.VISUAL_KEY] = life.key;
      rows[at + ROW.APPEARANCE_REVISION] = life.revision;
    }
    rows[at + ROW.ID] = entity.id;
    rows[at + ROW.BIRTH_GENERATION] = generation;
    rows[at + ROW.X] = flown ? store.x[slot] + store.ox : entity.pos.x;
    rows[at + ROW.Y] = entity.pos.y;
    rows[at + ROW.Z] = flown ? store.z[slot] + store.oz : entity.pos.z;
    rows[at + ROW.ROT] = finite(entity.rot);
    rows[at + ROW.BANK] = finite(entity.bank);
    rows[at + ROW.PITCH] = finite(entity.pitch);
    rows[at + ROW.VX] = flown ? store.vx[slot] : entity.vel.x;
    rows[at + ROW.VY] = entity.vel.y;
    rows[at + ROW.VZ] = flown ? store.vz[slot] : entity.vel.z;
    rows[at + ROW.ANGULAR_VELOCITY] = finite(entity.angVel);
    rows[at + ROW.FLAGS] = ((bound ? store.flags[slot] : entity.flags)?.noInterp === true ? SNAP : 0)
      | (entity.data?.goldThread === true ? GOLD_THREAD : 0)
      | (entity.data?.hotStreak === true ? HOT_STREAK : 0);
    rows[at + LEVEL_FROM_Y] = flown && store.segmentFraction[slot] === 1 && entity.pos.y === 0 && entity.vel.y === 0
      ? finite(entity.prevPos?.y) : 0;
    rows[at + ROW.ATTACHMENT_COUNT] = 0;
    rows[at + ROW.RADIUS] = bound ? store.radius[slot] : entity.radius;
    rows[at + ROW.TEAM] = (bound ? store.team[slot] : entity.team) ?? 0;
    rows[at + ROW.OWNER_ID] = (bound ? store.owner[slot] : entity.ownerId) ?? 0;
    rows[at + FOLD_COUNT] = finite(entity.data?.foldCount) | 0;
    rows[at + PREV_X] = flown ? store.startX[slot] : 0;
    rows[at + PREV_Z] = flown ? store.startZ[slot] : 0;
    rows[at + SEGMENT_TICKS] = flown ? store.segmentFraction[slot] : 0;
  }
  return function fill(state, destination) {
    store = orderedProjectileStoreFor(state);
    rows = destination.rows;
    capacity = destination.capacity;
    tick = state.tick;
    rowCount = 0;
    store.visitOrdered(write);
    rows = null; store = null;
    return { rowCount };
  };
}

// Keep the committed path across coalesced deliveries and late hit receipts.
// The snapshot fence supplies one moment for both ships and projectiles.
const TRACK_SAMPLES = 32;
const SAMPLE = 8; // t, x, y, z, vx, vy, vz, snap
const CLOCK_SAMPLES = 32;
const TICK_S = 1 / 60;
// A bolt that has left the newest commit flies on to its last tick, but never further than this.
const ENDED_COAST_MAX_S = 0.25;
// A bolt first seen mid-flight (first packet of a run, or a coalesced birth) is drawn back along
// its path only this far.
const BACKTRACK_MAX_TICKS = 15;
const BACKTRACK_MAX_S = BACKTRACK_MAX_TICKS * TICK_S;

function createTrack() {
  return {
    entity: { type: 'projectile', alive: true, pos: {}, prevPos: {}, latestPos: {}, vel: {}, sweepFrom: {} },
    projectedAt: NaN, hitX: NaN, hitY: NaN, hitZ: NaN, retainPose: false,
    samples: new Float64Array(TRACK_SAMPLES * SAMPLE),
    start: 0, count: 0,
    generation: 0, fromTick: 0, firstTimeS: 0, lastTick: 0, lastTimeS: 0, endTick: -1, impactTick: -1,
    originX: 0, originY: 0, originZ: 0, seen: 0,
  };
}

/**
 * Retain a short flight record per bolt and draw each one at a presented sim moment.
 * Never interpolates across lives. A bolt that has left the newest packet is still drawn until
 * the presented clock reaches the tick it ended on; a bolt the clock has not reached yet waits.
 */
export function createProjectileDrawView({ scope = PROJECTILE_DRAW_SCOPE, isActorRecipe, getValidatedProjectileEnd } = {}) {
  const entities = [];
  const spare = [];
  const tracks = new Map();
  const clockTicks = new Float64Array(CLOCK_SAMPLES);
  const clockTimes = new Float64Array(CLOCK_SAMPLES);
  let clockStart = 0;
  let clockCount = 0;
  let receivedEpoch = 0;
  let receivedSequence = 0;
  let receivedTick = 0;
  let applied = 0;
  let presented = false;
  let presentedTimeS = NaN;
  let projectionDirty = false;

  function clear() {
    for (const track of tracks.values()) spare.push(track);
    tracks.clear();
    entities.length = 0;
    clockStart = clockCount = 0;
    receivedEpoch = 0;
    receivedSequence = 0;
    receivedTick = 0;
    presented = false;
    presentedTimeS = NaN;
    projectionDirty = false;
  }

  const clockAt = (index) => (clockStart + index) % CLOCK_SAMPLES;

  function pushClock(tick, time) {
    if (clockCount > 0 && clockTicks[clockAt(clockCount - 1)] === tick) {
      clockTimes[clockAt(clockCount - 1)] = time;
      return;
    }
    if (clockCount === CLOCK_SAMPLES) {
      clockStart = (clockStart + 1) % CLOCK_SAMPLES;
      clockCount--;
    }
    const at = clockAt(clockCount++);
    clockTicks[at] = tick;
    clockTimes[at] = time;
  }

  /** The newest committed tick whose sim moment is at or before `timeS` (packets may skip ticks). */
  function tickAt(timeS) {
    if (!clockCount || !Number.isFinite(timeS)) return -1;
    const newest = clockAt(clockCount - 1);
    if (timeS >= clockTimes[newest]) {
      return clockTicks[newest] + Math.floor((timeS - clockTimes[newest]) / TICK_S + 1e-6);
    }
    for (let index = clockCount - 2; index >= 0; index--) {
      const a = clockAt(index);
      if (timeS < clockTimes[a]) continue;
      const b = clockAt(index + 1);
      const span = clockTimes[b] - clockTimes[a];
      return clockTicks[a] + Math.floor((timeS - clockTimes[a]) / span * (clockTicks[b] - clockTicks[a]) + 1e-6);
    }
    const oldest = clockAt(0);
    return clockTicks[oldest] - Math.ceil((clockTimes[oldest] - timeS) / TICK_S - 1e-6);
  }

  /** The sim moment a committed tick happened at, read off the same samples. */
  function timeAtTick(tick) {
    if (!clockCount) return NaN;
    const newest = clockAt(clockCount - 1);
    if (tick >= clockTicks[newest]) return clockTimes[newest] + (tick - clockTicks[newest]) * TICK_S;
    for (let index = clockCount - 2; index >= 0; index--) {
      const a = clockAt(index);
      if (tick < clockTicks[a]) continue;
      const b = clockAt(index + 1);
      return clockTimes[a] + (clockTimes[b] - clockTimes[a]) * (tick - clockTicks[a]) / (clockTicks[b] - clockTicks[a]);
    }
    const oldest = clockAt(0);
    return clockTimes[oldest] - (clockTicks[oldest] - tick) * TICK_S;
  }

  function pushSample(track, time, rows, at, snap, previous = false, y = rows[at + ROW.Y]) {
    const { samples } = track;
    let slot;
    if (track.count > 0 && samples[((track.start + track.count - 1) % TRACK_SAMPLES) * SAMPLE] >= time) {
      // Sim time did not advance (a held tick, a repeated commit): the newest sample is replaced.
      slot = (track.start + track.count - 1) % TRACK_SAMPLES;
      snap = snap || samples[slot * SAMPLE + 7] === 1;
      time = samples[slot * SAMPLE];
    } else {
      if (track.count === TRACK_SAMPLES) {
        track.start = (track.start + 1) % TRACK_SAMPLES;
        track.count--;
      }
      slot = (track.start + track.count++) % TRACK_SAMPLES;
    }
    const o = slot * SAMPLE;
    samples[o] = time;
    samples[o + 1] = rows[at + (previous ? PREV_X : ROW.X)];
    samples[o + 2] = y;
    samples[o + 3] = rows[at + (previous ? PREV_Z : ROW.Z)];
    samples[o + 4] = rows[at + ROW.VX];
    samples[o + 5] = rows[at + ROW.VY];
    samples[o + 6] = rows[at + ROW.VZ];
    samples[o + 7] = snap ? 1 : 0;
  }

  function apply(frame) {
    if (frame.scope !== scope) return;
    if (frame.epoch < receivedEpoch || (frame.epoch === receivedEpoch && receivedSequence >= frame.sequence)) return;
    const { rows } = frame;
    const validatedEnd = getValidatedProjectileEnd?.(frame);
    if (validatedEnd === undefined && isActorRecipe && !frame.fromTable) {
      for (let index = 0; index < frame.rowCount; index++) {
        const at = index * ROW.STRIDE;
        const visualKey = rows[at + ROW.VISUAL_KEY];
        if (!isWeaponDrawKey(visualKey) && !isActorRecipe(visualKey)) return;
      }
    }
    if (receivedEpoch !== frame.epoch) clear();
    const tick = frame.coverageTick;
    const time = Number.isFinite(frame.simTime) ? frame.simTime : tick * TICK_S;
    pushClock(tick, time);
    const tickDuration = time - timeAtTick(tick - 1);
    applied++;
    const projectileEnd = validatedEnd ?? frame.rowCount;
    for (let index = 0; index < projectileEnd; index++) {
      const at = index * ROW.STRIDE;
      const key = rows[at + ROW.VISUAL_KEY];
      if (!isWeaponDrawKey(key)) continue;
      const id = rows[at + ROW.ID];
      const generation = rows[at + ROW.BIRTH_GENERATION];
      let track = tracks.get(id);
      const sameLife = track !== undefined && track.generation === generation && track.endTick < 0;
      if (!sameLife) {
        // Re-inserting keeps draw order equal to first-appearance order.
        if (track) tracks.delete(id);
        else track = spare.pop() ?? createTrack();
        tracks.set(id, track);
        track.start = track.count = 0;
        track.generation = generation;
        track.endTick = track.impactTick = -1;
        track.projectedAt = track.hitX = track.hitY = track.hitZ = NaN;
        const birthTick = Math.min(tick, Math.max(rows[at + ROW.BIRTH_TICK], tick - BACKTRACK_MAX_TICKS));
        const sinceBirth = Math.max(0, time - timeAtTick(birthTick));
        track.fromTick = birthTick;
        track.firstTimeS = time;
        track.goldAt = Infinity;
        // Hot Streak is decided at discharge, Gold Thread can begin on a later hit.
        track.entity.hotStreak = (rows[at + ROW.FLAGS] & HOT_STREAK) !== 0;
        track.originX = rows[at + ROW.X] - rows[at + ROW.VX] * sinceBirth;
        track.originY = rows[at + ROW.Y] - rows[at + ROW.VY] * sinceBirth;
        track.originZ = rows[at + ROW.Z] - rows[at + ROW.VZ] * sinceBirth;
      }
      const snap = sameLife && ((rows[at + ROW.FLAGS] & SNAP) !== 0 || receivedTick >= tick);
      if (snap) track.projectedAt = NaN;
      const span = rows[at + SEGMENT_TICKS];
      // Interpolate surviving rounds across the same publications as the
      // hulls. Only a birth or a mid-step bank needs a segment inside them.
      if (span > 0 && span <= 1 && !snap && (!sameLife || span < 1)) {
        const startTime = time - tickDuration * span;
        if (!sameLife || startTime > track.lastTimeS + 1e-8) {
          // A bank starts at contact. Only a full, levelled step can use
          // the height at the start of the tick instead of backtracking.
          const startY = rows[at + LEVEL_FROM_Y] || (rows[at + ROW.Y] - finite(rows[at + ROW.VY]) * tickDuration * span);
          pushSample(track, startTime, rows, at, false, true, startY);
          if (!sameLife && (span < 1 || track.fromTick === tick)) {
            // Weapons spawn before physics. The first publication already
            // includes a step of travel. Its previous position is the socket.
            track.originX = rows[at + PREV_X];
            track.originY = startY;
            track.originZ = rows[at + PREV_Z];
            if (span === 1 && tickDuration > 0) track.fromTick = tick - 1;
          }
        }
      }
      pushSample(track, time, rows, at, snap);
      // A later endpoint cannot move a point inside the retained, already
      // drawn path. A snap, a held tick, a contact or a ring eviction can.
      track.retainPose = presented && track.projectedAt === presentedTimeS
        && time > track.lastTimeS && presentedTimeS <= track.lastTimeS
        && presentedTimeS >= track.samples[track.start * SAMPLE] && track.impactTick < 0;
      track.lastTick = tick;
      track.lastTimeS = time;
      track.seen = applied;
      const { entity } = track;
      entity.id = id;
      entity.occupantGeneration = generation;
      entity.worldEpoch = frame.worldEpoch ?? frame.epoch;
      entity.radius = rows[at + ROW.RADIUS];
      entity.team = rows[at + ROW.TEAM];
      entity.ownerId = rows[at + ROW.OWNER_ID];
      entity.weaponDrawKey = key;
      entity.foldCount = rows[at + FOLD_COUNT] | 0;
      if ((rows[at + ROW.FLAGS] & GOLD_THREAD) && track.goldAt === Infinity) track.goldAt = time;
    }
    receivedEpoch = frame.epoch;
    receivedSequence = frame.sequence;
    receivedTick = tick;
    if (!presented) presentedTimeS = time;
    project(true);
    return true;
  }

  // The render table's projectile group, laid out as the draw rows (same columns), feeds the worker
  // lane; the committed packet feeds every other route (see setTableFed). A slot is a sample of the
  // fight at one tick, written in the seqlock window of the poses.
  const tableFrame = { scope, epoch: 0, sequence: 0, rows: null, rowCount: 0, coverageTick: 0, simTime: 0, worldEpoch: 0, fromTable: true };

  /**
   * Take one render-table slot's projectile group as a commit. The writer publishes the first rows
   * when over capacity, so bolts never freeze; an error tick is held so the last good frame stays
   * on screen instead of blinking every live bolt out for a quarter second.
   */
  function applyTable(slot, worldEpoch = slot?.epoch) {
    if (!slot || slot.valid !== true || (slot.groupOverflow & RENDER_GROUP_OVERFLOW.PROJECTILES)) return false;
    if (slot.epoch < receivedEpoch || (slot.epoch === receivedEpoch && receivedSequence >= slot.publish)) return false;
    tableFrame.epoch = slot.epoch;
    tableFrame.worldEpoch = worldEpoch;
    tableFrame.sequence = slot.publish;
    tableFrame.rows = slot.projectiles;
    tableFrame.rowCount = slot.projectileCount;
    tableFrame.coverageTick = slot.tick;
    tableFrame.simTime = slot.simTime;
    return apply(tableFrame) === true;
  }

  /** A committed contact names the exact tick its bolt stopped; packets alone may skip that tick. */
  function noteImpact(id, tick, pos) {
    const track = tracks.get(id);
    if (!track || !Number.isSafeInteger(tick) || tick <= track.lastTick
      || (track.endTick < 0 ? tick <= track.impactTick : tick > track.endTick)) return;
    track.impactTick = tick;
    if (track.endTick >= 0) track.endTick = tick;
    track.hitX = pos?.x;
    track.hitY = pos?.y;
    track.hitZ = pos?.z;
    projectionDirty = true;
  }

  function place(track, timeS) {
    const { samples, entity } = track;
    const newest = ((track.start + track.count - 1) % TRACK_SAMPLES) * SAMPLE;
    let from = newest;
    let dt = 0;
    let to = -1;
    if (timeS >= samples[newest]) {
      // A live bolt stops at the newest publication, just like a hull.
      // A disappearance bounds the final segment when no contact was sent.
      if (track.endTick >= 0) dt = Math.min(timeS - samples[newest], ENDED_COAST_MAX_S);
    } else {
      from = -1;
      for (let index = track.count - 2; index >= 0; index--) {
        const o = ((track.start + index) % TRACK_SAMPLES) * SAMPLE;
        if (timeS < samples[o]) continue;
        from = o;
        to = ((track.start + index + 1) % TRACK_SAMPLES) * SAMPLE;
        break;
      }
      if (from < 0) {
        // Before the oldest kept sample: fly back along the path (bolts fly straight), bounded.
        from = track.start * SAMPLE;
        dt = Math.max(samples[from] - BACKTRACK_MAX_S, timeS) - samples[from];
      } else if (samples[to + 7] === 1) {
        dt = timeS - samples[from];
        to = -1;
      }
    }
    entity.goldThread = timeS >= track.goldAt;
    const { pos, prevPos, latestPos, vel } = entity;
    if (entity.terminal) {
      pos.x = track.hitX;
      pos.y = Number.isFinite(track.hitY) ? track.hitY : samples[from + 2];
      pos.z = track.hitZ;
    } else if (from === newest && track.impactTick > track.lastTick
        && Number.isFinite(track.hitX) && Number.isFinite(track.hitZ)) {
      // The sweep stopped partway through this step. Extrapolating at
      // launch speed would cross the hull and snap back to the impact.
      const span = timeAtTick(track.impactTick) - samples[from];
      const k = span <= 0 ? 1 : Math.min(1, (timeS - samples[from]) / span);
      pos.x = samples[from + 1] + (track.hitX - samples[from + 1]) * k;
      pos.z = samples[from + 3] + (track.hitZ - samples[from + 3]) * k;
      pos.y = Number.isFinite(track.hitY)
        ? samples[from + 2] + (track.hitY - samples[from + 2]) * k : samples[from + 2];
    } else if (to >= 0) {
      const k = (timeS - samples[from]) / (samples[to] - samples[from]);
      pos.x = samples[from + 1] + (samples[to + 1] - samples[from + 1]) * k;
      pos.y = samples[from + 2] + (samples[to + 2] - samples[from + 2]) * k;
      pos.z = samples[from + 3] + (samples[to + 3] - samples[from + 3]) * k;
    } else {
      pos.x = samples[from + 1] + samples[from + 4] * dt;
      pos.y = samples[from + 2] + samples[from + 5] * dt;
      pos.z = samples[from + 3] + samples[from + 6] * dt;
    }
    vel.x = samples[from + 4];
    vel.y = samples[from + 5];
    vel.z = samples[from + 6];
    // One presented position: the head, the streak, its fresh-shot clamp and any reader that
    // blends prevPos toward pos all land on this point.
    prevPos.x = latestPos.x = pos.x;
    prevPos.y = latestPos.y = pos.y;
    prevPos.z = latestPos.z = pos.z;
    entity.travelDistance = Math.hypot(pos.x - track.originX, pos.y - track.originY, pos.z - track.originZ);
  }

  function project(commit = false) {
    const timeS = presentedTimeS;
    const tick = tickAt(timeS);
    let count = 0;
    // values(), not entries(): this runs every presented frame over every live bolt, and a
    // destructured [id, track] pair is a fresh array per bolt per frame. A track's entity.id is
    // its key (apply writes both together).
    for (const track of tracks.values()) {
      const entity = track.entity;
      if (commit && track.endTick < 0 && track.seen !== applied) {
        // A missing row bounds the end. A hit receipt supplies the exact tick.
        track.endTick = track.impactTick > track.lastTick && track.impactTick <= receivedTick
          ? track.impactTick : receivedTick;
      }
      // Use the existing card for the contact interval only. A timeout or an
      // outcome without a position cannot supply a terminal segment.
      entity.terminal = tick === track.endTick && tick === track.impactTick
        && Number.isFinite(track.hitX) && Number.isFinite(track.hitZ);
      if (track.endTick >= 0 && ((!entity.terminal && tick >= track.endTick) || timeS - track.lastTimeS > ENDED_COAST_MAX_S)) {
        tracks.delete(track.entity.id);
        spare.push(track);
        continue;
      }
      // Not reached yet: before its birth tick, or further back than its path may be drawn.
      if (tick < track.fromTick || timeS < track.firstTimeS - BACKTRACK_MAX_S) continue;
      if (commit && track.retainPose && track.endTick < 0) {
        entities[count++] = entity;
        continue;
      }
      const swept = timeS > track.projectedAt;
      if (swept) {
        entity.sweepFrom.x = entity.pos.x;
        entity.sweepFrom.y = entity.pos.y;
        entity.sweepFrom.z = entity.pos.z;
      }
      place(track, timeS);
      if (!swept && timeS !== track.projectedAt) {
        const launch = !Number.isFinite(track.projectedAt) && track.firstTimeS === track.lastTimeS
          && timeS <= track.firstTimeS && track.fromTick === track.lastTick - 1;
        entity.sweepFrom.x = launch ? track.originX : entity.pos.x;
        entity.sweepFrom.y = launch ? track.originY : entity.pos.y;
        entity.sweepFrom.z = launch ? track.originZ : entity.pos.z;
      }
      track.projectedAt = timeS;
      entities[count++] = entity;
    }
    entities.length = count;
    projectionDirty = false;
  }

  function presentAt(timeS) {
    if (!Number.isFinite(timeS)) return;
    if (presented && !projectionDirty && timeS === presentedTimeS) return;
    presented = true;
    presentedTimeS = timeS;
    project();
  }

  /** Two-sample form kept for callers that blend the newest commit pair. */
  function presentSample(alpha) {
    if (!clockCount) return;
    const newest = clockTimes[clockAt(clockCount - 1)];
    const previous = clockCount > 1 ? clockTimes[clockAt(clockCount - 2)] : newest;
    presentAt(previous + (newest - previous) * Math.max(0, Math.min(1, alpha)));
  }

  return {
    entities, apply, applyTable, presentAt, presentSample, noteImpact, tickAt, clear,
    get newestTimeS() { return clockCount ? clockTimes[clockAt(clockCount - 1)] : NaN; },
    get oldestTimeS() { return clockCount ? clockTimes[clockAt(0)] : NaN; },
  };
}
