// CX-018 Gap 4 — end-of-round scrap vacuum flight (drawn only; simulation pays as before).
//
// When survivalRewards.sweepChips deletes floor chips at round clear, this presentation owner
// keeps up to 40 ghosts (nearest first) and flies them to the player's hull on an ease-in curve
// over 0.45 s, staggered across 0.25 s. Each arrival plays the shipped pickup chime pitched up
// one step per arrival, capped at 12 sounds per sweep.
//
// The between-round cleanup payment is different: survivalRewards sweeps those chips on the
// cleanup->draft transition itself, when the draft screen holds the world clock at 0. That sweep
// can never fly. The first held step lands every paid ghost on the hull, draws that arrival for
// the frame it lands on, plays the ordinary arrival ladder, and retires it - a receipt at the
// actual transition, not a ghost frozen on the floor and not an effect running behind the held
// fight. Ordinary sweeps keep the world-clock flight and still freeze under pause / Photo mode.
//
// Pure & clock-parameterized (`step(dt, ...)` takes the WorldFrame delta from renderer.js).
// Never mutates simulation state, entities, or wallets.

export const SCRAP_FLIGHT_DURATION_S = 0.45;
export const SCRAP_FLIGHT_STAGGER_S = 0.25;
export const SCRAP_FLIGHT_CAP = 40;
export const SCRAP_FLIGHT_SOUND_CAP = 12;
export const SCRAP_ARRIVAL_CUE_ID = 'sfx_pickup_chime';

// One chromatic semitone step per arrival up to SCRAP_FLIGHT_SOUND_CAP (12 steps = 1 octave).
export const SCRAP_ARRIVAL_RATES = Object.freeze([
  1.0, 1.0595, 1.1225, 1.1892, 1.2599, 1.3348,
  1.4142, 1.4983, 1.5874, 1.6818, 1.7818, 1.8877,
]);

const RECENT_DETACH_WINDOW_S = 0.20;
const RECENT_COLLECT_WINDOW_S = 0.60;
const LATE_SWEEP_WINDOW_S = 0.15;
// The normal flight ends compressed into the scoop (1 - 0.72). A transition arrival lands on the
// same pose so the held-frame receipt reads as the chip being swallowed, not a pop-in.
const SCRAP_SCOOP_SCALE = 0.28;

export function scrapArrivalRateForStep(index) {
  const i = Number.isFinite(index) ? Math.max(0, Math.trunc(index)) : 0;
  return SCRAP_ARRIVAL_RATES[Math.min(i, SCRAP_ARRIVAL_RATES.length - 1)];
}

/** Cubic ease-in (0..1 -> 0..1): lifts off gently then snaps into the hull scoop. */
export function scrapFlightEaseIn(u) {
  const t = Number.isFinite(u) ? (u < 0 ? 0 : u > 1 ? 1 : u) : 0;
  return t * t * t;
}

