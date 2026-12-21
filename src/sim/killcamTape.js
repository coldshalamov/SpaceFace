// The instant kill-cam tape (DEMO_READINESS_2026-09-20 §4 "The toy (swarm)", NEW:
// instant kill-cam). During a survival run a presentation-side recorder walks the poses
// the sim already stepped into a bounded ring buffer — last ~5 s, the player, the
// hostiles, their rounds. Round end hands the tail to the results screen, where a
// replay stage (src/render/killcamStage.js) plays the fight back once behind the plate.
//
// The same discipline as the live cabinet tape (src/ui/swarmCabinetAttractTape.js), without the bake:
// the schema keeps the encode/decode split — the recorder writes only what the sim
// produced (read-only: it never writes state, velocity, credits, or the run), and
// `encodeKillcamTape` seals a self-contained tape the stage consumes through
// `decodeKillcamTape`. A later deterministic re-sim can replace the recorder wholesale
// and leave the tape shape — and every consumer behind it — untouched. One deliberate
// divergence from the baked title tape: samples ride in Float32Arrays, not base64
// int16 — this tape crosses a module boundary in memory, never a source file, so the
// quantize step would be serialization ritual without a serialization payoff.
//
// Bounds (the recorder runs on the live 60 Hz sim — it must never cost the frame):
//   - sampling cadence every 2nd tick (30 Hz), ships and rounds alike;
//   - preallocated typed rings, one per track; no per-tick allocation beyond track
//     metadata reuse — a pool of ship tracks and round tracks is recycled oldest-dead
//     first when a wave outspawns the pool;
//   - capacity: 48 ship tracks + 128 round tracks x 150 samples ≈ 240 KB resident,
//     tape encode ~2x transiently for the few seconds the results screen is up.

import { createForceTapeRecorder } from './forceTape.js';

export const KILLCAM_TAPE_SCHEMA = 'spaceface.killcamTape.v1';

/** How much fight the tape holds. The demo doc names five seconds. */
export const KILLCAM_WINDOW_S = 5;
/** Sim ticks between samples: 60 Hz sim, 30 Hz tape. */
export const KILLCAM_SAMPLE_STRIDE = 2;
export const KILLCAM_SAMPLE_RATE = 60 / KILLCAM_SAMPLE_STRIDE;
export const KILLCAM_SAMPLE_COUNT = KILLCAM_WINDOW_S * KILLCAM_SAMPLE_RATE;

/** Bounded entity set: the player, the hostiles alive in the window, their rounds. */
export const KILLCAM_MAX_SHIPS = 48;
export const KILLCAM_MAX_ROUNDS = 128;
/** Ship deaths in the window (kill flashes). */
export const KILLCAM_MAX_FLASHES = 96;

const SHIP_STRIDE = 3; // x, z, rot per sample — the attract tape's channel order
const ROUND_STRIDE = 2; // x, z per sample (heading is derived between neighbours)

const wrapPi = (a) => {
  let v = a % (Math.PI * 2);
  if (v > Math.PI) v -= Math.PI * 2;
  else if (v < -Math.PI) v += Math.PI * 2;
  return v;
};

function createShipTrack(sampleCount = KILLCAM_SAMPLE_COUNT) {
  return {
    used: false,
    id: null,
    team: 0,
    player: false,
    kind: 'ship',
    visual: null,
    silhouette: null,
    factionId: null,
    radius: 0,
    firstSample: 0,   // global sample index currently in ring slot 0
    lastSample: -1,   // global sample index of the newest written sample
    dead: false,
    deathSample: -1,
    // Death velocity for the wreck drift, derived at close time from the last two samples.
    vx: 0, vz: 0, wz: 0,
    ring: new Float32Array(sampleCount * SHIP_STRIDE),
  };
}

function createRoundTrack(sampleCount = KILLCAM_SAMPLE_COUNT) {
  return {
    used: false,
    id: null,
    kind: 'round',
    weaponId: null,
    team: 0,
    firstSample: 0,
    lastSample: -1,
    dead: false,
    ring: new Float32Array(sampleCount * ROUND_STRIDE),
  };
}

