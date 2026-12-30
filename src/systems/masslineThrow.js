// Massline release receipts (owner ruling 2026-12-13, design/overhaul/00_RULINGS.md).
//
// F latches the Rope and F again lets it go. There is no scripted throw: no release window, no aim,
// no assist, no launch, no homing and no perk impulse, on any device. A body the pilot swung keeps
// its own momentum when the line lets go (from the Ranger it also turns for the ship he marked,
// src/combat/hullTricks.js), and this system is the one place that says what that
// fling means:
//   - `massline:throw` — the fling receipt: kill credit and the thrown hull's tumble (tumbleStates),
//     achievements and career counters, missions, drops, mines, boss score, haptics, the camera tail;
//   - the whoosh (`audio:cue massline.throw`, bent by the strain the line let go with) and the
//     release sparks;
//   - `massline:selfSling` when the pilot leaves a taut swing at speed;
//   - `massline:releaseValidated` the tick after, naming each body that left the line.
// It never writes a velocity and never queues an impulse: physics alone decides where the body goes
// and what it hits (masslineImpacts arms its whip-impact tracker off the same release).
// Right-mouse telekinesis throws on purpose through its own system and never comes here.
//
// Listens to the player's own cut (`tether:cut`, emitted by tetherGameplay._cutActive before the
// tether mirror clears, so strain, load and phase still describe the line that let go). Writes only
// its own state.massline2.throw subtree (outside the sim-snapshot whitelist and the save schema).
import { finite } from '../core/math.js';
import { MASSIVE_ANCHOR_MIN_MASS } from '../combat/masslineTargetScoring.js';
import { pilotHas } from '../data/pilotTree.js';
import { recordImpulseProvenance } from '../combat/impulseKernel.js';
import { resolveThrowWhoosh } from '../presentation/throwWhoosh.js';
import { isHostileToPlayer } from './scannerReadModel.js';

// A body leaving the line slower than this was set down, not flung: no whoosh, no throw receipt.
// Mirrors tumbleStates THROW_CREDIT_MIN_SPEED_WU, the floor below which a release bills nobody.
const FLING_MIN_SPEED = 25;
// The pilot's own exit counts as a self-sling only off a taut line at this speed or more.
const SLING_MIN_EXIT_SPEED = 25;

const THROW_ARM_COMBAT_ARCHETYPES = new Set([
  'pirate', 'raider', 'marauder', 'corsair', 'outlaw', 'brawler', 'sniper', 'swarmer',
  'hunter', 'mercenary', 'miniboss_capital',
]);

/** True while the player's live line holds a body that flies as ammunition when let go. */
export function isThrowArmPayload(state) {
  const tether = state?.player?.tether;
  if (!tether?.active || tether.targetId == null) return false;
  return isFlingableBody(state, state.entities?.get(tether.targetId));
}

/** True when a body leaving the line flies on as ammunition: the one throw rule. The Rope asks it
 *  too, so a let-go that throws nothing (and launches nothing) can stay a quiet drop. */
export function isFlungRelease(state, payload) {
  if (!payload || !payload.vel) return false;
  return Math.hypot(finite(payload.vel.x), finite(payload.vel.z)) >= FLING_MIN_SPEED
    && isFlingableBody(state, payload);
}

/**
 * Hostile hulls, passive combat hulls, fractured chunks, tow payloads and rocks or wrecks light
 * enough to swing. Civilian and rescue hulls are tows; a body at the anchor floor is a pivot.
 */
function isFlingableBody(state, target) {
  if (!target || target.alive === false) return false;
  if (target.type === 'ship' || target.type === 'drone') {
    const player = state.entities?.get(state.playerId);
    if (player && isHostileToPlayer(target, player.team, state)) return true;
    const data = target.data || {};
    const ai = data.ai;
    const archetype = String((ai && (ai.archetype || ai.doctrine || ai.role))
      || data.role || data.scenarioRole || '').toLowerCase();
    return THROW_ARM_COMBAT_ARCHETYPES.has(archetype);
  }
  // An armed mine cut at speed earns the same release cue as a cargo pod.
  // The mines owner keeps the original fuse, target selection and damage.
  if (target.type === 'mine') return target.data?.masslineTetherable === true
    && target.data.armed === true && !target.data.triggered && target.hull > 0;
  return target.type === 'payload' || isThrowableRock(target);
}

