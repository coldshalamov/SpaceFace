// PL-68 Leftovers — the Iron Maw dies, and the jaw stays on the floor. It is still hungry.
// Anything quick that crosses the snap radius — an enemy hull, a thrown rock — the jaw closes
// on it. Three snaps and the springs are spent.
// Invariants: deterministic; the jaw is a real tetherable body spawned through helpers.spawnEntity;
// damage goes through helpers.routeCombatDamage when the harness offers it, otherwise a bounded
// impulse + hull-impact event — never a silent hull write.

import * as lifecycle from '../plantLifecycle.js';
import { isIronMawEntity } from '../../data/ironMawIdentity.js';
import { scalarHitToDamagePacket } from '../../combat/damage.js';
export const PL68_SNAPPED_EVENT = 'plants:pl68:snapped';

export const PL68_TUNING = Object.freeze({
  plId: 'pl68',
  snapRadiusWu: 46,
  snapMinSpeedWuS: 6,
  snapDamage: 85,
  stunS: 1.2,
  rearmS: 2.5,
  maxSnaps: 3,
  jawMass: 60,
  jawRadius: 16,
});

function isIronMaw(entity) {
  if (!entity || !entity.data) return false;
  const d = entity.data;
  // Its escorts, chunks and halves carry the encounter id too; only the hull leaves the jaw.
  if (d.physicalRole && d.physicalRole !== 'capital_hull') return false;
  if (isIronMawEntity(entity)) return true;
  const ids = [d.defId, d.enemyTypeId, d.capitalBossId, d.lootTableId]
    .filter((v) => v != null).map((v) => String(v).toLowerCase());
  return ids.some((id) => id.includes('iron_maw') || id.includes('iron-maw') || id.includes('ironmaw'));
}

export const pl68Leftovers = {
  modes: ['swarm'],
  name: 'plants68',

  init(ctx) {
    lifecycle.beginEncounter(this, ctx, { nullableBus: true });
    this._jawId = null;
    this._snaps = 0;
    this._rearmAt = -Infinity;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = lifecycle.listen(this);
    on('entity:killed', (p) => this._onKilled(p));
    on('run:ended', () => this._clear());
  },

  _clear() {
    this._jawId = null;
    this._snaps = 0;
    this._rearmAt = -Infinity;
  },

  _onKilled(p) {
    const s = this.state;
    if (!s || !p || p.id == null) return;
    if (this._jawId != null) return; // one jaw per arena
    const dead = s.entities && s.entities.get(p.id);
    const entity = dead || p.entity || null;
    if (!entity || !isIronMaw(entity)) return;
    if (typeof this.helpers?.spawnEntity !== 'function') return;
    const pos = (dead && dead.pos) || (entity && entity.pos) || p.pos;
    if (!pos || !Number.isFinite(pos.x)) return;
    const jaw = this.helpers.spawnEntity({
      type: 'prop', mass: PL68_TUNING.jawMass, radius: PL68_TUNING.jawRadius,
      pos: { x: pos.x, z: pos.z }, vel: { x: 0, z: 0 },
      collides: true,
      data: {
        pl68IronMawJaw: true, jawArmed: true, tetherable: true, masslineTetherable: true,
        hazard: true, nonHostile: true, scanLabel: 'IRON MAW JAW',
      },
    });
    if (jaw && jaw.id != null) {
      this._jawId = jaw.id;
      this._snaps = 0;
      this._rearmAt = -Infinity;
    }
  },

  update(dt, state) {
    if (!state || this._jawId == null) return;
    const jaw = state.entities && state.entities.get(this._jawId);
    if (!jaw || jaw.alive === false || !jaw.pos || !jaw.data?.pl68IronMawJaw) { this._clear(); return; }
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    if (!(jaw.data && jaw.data.jawArmed)) return;
    if (now < this._rearmAt) return;
    const list = Array.isArray(state.entityList) ? state.entityList : [];
    for (const e of list) {
      if (!e || e === jaw || e.alive === false || !e.pos || !e.vel) continue;
      if (e.id === state.playerId) continue;
      const speed = Math.hypot(e.vel.x || 0, e.vel.z || 0);
      if (speed < PL68_TUNING.snapMinSpeedWuS) continue;
      const hostile = e.type === 'ship' && (e.team === 1 || e.team === 2); // Swarm enemies are team 1
      const thrownMass = (e.type === 'asteroid' || e.type === 'rock' || e.type === 'debris'
        || e.type === 'chunk' || e.type === 'wreck')
        && e.data && ((e.data.thrownByPlayerUntil || 0) >= now - 4 || (e.data.energisedUntil || 0) >= now);
      if (!hostile && !thrownMass) continue;
      if (Math.hypot(e.pos.x - jaw.pos.x, e.pos.z - jaw.pos.z) > PL68_TUNING.snapRadiusWu) continue;
      this._snap(state, jaw, e, now);
      break;
    }
  },

  _snap(state, jaw, target, now) {
    this._snaps += 1;
    this._rearmAt = now + PL68_TUNING.rearmS;
    if (target.data) target.data.stunUntil = Math.max(Number(target.data.stunUntil) || 0, now + PL68_TUNING.stunS);
    let damaged = false;
    if (typeof this.helpers?.routeCombatDamage === 'function') {
      try {
        const packet = scalarHitToDamagePacket({
          damage: PL68_TUNING.snapDamage,
          damageType: 'kinetic',
          pos: target.pos || jaw.pos,
          source: { kind: 'plants:pl68:jaw', entityId: jaw.id },
        });
        packet.flags = { ignoreFriendlyFire: true, allowAnyTarget: true };
        const result = this.helpers.routeCombatDamage({
          attackerId: jaw.id,
          targetId: target.id,
          packet,
          origin: { kind: 'collision', id: jaw.id, cause: 'plants:pl68:jaw' },
        });
        damaged = result !== false && result?.ok !== false;
      } catch (_) { damaged = false; }
    }
    if (!damaged && this.bus) {
      // Fallback: a hull-impact event the ordinary damage routing can pick up — plus the
      // physical slam either way.
      this.bus.emit('combat:hullImpact', {
        targetId: target.id, amount: PL68_TUNING.snapDamage, cause: 'plants:pl68:jaw', t: now,
      });
    }
    if (target.vel && Number.isFinite(target.vel.x)) {
      target.vel.x *= 0.2;
      target.vel.z *= 0.2;
    }
    this.bus.emit(PL68_SNAPPED_EVENT, {
      jawId: jaw.id, targetId: target.id, snap: this._snaps, t: now,
    });
    this.bus.emit('audio:cue', { id: 'confirm', position: jaw.pos, gain: 0.8, rate: 0.6 });
    this.bus.emit('presentation:vfxCue', { id: 'plants.pl68.jawSnap', lane: 'plants',
      pos: { x: jaw.pos.x, z: jaw.pos.z }, color: '#ffb35c', particles: 8, lights: 1, magnitude: 2 });
    this.bus.emit('audio:sfx', { id: 'iron_jaw_snap' });
    if (this._snaps >= PL68_TUNING.maxSnaps && jaw.data) {
      jaw.data.jawArmed = false; // springs spent — the jaw stays as dead weight, still throwable
    }
  },

  destroy() {
    lifecycle.unsubscribe(this);
    this.state = null;
    this.bus = null;
    this._clear();
  },
};