/**
 * The recorder. `note(state)` runs once per sim tick while a survival run is live;
 * it reads poses only and allocates nothing on the steady path. `clear()` is the round
 * boundary. `encodeKillcamTape()` seals the window.
 */
export function createKillcamRecorder(options = {}) {
  const stride = Number.isInteger(options.sampleStride) && options.sampleStride >= 1
    ? options.sampleStride : KILLCAM_SAMPLE_STRIDE;
  const sampleCount = Number.isInteger(options.sampleCount) && options.sampleCount >= 2
    ? options.sampleCount : KILLCAM_SAMPLE_COUNT;
  const maxShips = Number.isInteger(options.maxShips) && options.maxShips >= 1
    ? options.maxShips : KILLCAM_MAX_SHIPS;
  const maxRounds = Number.isInteger(options.maxRounds) && options.maxRounds >= 1
    ? options.maxRounds : KILLCAM_MAX_ROUNDS;
  const maxFlashes = Number.isInteger(options.maxFlashes) && options.maxFlashes >= 1
    ? options.maxFlashes : KILLCAM_MAX_FLASHES;

  const ships = new Array(maxShips);
  for (let i = 0; i < maxShips; i++) ships[i] = createShipTrack(sampleCount);
  const rounds = new Array(maxRounds);
  for (let i = 0; i < maxRounds; i++) rounds[i] = createRoundTrack(sampleCount);
  const byId = new Map(); // entity id -> track (ship or round)
  // Stale tracks awaiting a liveness verdict, keyed by id in byId traversal order.
  // Recorder-local and reused: emptied by the verdict pass (and by clear()) so no
  // track reference outlives the tick that collected it.
  const missingTracks = new Map(); // entity id -> track
  // Ship deaths in the window, oldest first: ring of [sample, x, z, size].
  const flashes = new Float32Array(maxFlashes * 4);
  const flashState = { head: 0, count: 0 };
  const forces = createForceTapeRecorder(sampleCount);

  function recycleOldest(pool) {
    // The pool is small; a once-per-wave scan beats a free-list for the same result.
    // Preference: an unused track, then a dead one, then the oldest live one — a live
    // hull's samples are the ones still being watched, so it loses its ring last.
    for (const track of pool) if (!track.used) return track;
    let best = null;
    let bestScore = Infinity;
    for (const track of pool) {
      if (track.player) continue;
      const score = (track.dead ? 0 : 1e9) + Math.max(0, track.lastSample);
      if (score < bestScore) { bestScore = score; best = track; }
    }
    if (best && best.id != null && byId.get(best.id) === best) byId.delete(best.id);
    return best;
  }

  function pushFlash(sample, x, z, size) {
    const at = flashState.head;
    flashes[at * 4] = sample;
    flashes[at * 4 + 1] = x;
    flashes[at * 4 + 2] = z;
    flashes[at * 4 + 3] = size;
    flashState.head = (at + 1) % maxFlashes;
    flashState.count = Math.min(maxFlashes, flashState.count + 1);
  }

  const recorder = {
    get sampleSeq() { return recorder._sampleSeq | 0; },
    _sampleSeq: 0,
    // The resolved ring length and tape rate this recorder was configured with — the
    // encoder/decoder must read these, not the module constants, or a custom ring
    // silently misaligns.
    _sampleCount: sampleCount,
    _sampleRate: 60 / stride,

    /** Death happens inside combat's tick; close the last live pose before the UI seals. */
    closeShip(id) {
      const track = byId.get(id);
      if (!isShipTrack(track) || track.dead || track.lastSample < 0) return;
      track.dead = true;
      track.deathSample = track.lastSample;
      const [x, z, , vx, vz, wz] = shipDeathMotion(track, sampleCount, recorder._sampleRate);
      track.vx = vx; track.vz = vz; track.wz = wz;
      pushFlash(track.lastSample, x, z, Math.max(2.5, (track.radius || 0) * 2.6));
    },

    /** Wipe everything — the round boundary (run:started). */
    clear() {
      forces.clear();
      byId.clear();
      missingTracks.clear();
      for (const track of ships) { track.used = false; track.id = null; track.dead = false; track.lastSample = -1; }
      for (const track of rounds) { track.used = false; track.id = null; track.dead = false; track.lastSample = -1; }
      flashState.head = 0;
      flashState.count = 0;
      recorder._sampleSeq = 0;
    },

    /**
     * Read one frame of the world. Called every sim tick; samples land every `stride`
     * ticks. Reads only — entity poses, teams, visual identities.
     */
    note(state) {
      if (!state) return;
      const tick = Number.isInteger(state.tick) ? state.tick : 0;
      if (tick % stride !== 0) return;
      const seq = tick / stride;
      recorder._sampleSeq = seq;
      forces.note(state, seq);

      const list = state.entityList;
      if (Array.isArray(list)) {
        for (let i = 0; i < list.length; i++) {
          const e = list[i];
          if (!e || !e.pos || e.alive === false) continue;
          if (e.type !== 'ship' && e.type !== 'projectile') continue;
          const isShip = e.type === 'ship';
          let track = byId.get(e.id);
          if (track && (track.dead || seq - track.lastSample > 1)) {
            // A stale hit means the id came back (or the track was recycled under us):
            // the old samples must not bleed into the new life. Start the track over.
            if (byId.get(e.id) === track) byId.delete(e.id);
            track = null;
          }
          if (!track) {
            track = isShip ? recycleOldest(ships) : recycleOldest(rounds);
            if (!track) continue; // pool bounds hold even in a pathological wave
            track.used = true;
            track.id = e.id;
            track.firstSample = seq;
            track.lastSample = -1;
            track.dead = false;
            track.deathSample = -1;
            track.vx = 0; track.vz = 0; track.wz = 0;
            if (isShip) {
              track.team = e.team | 0;
              track.player = state.playerId != null && e.id === state.playerId;
              track.visual = (e.data && (e.data.lootTableId || e.data.defId)) || null;
              track.silhouette = (e.data && e.data.silhouette) || null;
              // Faction kits swap the whole-ship file — replay must resolve the livery the
              // player actually fought, not the un-kitted base hull.
              track.factionId = e.factionId || (e.data && e.data.factionId) || null;
              track.radius = Number.isFinite(e.radius) ? e.radius : Number(e.collisionRadius) || 0;
            } else {
              track.team = e.team | 0;
              track.weaponId = e.data?.weaponId || null;
            }
            byId.set(e.id, track);
          }
          const slot = seq % sampleCount;
          if (isShip) {
            const base = slot * SHIP_STRIDE;
            track.ring[base] = e.pos.x;
            track.ring[base + 1] = e.pos.z;
            track.ring[base + 2] = Number.isFinite(e.rot) ? e.rot : 0;
          } else {
            const base = slot * ROUND_STRIDE;
            track.ring[base] = e.pos.x;
            track.ring[base + 1] = e.pos.z;
          }
          track.lastSample = seq;
        }
      }

      // Close what died since the last accepted sample — alive flag dropped or entity
      // swept. A closed ship leaves its samples in place (the wreck) and a death flash.
      // Collect every stale track first, in byId traversal order (Map insertion
      // order), then settle them all with ONE scan of the authoritative entityList:
      // an entry still there and alive — any type, pose or not — deletes its track.
      // Whatever is left pending is dead. forEach, not for-of over entries: no
      // per-entry pair allocation on the tick path.
      byId.forEach((track, id) => {
        if (track.dead || track.lastSample < 0 || track.lastSample >= seq) return;
        missingTracks.set(id, track);
      });
      if (missingTracks.size) {
        if (Array.isArray(list)) {
          const len = list.length;
          for (let i = 0; i < len && missingTracks.size; i++) {
            const e = list[i];
            // Strict === id semantics, as the old per-track scan had: Map keys
            // use SameValueZero, under which NaN would match a NaN track id, but ===
            // never matches NaN — so a NaN id must never delete a pending track.
            if (!e || e.alive === false || e.id !== e.id) continue;
            missingTracks.delete(e.id);
          }
        }
        // Residuals close in insertion (byId traversal) order, ships only flashing.
        missingTracks.forEach((track) => {
          track.dead = true;
          if (isShipTrack(track)) {
            track.deathSample = track.lastSample;
            const [x, z, rot, vx, vz, wz] = shipDeathMotion(track, sampleCount, recorder._sampleRate);
            track.vx = vx; track.vz = vz; track.wz = wz;
            pushFlash(track.lastSample, x, z, Math.max(2.5, (track.radius || 0) * 2.6));
          }
          // Dead tracks keep their ring until recycled — the wreck and its flash replay
          // for as long as they stay inside the window.
        });
        missingTracks.clear();
      }
    },

    /** Ship death flashes, ascending by sample, inside the window [fromSample, toSample]. */
    flashesBetween(fromSample, toSample) {
      const out = [];
      for (let i = 0; i < flashState.count; i++) {
        const at = (flashState.head - flashState.count + i + maxFlashes) % maxFlashes;
        const sample = flashes[at * 4];
        if (sample >= fromSample && sample <= toSample) {
          out.push({ sample, x: flashes[at * 4 + 1], z: flashes[at * 4 + 2], size: flashes[at * 4 + 3] });
        }
      }
      return out;
    },

    /** Test seam: live track census. */
    census() {
      let shipCount = 0, roundCount = 0;
      for (const track of ships) if (track.used) shipCount++;
      for (const track of rounds) if (track.used) roundCount++;
      return { ships: shipCount, rounds: roundCount, flashes: flashState.count, sampleSeq: recorder._sampleSeq };
    },

    _ships: ships,
    _rounds: rounds,
    _forces: forces,
  };
  return recorder;
}