function finiteOr(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function chipLifeKey(id, generation) {
  return generation == null ? id : `${id}:${generation}`;
}

export function createScrapClearFlight() {
  const ghosts = [];          // active flying ghosts
  const claimedIds = new Set(); // entityIds owned by an active ghost (prevents 1-frame double draw)
  const recentlyCollected = new Map(); // entityId -> remaining TTL (s)
  const recentlyDetached = new Map();  // entityId -> { entityId, x, y, z, rx, ry, rz, scale, ttl }
  let lastSweepKey = null;
  let sweepAgeS = Infinity;
  let soundsPlayed = 0;
  let settleAtHold = false; // this sweep was paid by the cleanup->draft transition
  let holdSettled = false;  // its arrival already landed on a held (draft / refit / victory) frame

  function dropSettledGhosts() {
    let write = 0;
    for (let i = 0; i < ghosts.length; i++) {
      if (ghosts[i].settled) continue;
      ghosts[write++] = ghosts[i];
    }
    ghosts.length = write;
  }

  function emitArrivalCue(bus, px, pz) {
    if (soundsPlayed >= SCRAP_FLIGHT_SOUND_CAP || !bus || typeof bus.emit !== 'function') return;
    bus.emit('audio:cue', {
      id: SCRAP_ARRIVAL_CUE_ID,
      position: { x: px, z: pz },
      gain: 0.45,
      rate: scrapArrivalRateForStep(soundsPlayed),
    });
    soundsPlayed += 1;
  }

  function settleGhostsAtHull(px, py, pz, bus) {
    for (let i = 0; i < ghosts.length; i++) {
      const g = ghosts[i];
      g.elapsedS = g.delayS + g.durationS;
      g.progress = 1;
      g.x = px;
      g.y = py;
      g.z = pz;
      g.scale = g.baseScale * SCRAP_SCOOP_SCALE;
      g.settled = true;
      if (g.entityId != null) claimedIds.delete(chipLifeKey(g.entityId, g.occupantGeneration));
      emitArrivalCue(bus, px, pz);
    }
  }

  function pruneTimers(dt) {
    if (!(dt > 0)) return;
    if (recentlyCollected.size > 0) {
      for (const [id, ttl] of recentlyCollected) {
        const next = ttl - dt;
        if (next <= 0) recentlyCollected.delete(id);
        else recentlyCollected.set(id, next);
      }
    }
    if (recentlyDetached.size > 0) {
      for (const [id, rec] of recentlyDetached) {
        rec.ttl -= dt;
        if (rec.ttl <= 0) recentlyDetached.delete(id);
      }
    }
    if (Number.isFinite(sweepAgeS)) sweepAgeS += dt;
  }

  function makeGhost(chip, delayS) {
    return {
      entityId: chip.entityId ?? null,
      occupantGeneration: chip.occupantGeneration ?? null,
      startX: finiteOr(chip.x, 0),
      startY: finiteOr(chip.y, 0),
      startZ: finiteOr(chip.z, 0),
      x: finiteOr(chip.x, 0),
      y: finiteOr(chip.y, 0),
      z: finiteOr(chip.z, 0),
      rx: finiteOr(chip.rx, 0),
      ry: finiteOr(chip.ry, 0),
      rz: finiteOr(chip.rz, 0),
      baseScale: finiteOr(chip.scale, 2.2) > 0 ? finiteOr(chip.scale, 2.2) : 2.2,
      scale: finiteOr(chip.scale, 2.2) > 0 ? finiteOr(chip.scale, 2.2) : 2.2,
      delayS: Math.max(0, finiteOr(delayS, 0)),
      durationS: SCRAP_FLIGHT_DURATION_S,
      elapsedS: 0,
      progress: 0,
      settled: false,
    };
  }

  return {
    /** Record a player-scooped pickup so it never spawns a clear-sweep ghost. */
    noteCollected(pickupId) {
      if (pickupId == null) return;
      recentlyCollected.set(pickupId, RECENT_COLLECT_WINDOW_S);
      recentlyDetached.delete(pickupId);
    },

    /**
     * Record a credit chip detached by entity:destroyed. If a round-clear sweep just started,
     * admit it directly (up to SCRAP_FLIGHT_CAP); otherwise retain briefly in case the destroy
     * receipt arrived a frame before swarm:roundClear / run:waveCleared.
     */
    noteChipDetached(chip, playerWorldPos = null) {
      if (!chip || chip.entityId == null) return false;
      const id = chip.entityId;
      if (recentlyCollected.has(id) || claimedIds.has(id)) return false;

      if (sweepAgeS <= LATE_SWEEP_WINDOW_S) {
        if (ghosts.length >= SCRAP_FLIGHT_CAP) return false;
        const px = finiteOr(playerWorldPos && playerWorldPos.x, 0);
        const pz = finiteOr(playerWorldPos && playerWorldPos.z, 0);
        const dist = Math.hypot(finiteOr(chip.x, 0) - px, finiteOr(chip.z, 0) - pz);
        const delayS = Math.min(SCRAP_FLIGHT_STAGGER_S, (dist / 800) * SCRAP_FLIGHT_STAGGER_S);
        claimedIds.add(id);
        ghosts.push(makeGhost(chip, delayS));
        return true;
      }

      recentlyDetached.set(id, {
        entityId: id,
        x: finiteOr(chip.x, 0),
        y: finiteOr(chip.y, 0),
        z: finiteOr(chip.z, 0),
        rx: finiteOr(chip.rx, 0),
        ry: finiteOr(chip.ry, 0),
        rz: finiteOr(chip.rz, 0),
        scale: finiteOr(chip.scale, 2.2),
        ttl: RECENT_DETACH_WINDOW_S,
      });
      return false;
    },

    /**
     * Start the end-of-round vacuum flight for `wave`.
     * `liveChips`: array of `{ entityId, x, y, z, rx, ry, rz, scale }` in global world coordinates.
     * Merges any recently detached uncollected chips, sorts nearest-first, caps at 40, and staggers
     * departures evenly across 0.25 s.
     */
    beginWaveClearSweep(wave, liveChips, playerWorldPos, { paidReason = null } = {}) {
      const sweepKey = paidReason == null ? wave : `${wave}:${paidReason}`;
      if (sweepKey != null && sweepKey === lastSweepKey && sweepAgeS < 1.0) return 0;
      lastSweepKey = sweepKey;
      sweepAgeS = 0;
      soundsPlayed = 0;
      settleAtHold = paidReason === 'cleanup';
      holdSettled = false;
      dropSettledGhosts();

      const byId = new Map();
      if (Array.isArray(liveChips)) {
        for (let i = 0; i < liveChips.length; i++) {
          const c = liveChips[i];
          if (!c) continue;
          const id = c.entityId;
          const life = chipLifeKey(id, c.occupantGeneration);
          if (id != null && (claimedIds.has(life) || (paidReason == null && recentlyCollected.has(id)))) continue;
          byId.set(id != null ? life : `live_${i}`, c);
        }
      }
      for (const [id, rec] of recentlyDetached) {
        if (paidReason != null || recentlyCollected.has(id) || claimedIds.has(id) || byId.has(id)) continue;
        byId.set(id, rec);
      }
      recentlyDetached.clear();

      if (byId.size === 0) return 0;

      const px = finiteOr(playerWorldPos && playerWorldPos.x, 0);
      const pz = finiteOr(playerWorldPos && playerWorldPos.z, 0);
      const sorted = [];
      for (const chip of byId.values()) {
        const dx = finiteOr(chip.x, 0) - px;
        const dz = finiteOr(chip.z, 0) - pz;
        sorted.push({ chip, distSq: dx * dx + dz * dz });
      }
      sorted.sort((a, b) => a.distSq - b.distSq);

      const room = Math.max(0, SCRAP_FLIGHT_CAP - ghosts.length);
      const take = Math.min(sorted.length, room);
      for (let i = 0; i < take; i++) {
        const delayS = take > 1 ? (i / (take - 1)) * SCRAP_FLIGHT_STAGGER_S : 0;
        const chip = sorted[i].chip;
        if (chip.entityId != null) claimedIds.add(chipLifeKey(chip.entityId, chip.occupantGeneration));
        ghosts.push(makeGhost(chip, delayS));
      }
      return take;
    },

    /** True if `entityId` is currently drawn as a flying ghost (real entity mesh should hide). */
    isClaimed(entityId, occupantGeneration = null) {
      return entityId != null && (claimedIds.has(entityId)
        || (claimedIds.size > 0 && claimedIds.has(chipLifeKey(entityId, occupantGeneration))));
    },

    /**
     * Advance all flying ghosts by WorldFrame delta `dt` toward live `playerWorldPos`.
     * Emits up to SCRAP_FLIGHT_SOUND_CAP (12) rising pickup ticks on `bus` as ghosts arrive.
     */
    step(dt, playerWorldPos, bus = null, reducedMotion = false) {
      const stepDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
      pruneTimers(stepDt);
      // A transition arrival is drawn for exactly the frame it lands on, then retired.
      dropSettledGhosts();
      if (ghosts.length === 0) {
        if (settleAtHold && stepDt > 0
            && (holdSettled || sweepAgeS > SCRAP_FLIGHT_DURATION_S + SCRAP_FLIGHT_STAGGER_S)) {
          settleAtHold = false;
          holdSettled = false;
        }
        return 0;
      }

      const px = finiteOr(playerWorldPos && playerWorldPos.x, 0);
      const py = finiteOr(playerWorldPos && playerWorldPos.y, 0);
      const pz = finiteOr(playerWorldPos && playerWorldPos.z, 0);

      // The cleanup sweep is paid by the cleanup->draft transition itself, so the draft's hold
      // is its first moment. Land it on the hull now: one drawn arrival, the ordinary cue, then
      // no world effect runs while the fight is held. The renderer only steps this owner in
      // mode 'flight'; pause and Photo are mode 'paused', so a held frame here is the screen
      // hold that owns the transition, not a player pause.
      if (settleAtHold && stepDt === 0) {
        settleGhostsAtHull(px, py, pz, bus);
        holdSettled = true;
        return ghosts.length;
      }
      if (settleAtHold && holdSettled && stepDt > 0) {
        // The held phase released; a late ghost is no longer part of that transition.
        settleAtHold = false;
        holdSettled = false;
      }

      let write = 0;
      for (let i = 0; i < ghosts.length; i++) {
        const g = ghosts[i];
        g.elapsedS += stepDt;
        const flightT = g.elapsedS - g.delayS;
        if (flightT <= 0) {
          g.progress = 0;
          g.x = g.startX;
          g.y = g.startY;
          g.z = g.startZ;
          g.scale = g.baseScale;
          ghosts[write++] = g;
          continue;
        }

        const u = Math.min(1, flightT / g.durationS);
        g.progress = u;
        if (u >= 1) {
          if (g.entityId != null) claimedIds.delete(chipLifeKey(g.entityId, g.occupantGeneration));
          emitArrivalCue(bus, px, pz);
          continue;
        }

        const k = scrapFlightEaseIn(u);
        g.x = g.startX + (px - g.startX) * k;
        g.z = g.startZ + (pz - g.startZ) * k;
        const arcY = reducedMotion ? 0 : Math.sin(u * Math.PI) * 3.0;
        g.y = g.startY + (py - g.startY) * k + arcY;
        if (!reducedMotion) {
          g.ry += stepDt * (4.0 + 10.0 * k);
        }
        // Compress slightly into the scoop on the final 25% of flight.
        const shrink = u > 0.75 ? 1 - 0.72 * ((u - 0.75) / 0.25) : 1;
        g.scale = g.baseScale * shrink;
        ghosts[write++] = g;
      }
      ghosts.length = write;
      return write;
    },

    ghosts() {
      return ghosts;
    },

    activeCount() {
      return ghosts.length;
    },

    soundsPlayed() {
      return soundsPlayed;
    },

    clear() {
      ghosts.length = 0;
      claimedIds.clear();
      recentlyCollected.clear();
      recentlyDetached.clear();
      lastSweepKey = null;
      sweepAgeS = Infinity;
      soundsPlayed = 0;
      settleAtHold = false;
      holdSettled = false;
    },
  };
}