/** A rock or wreck light enough to throw: physical mass only, no per-content flag. */
export function isThrowableRock(entity) {
  if (!entity || (entity.type !== 'asteroid' && entity.type !== 'wreck')) return false;
  const mass = Number(entity.mass);
  return Number.isFinite(mass) && mass > 0 && mass < MASSIVE_ANCHOR_MIN_MASS;
}

export const masslineThrow = {
  id: 'masslineThrow',
  name: 'masslineThrow',
  updateActive: false,

  init(ctx) {
    this.destroy(); // Reinitialisation must not duplicate bus listeners.
    this.state = ctx.state;
    this.bus = ctx.bus;

    if (this.bus && typeof this.bus.on === 'function') {
      this._unsubs.push(this.bus.on('tether:cut', (p) => this._onPlayerCut(p || {})));
      for (const name of ['save:loaded', 'game:new', 'game:started', 'sector:exit', 'sector:enter']) {
        this._unsubs.push(this.bus.on(name, () => this._resetValidations()));
      }
    }
  },

  destroy() {
    for (const off of this._unsubs || []) { if (typeof off === 'function') off(); }
    this._unsubs = [];
    this._resetValidations();
  },

  _resetValidations() {
    this._pendingValidations = [];
    this.updateActive = false;
  },

  update(dt, state) {
    this._settleReleaseValidations(state);
  },

  // The pilot let go (F, the pad's Rope button, the touch Rope tap). The body keeps the velocity
  // the swing gave it; this only announces what that release is.
  _onPlayerCut(cut) {
    const state = this.state;
    if (!state || state.mode !== 'flight') return;
    const player = state.entities && state.entities.get ? state.entities.get(state.playerId) : null;
    if (!player || player.alive === false || !player.pos || !player.vel) return;
    const tether = state.player && state.player.tether ? state.player.tether : null;
    const payload = cut.targetId != null ? state.entities.get(cut.targetId) : null;
    if (payload && payload.alive !== false && payload.pos && payload.vel) {
      this._releaseBody(state, player, payload, tether, cut);
    }
    this._releasePilot(state, player, tether);
  },

  _releaseBody(state, player, payload, tether, cut) {
    const vx = finite(payload.vel.x), vz = finite(payload.vel.z);
    const speed = Math.hypot(vx, vz);
    const exitAngle = Math.atan2(vz, vx);
    const flung = isFlungRelease(state, payload);
    const releaseId = `massline:${flung ? 'throw' : 'release'}:${state.tick}:${payload.id}`;
    this._queueValidation(state, releaseId, flung ? 'throw' : 'release', payload);
    if (!flung) return;
    // evolution_wrecking_ball — a flung body is the player's kick: what it hits next is theirs.
    if (pilotHas(state, 'evolution_wrecking_ball')) {
      const mass = Math.max(0.1, finite(payload.physicsBody && payload.physicsBody.mass, finite(payload.mass, 1)));
      const impulse = { x: vx * mass, z: vz * mass };
      recordImpulseProvenance(payload, {
        tag: 'line_throw', actorId: player.id, appliedTick: state.tick | 0,
        magnitude: Math.hypot(impulse.x, impulse.z), by: player.id,
        at: finite(state.simTime, state.tick / 60), impulse, kickHops: 0,
      });
    }
    const runtime = ensureThrowSubtree(state);
    runtime.lastThrow = {
      releaseId,
      source: 'massline',
      physicsEarned: true,
      payloadId: payload.id,
      payloadGeneration: payload.occupantGeneration ?? null,
      payloadSpeed: speed,
      exitSpeed: speed,
      exitAngle,
      mode: 'release',
      tick: state.tick,
      time: finite(state.simTime, state.tick / 60),
      impulses: [],
      cut: { accepted: true, attachmentId: tether && tether.attachmentId != null ? tether.attachmentId : null,
        reason: 'tether_cut' },
    };
    const lineActionReceipt = cut.lineActionReceipt;
    this.bus.emit('massline:throw', lineActionReceipt ? { ...runtime.lastThrow, lineActionReceipt } : runtime.lastThrow);
    // INF-050 — the whoosh bends with the strain and load the line let go with.
    const whoosh = resolveThrowWhoosh({ strain: tether ? tether.strain : null, load: tether ? tether.load : null });
    this.bus.emit('audio:cue', {
      id: 'massline.throw',
      position: { x: payload.pos.x, z: payload.pos.z },
      gain: whoosh.gain,
      rate: whoosh.rate,
    });
    this.bus.emit('presentation:vfxCue', {
      id: 'massline.throw', lane: 'massline_throw',
      pos: { x: payload.pos.x, z: payload.pos.z },
      particles: 14, lights: 1,
      direction: exitAngle,
    });
  },

  // The pilot leaving a taut swing at speed: a receipt and a sound, never free speed. The small
  // let-go boost is tetherGameplay's, started before this cut and felt over the next few physics steps.
  _releasePilot(state, player, tether) {
    const taut = !!tether && tether.active === true && String(tether.phase || 'slack') !== 'slack';
    const speed = Math.hypot(finite(player.vel.x), finite(player.vel.z));
    if (!taut || speed < SLING_MIN_EXIT_SPEED) return;
    const runtime = ensureThrowSubtree(state);
    const releaseId = `massline:self-sling:${state.tick}:${player.id}`;
    const receipt = { releaseId, source: 'massline', physicsEarned: true,
      anchorId: tether.targetId, load: clamp01(finite(tether.load, 0)),
      exitAngle: Math.atan2(player.vel.z, player.vel.x), exitSpeed: speed, tick: state.tick,
      impulses: [], releasePosition: { x: finite(player.pos.x), z: finite(player.pos.z) } };
    runtime.lastSelfSling = receipt;
    this._queueValidation(state, releaseId, 'self-sling', player);
    this.bus.emit('massline:selfSling', receipt);
    this.bus.emit('audio:cue', { id: 'massline.sling', position: { x: player.pos.x, z: player.pos.z } });
  },

  _queueValidation(state, releaseId, kind, entity) {
    this.updateActive = true;
    this._pendingValidations.push({
      releaseId, kind, entityId: entity.id, source: 'massline', releaseTick: state.tick,
      // The occupant this entry was queued for. An id alone can name a reused slot by settle
      // time; the receipt must prove it still describes the body that left the line.
      occupantGeneration: entity.occupantGeneration ?? null,
      releasePosition: { x: finite(entity.pos.x), z: finite(entity.pos.z) },
    });
  },

  // The tick after a release: name each body that left the line, with the velocity physics gave it.
  _settleReleaseValidations(state) {
    const pending = this._pendingValidations;
    if (!pending || pending.length === 0) return;
    const runtime = ensureThrowSubtree(state);
    let kept = 0;
    for (const entry of pending) {
      if (state.tick <= entry.releaseTick) { pending[kept++] = entry; continue; }
      const entity = state.entities && state.entities.get ? state.entities.get(entry.entityId) : null;
      if (!entity || entity.alive === false || !entity.vel) continue;
      // Revalidate against the queued occupant: a body that died, or whose id slot was reused
      // within the settle tick, is not the body this receipt names. The entry drops either way
      // (it is not kept), so a stale entry can never validate a successor's velocity.
      if (entry.occupantGeneration != null
        && (entity.occupantGeneration ?? null) !== entry.occupantGeneration) continue;
      const vel = { x: finite(entity.vel.x), z: finite(entity.vel.z) };
      const receipt = {
        schema: 'spaceface.masslineReleaseValidation.v1',
        releaseId: entry.releaseId,
        kind: entry.kind,
        source: entry.source,
        entityId: entry.entityId,
        releaseTick: entry.releaseTick,
        validatedTick: state.tick,
        // No prediction exists: nothing aimed this release. A neutral receipt never reads as a miss.
        prediction: { valid: false, onSolution: false },
        actual: { angle: Math.atan2(vel.z, vel.x), speed: Math.hypot(vel.x, vel.z), velocity: vel },
        releasePosition: entry.releasePosition,
        impulses: [],
      };
      runtime.lastReleaseValidation = receipt;
      if (runtime.lastThrow && runtime.lastThrow.releaseId === receipt.releaseId) runtime.lastThrow.validation = receipt;
      if (runtime.lastSelfSling && runtime.lastSelfSling.releaseId === receipt.releaseId) {
        runtime.lastSelfSling.validation = receipt;
      }
      this.bus.emit('massline:releaseValidated', receipt);
    }
    pending.length = kept;
    this.updateActive = this._pendingValidations.length > 0;
  },
};

function ensureThrowSubtree(state) {
  const root = state.massline2 || (state.massline2 = {});
  if (!root.throw) root.throw = { lastThrow: null, lastSelfSling: null, lastReleaseValidation: null };
  return root.throw;
}

function clamp01(v) { return Math.max(0, Math.min(1, finite(v))); }