function isShipTrack(track) {
  return !!track && track.kind === 'ship';
}

/** Last pose + finite-difference velocity of a dying ship, from its ring. */
function shipDeathMotion(track, sampleCount, sampleRate = KILLCAM_SAMPLE_RATE) {
  const s = track.lastSample;
  const at = (i) => ((i % sampleCount) + sampleCount) % sampleCount;
  const i1 = at(s);
  const x1 = track.ring[i1 * SHIP_STRIDE], z1 = track.ring[i1 * SHIP_STRIDE + 1];
  const r1 = track.ring[i1 * SHIP_STRIDE + 2];
  // A ship that died on its first accepted sample has no in-life predecessor: slot s-1
  // still holds a previous life's pose, which would read as a violent bogus drift.
  if (s <= track.firstSample) return [x1, z1, r1, 0, 0, 0];
  const i0 = at(s - 1);
  const x0 = track.ring[i0 * SHIP_STRIDE], z0 = track.ring[i0 * SHIP_STRIDE + 1];
  const r0 = track.ring[i0 * SHIP_STRIDE + 2];
  const dt = 1 / (sampleRate > 0 ? sampleRate : KILLCAM_SAMPLE_RATE);
  return [
    x1, z1, r1,
    (x1 - x0) / dt, (z1 - z0) / dt,
    wrapPi(r1 - r0) / dt,
  ];
}


