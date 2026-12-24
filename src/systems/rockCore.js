// Rows 482 (ROCK-GUN ledger), 483 (ROCK-KATAMARI Line rating),
// 485 (ROCK-ARENAS scale + camera open). Single registered owner of `state.rockCore`.
//
// The rock is the gun: this system publishes the in-run Line rating in tonnes — the total
// mass currently riding the player's lines — and derives three player-visible projections:
//   * unlocked throw class → newly-movable bodies get lit in Line colour (`line:unlocked`)
//   * winch scale → the winch drum on the player's hull visibly grows
//   * arena scale + camera open → the room and the frame widen with the rating
// And it files survival waves-1–10 kills into impact/gun/other buckets so the rock-gun
// share is a durable fact, not a vibe.
//
// Determinism: reads state.simTime / state.tick only; no Math.random, no wall clock.
// Presentation is read-only: consumers read state.rockCore and the events below.

import {
  LINE_RATING_THRESHOLDS_T, LINE_RATING_TIER_MAX,
  LINE_THROW_CLASSES, LINE_THROW_RADIUS_MAX,
  lineTierForRating, lineUnlockedClass,
  lineArenaScale, lineCameraOpen, lineWinchScale,
} from '../data/lineRating.js';
import { rockGunKillBucket, ROCK_GUN_WAVE_MAX } from '../data/rockGunTape.js';

export const ROCK_CORE_EVENTS = Object.freeze({
  ratingChanged: 'line:ratingChanged',
  unlocked: 'line:unlocked',          // {tier, throwClass} — newly-movable class lit
});

const MASSLINE_DEFS = new Set(['attachment_massline', 'tether_standard']);

function entityOf(state, id) {
  if (id == null) return null;
  try { return state.entities.get(id) || null; } catch { return null; }
}

function bodyMassT(e) {
  if (!e) return 0;
  if (Number.isFinite(e.rockTonnage)) return e.rockTonnage;
  if (Number.isFinite(e.mass)) return e.mass;
  return 0;
}

/** Endpoint ids riding the player's lines: active massline-class attachments where the
 * player is an endpoint. Cached on the attachment container's revision (bumped on create,
 * cut and prune; reel and telemetry updates do not change the answer), so the per-tick cost
 * is the lookup of a few ids, not a walk of the whole ledger. */
const lineCensus = new WeakMap();

function playerLineEndpointIds(state) {
  const container = state?.combat?.attachments;
  const byId = container?.byId;
  const playerId = state?.playerId;
  if (!byId || playerId == null) return EMPTY_IDS;
  let c = lineCensus.get(state);
  const revision = container.revision;
  if (c && c.container === container && c.byId === byId && c.playerId === playerId
    && Number.isSafeInteger(revision) && c.revision === revision) return c.ids;
  if (!c) { c = { container: null, byId: null, playerId: null, revision: -1, ids: [], rebuilds: 0 }; lineCensus.set(state, c); }
  const ids = [];
  for (const key in byId) {
    if (!Object.hasOwn(byId, key)) continue;
    const a = byId[key];
    if (!a || a.state !== 'active') continue;
    if (!MASSLINE_DEFS.has(a.defId)) continue;
    const otherId = a.ownerId === playerId ? a.targetId
      : a.targetId === playerId ? a.ownerId : null;
    if (otherId == null) continue;
    ids.push(otherId);
  }
  c.container = container; c.byId = byId; c.playerId = playerId; c.revision = revision; c.ids = ids;
  c.rebuilds++;
  return ids;
}

/** Test hook: how many times the endpoint census was rebuilt for this state. */
export function lineCensusRebuilds(state) { return lineCensus.get(state)?.rebuilds || 0; }

const EMPTY_IDS = Object.freeze([]);
const scratchBodies = [];

