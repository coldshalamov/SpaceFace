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
import { isFlungRelease } from '../combat/masslinePayload.js';
import { resolveThrowWhoosh } from '../presentation/throwWhoosh.js';
export { isThrowArmPayload, isThrowableRock, isFlungRelease } from '../combat/masslinePayload.js';

// The pilot's own exit counts as a self-sling only off a pulling line at this speed or more.
const SLING_MIN_EXIT_SPEED = 25;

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
      this._releaseBody(state, payload, tether, cut);
    }
    this._releasePilot(state, player, tether);
  },

  _releaseBody(state, payload, tether, cut) {
    const vx = finite(payload.vel.x), vz = finite(payload.vel.z);
    const speed = Math.hypot(vx, vz) + finite(cut.loadDv); // the sling's shove lands on the next solve
    const exitAngle = Math.atan2(vz, vx);
    const flung = isFlungRelease(state, payload);
    const releaseId = `massline:${flung ? 'throw' : 'release'}:${state.tick}:${payload.id}`;
    this._queueValidation(state, releaseId, flung ? 'throw' : 'release', payload);
    if (!flung) return;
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
    // A line still coming tight after a catch ('capture') has not swung him: the speed is what he came with.
    const pulling = tether?.active === true && (tether.phase === 'loaded' || tether.phase === 'overload');
    const speed = Math.hypot(finite(player.vel.x), finite(player.vel.z));
    if (!pulling || speed < SLING_MIN_EXIT_SPEED) return;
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