/**
 * Seal the window into a self-contained tape: per-track sample copies out of the rings
 * (the ring is about to keep recording — the copy is the boundary), plus the flash list.
 * Plain data + typed arrays; the stage's decoder is the only intended consumer.
 */
export function encodeKillcamTape(recorder, meta = {}) {
  if (!recorder) return null;
  const ringLength = Number.isInteger(recorder._sampleCount) && recorder._sampleCount >= 2
    ? recorder._sampleCount : KILLCAM_SAMPLE_COUNT;
  const endSample = recorder.sampleSeq;
  const fromSample = Math.max(meta.fromSample || 0, endSample - ringLength + 1);
  const ships = [];
  for (const track of recorder._ships) {
    if (!track.used || track.lastSample < fromSample) continue;
    const start = Math.max(track.firstSample, fromSample);
    const n = track.lastSample - start + 1;
    if (n < 1) continue;
    const x = new Float32Array(n);
    const z = new Float32Array(n);
    const r = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const slot = ((start + i) % ringLength) * SHIP_STRIDE;
      x[i] = track.ring[slot];
      z[i] = track.ring[slot + 1];
      r[i] = track.ring[slot + 2];
    }
    ships.push({
      team: track.team, player: track.player === true,
      visual: track.visual || null, silhouette: track.silhouette || null,
      factionId: track.factionId || null,
      radius: track.radius || 0,
      b: start - fromSample,            // sample index inside the tape
      d: track.dead ? track.lastSample - fromSample : -1,
      n,
      vx: track.vx || 0, vz: track.vz || 0, wz: track.wz || 0,
      x, z, r,
    });
  }
  const rounds = [];
  for (const track of recorder._rounds) {
    if (!track.used || track.lastSample < fromSample) continue;
    const start = Math.max(track.firstSample, fromSample);
    const n = track.lastSample - start + 1;
    if (n < 1) continue;
    const x = new Float32Array(n);
    const z = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const slot = ((start + i) % ringLength) * ROUND_STRIDE;
      x[i] = track.ring[slot];
      z[i] = track.ring[slot + 1];
    }
    rounds.push({ team: track.team, weaponId: track.weaponId, b: start - fromSample, n, x, z });
  }
  return {
    schema: KILLCAM_TAPE_SCHEMA,
    seed: meta.seed >>> 0 || 0,
    tickRate: 60,
    sampleRate: recorder._sampleRate > 0 ? recorder._sampleRate : KILLCAM_SAMPLE_RATE,
    windowS: KILLCAM_WINDOW_S,
    endSample,
    samples: endSample - fromSample + 1,
    ships,
    rounds,
    forces: recorder._forces?.encode(fromSample, endSample) || [],
    flashes: recorder.flashesBetween(fromSample, endSample)
      .map((f) => ({ s: f.sample - fromSample, x: f.x, z: f.z, size: f.size })),
  };
}