export function createRockCoreSystem() {
  return {
    name: 'rockCore',
    init(ctx) {
      if (!ctx?.state || !ctx?.bus?.on || !ctx.bus.emit) throw new TypeError('rockCore requires state and event bus');
      this.state = ctx.state;
      this.bus = ctx.bus;
      this._unsubs = [];
      this.state.rockCore = {
        schema: 1,
        ratingT: 0,
        tier: 0,
        throwClass: LINE_THROW_CLASSES[0],
        unlockedClass: LINE_THROW_CLASSES[0],
        unlockedTier: 0,
        lineBodies: 0,
        arenaScale: lineArenaScale(0),
        cameraOpen: lineCameraOpen(0),
        winchScale: lineWinchScale(0),
        killLedger: { impact: 0, gun: 0, other: 0, waves: ROCK_GUN_WAVE_MAX },
      };
      this._unsubs.push(this.bus.on('entity:killed', (p) => this._onKill(p)));
      this._unsubs.push(this.bus.on('game:new', () => this._resetLedger()));
    },

    _resetLedger() {
      const rc = this.state?.rockCore;
      if (rc) rc.killLedger = { impact: 0, gun: 0, other: 0, waves: ROCK_GUN_WAVE_MAX };
    },

    _onKill(payload) {
      const state = this.state;
      if (!state || !payload) return;
      // Only waves 1–10 of a survival run count toward the rock-gun share.
      const run = state.run;
      if (!run || run.kind !== 'survival') return;
      const wave = Number.isFinite(run.wave) ? run.wave : null;
      if (wave != null && (wave < 1 || wave > ROCK_GUN_WAVE_MAX)) return;
      // Player-attributed kills only: the pilot's rock, the pilot's physics.
      const playerCaused = payload.presentation?.playerCaused === true
        || payload.killerId === state.playerId
        || payload.ownerId === state.playerId;
      if (!playerCaused) return;
      const bucket = rockGunKillBucket(payload);
      state.rockCore.killLedger[bucket]++;
    },

    update(_dt, state = this.state) {
      const rc = state?.rockCore;
      if (!rc) return;
      // ── 483: rating = tonnes riding the Line ──────────────────────────────
      const bodies = scratchBodies;
      bodies.length = 0;
      const lineIds = playerLineEndpointIds(state);
      for (let i = 0; i < lineIds.length; i++) {
        const body = entityOf(state, lineIds[i]);
        if (body && body.alive !== false && body.pos) bodies.push(body);
      }
      let tonnes = 0;
      for (const b of bodies) tonnes += bodyMassT(b);
      const bodyCount = bodies.length;
      bodies.length = 0;
      rc.lineBodies = bodyCount;
      const ratingT = Math.round(tonnes * 10) / 10;
      const tier = lineTierForRating(ratingT);
      if (ratingT !== rc.ratingT || tier !== rc.tier) {
        const prevTier = rc.tier;
        rc.ratingT = ratingT;
        rc.tier = tier;
        rc.throwClass = LINE_THROW_CLASSES[tier];
        rc.arenaScale = lineArenaScale(tier);
        rc.cameraOpen = lineCameraOpen(tier);
        rc.winchScale = lineWinchScale(tier);
        if (tier > prevTier) {
          // Newly-movable class: paint it in Line colour (presentation reads this + event).
          rc.unlockedClass = lineUnlockedClass(tier);
          rc.unlockedTier = tier;
          this.bus.emit(ROCK_CORE_EVENTS.unlocked, Object.freeze({
            tier, throwClass: rc.unlockedClass,
            radiusMax: LINE_THROW_RADIUS_MAX[tier], ratingT,
          }));
        }
        this.bus.emit(ROCK_CORE_EVENTS.ratingChanged, Object.freeze({
          ratingT, tier, bodies: bodyCount,
          thresholdsT: LINE_RATING_THRESHOLDS_T[tier] ?? null,
        }));
      }
      // Published for the camera composition floor + arena dressing (read-only consumers).
      rc.cameraZoomFloor = rc.cameraOpen;
      rc.arenaRadiusScale = rc.arenaScale;
      rc.winchDrumScale = rc.winchScale;
    },

    destroy() {
      for (const u of this._unsubs || []) if (typeof u === 'function') u();
      this._unsubs = null;
      this.state = null;
      this.bus = null;
    },
  };
}

export const rockCore = createRockCoreSystem();
