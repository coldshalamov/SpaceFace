// PL-75 The snagged tender — a Charon pruning tender caught in the growth it was pruning.
// Pull gently and both come through. Yank and you free it the ugly way.

import * as lifecycle from '../plantLifecycle.js';
import { storyFlags } from '../plantSupport.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL75_GENTLE_EVENT = 'plants:pl75:freedGently';
export const PL75_TORN_EVENT = 'plants:pl75:torn';

export const PL75_TUNING = Object.freeze({
  plId: 'pl75',
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: -760, z: 780 }, 'sector_charon_expanse')),
  activationRadiusWu: 560,
  freeSeparationWu: 75,
  gentleMaxSpeedWuS: 42,
  hardYankSpeedWuS: 65,
  rewardCr: 650,
});

// The one sector this scene plays in: update()'s opening guard and the runtime's sector
// activation list both read it.
const PL75_SECTOR = 'sector_charon_expanse';

export const pl75SnaggedTender = {
  modes: ['flight'],
  sectors: Object.freeze([PL75_SECTOR]),
  name: 'plants75',

  init(ctx) {
    lifecycle.beginEncounter(this, ctx, { nullableBus: true });
    this._spawned = false;
    this._tenderId = null;
    this._resolved = false;
    this._hardYank = false;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = lifecycle.listen(this);
    // A new or loaded world has discarded the tender, so its latches go with it. Whether
    // this pilot was already paid is read from the save (story.flags.plantsPl75Freed).
    const startOver = () => {
      this._spawned = false;
      this._tenderId = null;
      this._resolved = false;
      this._hardYank = false;
    };
    on('game:new', startOver);
    on('game:newGame', startOver);
    on('save:loaded', startOver);
    on('tether:releaseRated', (p) => {
      if (!p || this._tenderId == null) return;
      const targetId = p.targetId != null ? p.targetId : p.entityId;
      if (targetId !== this._tenderId) return;
      // Live release receipts carry playerSpeed / tangentialSpeed and classification ('razor'|'clean'|'good'|'messy').
      const speed = Math.max(
        Math.abs(Number(p.playerSpeed) || 0),
        Math.abs(Number(p.tangentialSpeed) || 0),
        Math.abs(Number(p.speed) || 0),
        Math.abs(Number(p.releaseSpeed) || 0),
      );
      if (speed > PL75_TUNING.hardYankSpeedWuS || p.classification === 'razor'
        || p.crushing === true || p.rating === 'crushing') this._hardYank = true;
    });
    on('tether:whipImpact', (p) => {
      if (!p || this._tenderId == null) return;
      const targetId = p.targetId != null ? p.targetId : p.entityId;
      if (targetId === this._tenderId && (p.crushing === true || p.rating === 'crushing')) this._hardYank = true;
    });
  },

  _flags: storyFlags,

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== PL75_SECTOR) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL75_TUNING;

    if (!this._spawned) {
      if (this._resolved || state.story?.flags?.plantsPl75Freed) return;
      if (Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const tender = this.helpers.spawnEntity({
        type: 'ship', team: 0, mass: 60, radius: 9,
        pos: { ...T.anchor }, vel: { x: 0, z: 0 },
        data: { pl75Tender: true, tetherable: true, nonHostile: true, scanLabel: 'SNAGGED TENDER', snagged: true },
      });
      if (tender && tender.id != null) this._tenderId = tender.id;
      return;
    }
    if (this._resolved) return;

    const tender = this._tenderId != null && state.entities.get(this._tenderId);
    // Entity ids are recycled, so the id counts only while it still names the tender.
    if (!tender || tender.alive === false || !tender.pos || !tender.vel || !tender.data?.pl75Tender) return;

    // The snag grips: only a latched Line moves it at all, and gently unless helped.
    const latched = state.combat && state.combat.attachments && state.combat.attachments.byId
      && Object.values(state.combat.attachments.byId).some((att) => att
        && String(att.targetId) === String(tender.id) && String(att.ownerId) === String(state.playerId));
    if (latched) {
      const dx = player.pos.x - tender.pos.x;
      const dz = player.pos.z - tender.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      // The player tows: the tender creeps after them while snagged.
      const playerSpeed = Math.hypot(player.vel ? player.vel.x || 0 : 0, player.vel ? player.vel.z || 0 : 0);
      const creep = Math.min(playerSpeed * 0.5, 30);
      tender.vel.x = (dx / d) * creep;
      tender.vel.z = (dz / d) * creep;
      if (playerSpeed > T.hardYankSpeedWuS) this._hardYank = true;
    } else {
      tender.vel.x *= 0.9;
      tender.vel.z *= 0.9;
    }
    tender.pos.x += tender.vel.x * dt;
    tender.pos.z += tender.vel.z * dt;

    const separation = Math.hypot(tender.pos.x - T.anchor.x, tender.pos.z - T.anchor.z);
    if (separation >= T.freeSeparationWu) {
      this._resolved = true;
      const flags = this._flags();
      if (flags) flags.plantsPl75Freed = true;
      tender.data.snagged = false;
      const speed = Math.hypot(tender.vel.x, tender.vel.z);
      const playerSpeed = Math.hypot(player.vel ? player.vel.x || 0 : 0, player.vel ? player.vel.z || 0 : 0);
      const gentle = !this._hardYank && speed <= T.gentleMaxSpeedWuS && playerSpeed <= T.gentleMaxSpeedWuS;
      if (gentle) {
        if (this.bus) {
          this.bus.emit(PL75_GENTLE_EVENT, { tenderId: tender.id, t: now });
          this.bus.emit('economy:grantCredits', { amount: T.rewardCr, reason: 'pl75_gentle_free', label: 'PRUNING CREW' });
          this.bus.emit('toast', { text: 'Tender slips free clean — the growth stays intact.', kind: 'good', ttl: 3.4 });
        }
      } else if (this.bus) {
        this.bus.emit(PL75_TORN_EVENT, { tenderId: tender.id, t: now });
        this.bus.emit('toast', { text: "Tender's loose, along with half of what it was pruning.", kind: 'warn', ttl: 3.6 });
      }
    }
  },

  destroy() {
    lifecycle.unsubscribe(this);
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._tenderId = null;
    this._resolved = false;
    this._hardYank = false;
  },
};