/** Structural check every consumer applies before trusting a tape. */
export function isKillcamTape(tape) {
  return !!tape && tape.schema === KILLCAM_TAPE_SCHEMA
    && Array.isArray(tape.ships) && Array.isArray(tape.rounds)
    && Array.isArray(tape.flashes)
    && (tape.ships.length > 0 || tape.rounds.length > 0);
}

/**
 * Decode into samplers the stage interpolates. Allocates once at stage build; the
 * per-frame path below allocates nothing.
 */
export function decodeKillcamTape(tape) {
  if (!isKillcamTape(tape)) return null;
  const total = tape.samples | 0;
  const sampleRate = Number.isFinite(tape.sampleRate) && tape.sampleRate > 0
    ? tape.sampleRate : KILLCAM_SAMPLE_RATE;
  const ships = tape.ships.map((ship) => ({
    ship,
    last: ship.n - 1,
    poseAt(t) {
      const n = ship.n;
      const f = Math.max(0, Math.min(n - 1, t - ship.b));
      const i0 = Math.floor(f), i1 = Math.min(n - 1, i0 + 1), a = f - i0;
      return {
        x: ship.x[i0] + (ship.x[i1] - ship.x[i0]) * a,
        z: ship.z[i0] + (ship.z[i1] - ship.z[i0]) * a,
        rot: ship.r[i0] + wrapPi(ship.r[i1] - ship.r[i0]) * a,
        turning: wrapPi(ship.r[i1] - ship.r[i0]) * sampleRate,
      };
    },
  }));
  const rounds = tape.rounds.map((round) => ({
    round,
    poseAt(t) {
      const n = round.n;
      const f = Math.max(0, Math.min(n - 1, t - round.b));
      const i0 = Math.floor(f), i1 = Math.min(n - 1, i0 + 1), a = f - i0;
      const x = round.x[i0] + (round.x[i1] - round.x[i0]) * a;
      const z = round.z[i0] + (round.z[i1] - round.z[i0]) * a;
      return { x, z, vx: (round.x[i1] - round.x[i0]) * sampleRate, vz: (round.z[i1] - round.z[i0]) * sampleRate };
    },
  }));
  return {
    tape,
    total,
    seconds: total / sampleRate,
    ships, rounds,
    forces: Array.isArray(tape.forces) ? tape.forces : [],
    flashes: tape.flashes.slice().sort((a, b) => a.s - b.s),
  };
}

// ---------------------------------------------------------------------------------------------
// The session: one recorder for the live game, the same module-singleton posture as the
// kill-replay ring (src/systems/killReplay.js). The registry system below feeds it; the
// results screen pulls the sealed tape; run:started clears it.
// ---------------------------------------------------------------------------------------------

const session = {
  recorder: createKillcamRecorder(),
  tape: null,
  skipped: false,
  elapsed: 0,
};

/** The one registered system: read-only, run-bounded, clears on the round boundary. */
export const killcamRecorder = {
  name: 'killcamRecorder',

  init(ctx) {
    this.destroy();
    this.state = ctx && ctx.state;
    this.bus = ctx && ctx.bus;
    session.recorder.clear();
    session.tape = null;
    session.skipped = false;
    session.elapsed = 0;
    this._unsubs = [];
    if (this.bus && typeof this.bus.on === 'function') {
      // Round boundary: a fresh run wipes the ring, the seal, and any stale skip.
      this._unsubs.push(this.bus.on('run:started', () => clearKillcamTape()));
      this._unsubs.push(this.bus.on('game:started', () => clearKillcamTape()));
      this._unsubs.push(this.bus.on('game:new', () => clearKillcamTape()));
      this._unsubs.push(this.bus.on('save:loaded', () => clearKillcamTape()));
      this._unsubs.push(this.bus.on('player:respawn', () => clearKillcamTape()));
      // Death is an event inside combat's tick, before the next recorder update. Seal
      // synchronously so opening the after-action sheet cannot pick up an older defeat.
      this._unsubs.push(this.bus.on('player:death', () => {
        session.recorder.closeShip(this.state?.playerId);
        session.tape = null;
        session.skipped = false;
        session.elapsed = 0;
        takeKillcamTape({ seed: this.state?.meta?.seed });
      }));
    }
  },

  update(_dt, state) {
    const live = state || this.state;
    const run = live && live.run;
    const survival = run?.kind === 'survival' && run.phase && run.phase !== 'inactive';
    const adventure = live?.mode === 'flight' && (!run || run.phase === 'inactive');
    if (!survival && !adventure) return;
    // Frozen/dead frames never extend the death tail while the report is on top.
    const player = live.entities?.get(live.playerId);
    if (adventure && (!player || player.alive === false || player.flags?.defeated)) return;
    session.recorder.note(live);
  },

  destroy() {
    if (Array.isArray(this._unsubs)) {
      for (const off of this._unsubs) {
        try { if (typeof off === 'function') off(); } catch { /* teardown is best-effort */ }
      }
    }
    this._unsubs = null;
  },
};

/** Round boundary / "run again": everything about the last fight goes. */
export function clearKillcamTape() {
  session.recorder.clear();
  session.tape = null;
  session.skipped = false;
  session.elapsed = 0;
}

/**
 * Round end: seal the window once and hand it back. Sealing is idempotent — the results
 * screen can remount without the tape drifting under it; the next run:started replaces it.
 */
export function takeKillcamTape(meta = {}) {
  if (!session.tape) {
    session.tape = encodeKillcamTape(session.recorder, meta);
  }
  return session.tape;
}

/** Samples of aftermath a relay clip carries past the killing blow (0.4 s at 30 Hz). */
export const KILLCAM_RELAY_AFTERMATH_SAMPLES = 12;

// Seal only the people in a witnessed relay. A missing rock, recycled track or
// a kill outside the live ring gets words alone. Neither the full fight nor a
// new recording crosses the worker boundary with the results. The tape is a
// detached copy (encodeKillcamTape copies every sample out of the rings), so
// it stays playable long after the live ring has rolled past the incident.
//
// `requireAftermath` (the retention path): refuse until the recorder has
// actually laid down the aftermath samples past the hit, so a clip detached
// the moment its incident wins the comparator carries the blow's whole arc —
// never a frame-truncated cut. Without it (the end-of-run fallback) whatever
// aftermath the ring still holds is sealed as-is.
export function retainedRelayTape(state, relay, options = {}) {
  if (!relay || state !== killcamRecorder.state || !Number.isInteger(relay.rootTick) || !Number.isInteger(relay.tick)) return null;
  const start = Math.floor(relay.rootTick / KILLCAM_SAMPLE_STRIDE);
  const hit = Math.floor(relay.tick / KILLCAM_SAMPLE_STRIDE);
  const rec = session.recorder;
  if (start <= rec.sampleSeq - rec._sampleCount || hit > rec.sampleSeq || hit <= start) return null;
  if (options?.requireAftermath && rec.sampleSeq < hit + KILLCAM_RELAY_AFTERMATH_SAMPLES) return null;
  const ids = new Set([relay.actorId, ...relay.bodyIds]);
  const ships = [], rounds = [];
  for (const pool of [rec._ships, rec._rounds]) {
    for (const track of pool) {
      if (!track.used || !ids.has(track.id) || track.firstSample > start + 1 || track.lastSample < hit - 1) continue;
      if (track.id === relay.targetId && (!track.dead || Math.abs(track.lastSample - hit) > 1)) continue;
      ids.delete(track.id);
      (pool === rec._ships ? ships : rounds).push(track);
    }
  }
  if (ids.size) return null;
  return encodeKillcamTape({
    sampleSeq: Math.min(rec.sampleSeq, hit + KILLCAM_RELAY_AFTERMATH_SAMPLES), _ships: ships, _rounds: rounds,
    flashesBetween: rec.flashesBetween, _forces: rec._forces,
  }, { seed: state.run.seed, fromSample: Math.max(0, rec.sampleSeq - rec._sampleCount + 1, start - 10) });
}

export function playRelayTape(tape) {
  if (!isKillcamTape(tape)) return false;
  session.tape = tape;
  session.elapsed = 0;
  session.skipped = false;
  return true;
}

/** The session recorder's current sample index — the retention path's maturity clock. */
export function killcamSampleSeq() {
  return session.recorder.sampleSeq;
}

/** Test/teaardown seam. */
export function killcamSessionCensus() {
  return session.recorder.census();
}

/** The stage request the results screen declares: plain data, no renderer import. */
export function killcamStageRequestFor(state) {
  if (session.skipped) return null;
  const video = state && state.settings && state.settings.video;
  if (video && video.motionReduce) return null;
  const tape = takeKillcamTape();
  if (!isKillcamTape(tape)) return null;
  const survival = state?.run?.kind === 'survival' && state.run.phase && state.run.phase !== 'inactive';
  return { scene: survival || state?.mode == null ? 'crucible-killcam' : 'adventure-killcam' };
}

/** The results screen's visible SKIP: the still comes back and stays back. */
export function skipKillcamPlayback() {
  session.skipped = true;
}

/** The stage reads this every frame: a skipped film holds its tableau and stops moving. */
export function killcamPlaybackSkipped() {
  return session.skipped;
}

/** Survives scene rebuilds/temporary overlays: a death camera plays once per sealed tape. */
export function killcamPlaybackTime(seconds) {
  if (Number.isFinite(seconds)) session.elapsed = Math.max(session.elapsed, seconds);
  return session.elapsed;
}
