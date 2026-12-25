// OVH-14 (05_ADVENTURE.md §6) — The Tumbler Prototype Vault Heist, Sedna Dark.
// A derelict prototype vault bolted shut by two physical clamps, patrolled by two sentries.
// Ghost it cold and the sentries never wake; snap a clamp loud and they do. Pull both
// clamps off with the Massline and the vault unseals, ejecting the tetherable Tumbler
// prototype. Recovering it grants wpn_tumbler_m through the one canonical ships:grantModule
// seam, Static talks about it on Lane Nine, and the next town notices you.
//
// Standalone plant discipline: deterministic on state.simTime, zero Math.random, zero wall
// clock, zero Three.js/DOM, bounded state, single-writer credits/events, no job required.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const TUMBLER_CLAIMED_EVENT = 'tumblerVault:claimed';

export const TUMBLER_VAULT_TUNING = Object.freeze({
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: 1280, z: -1160 }, 'sector_sedna_dark')),
  sector: 'sector_sedna_dark',
  activationRadiusWu: 680,
  clampOffsetWu: 32,
  clampFreeSeparationWu: 70,
  sentryOrbitWu: 180,
  sentryAlertRadiusWu: 260,
  stealthMaxSpeedWuS: 18,
  prototypeCollectWu: 70,
  prototypeClearWu: 220,
});

function clampPos(anchor, index) {
  return index === 0
    ? { x: anchor.x - TUMBLER_VAULT_TUNING.clampOffsetWu, z: anchor.z }
    : { x: anchor.x + TUMBLER_VAULT_TUNING.clampOffsetWu, z: anchor.z };
}

function playerStealthy(state, player) {
  const speed = Math.hypot(player.vel ? player.vel.x || 0 : 0, player.vel ? player.vel.z || 0 : 0);
  if (speed <= TUMBLER_VAULT_TUNING.stealthMaxSpeedWuS) return true;
  if (state.massline2 && state.massline2.cloak && state.massline2.cloak.active === true) return true;
  if (player.data && player.data.cloaked === true) return true;
  return false;
}

export const tumblerVaultHeistPlant = {
  modes: ['flight'],
  sectors: Object.freeze([TUMBLER_VAULT_TUNING.sector]),
  name: 'tumblerVaultHeist',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._vaultId = null;
    this._clampIds = [];
    this._sentryIds = [];
    this._prototypeId = null;
    this._clampsPulled = 0;
    this._unsealed = false;
    this._alerted = false;
    this._claimed = false;
    this._townWired = false;
    this._unsubs = [];
    const on = (ev, fn) => {
      if (!this.bus || typeof this.bus.on !== 'function') return;
      this._unsubs.push(this.bus.on(ev, fn));
    };
    on('tether:releaseRated', (p) => this._onClampBurst(p && p.targetId));
    on('tether:whipImpact', (p) => this._onClampBurst(p && p.targetId));
    on('dock:docked', () => this._onDocked());
  },

  _onClampBurst(targetId) {
    if (this._unsealed || targetId == null) return;
    const index = this._clampIds.findIndex((id) => String(id) === String(targetId));
    if (index >= 0) this._pullClamp(index, 'burst');
  },

  _onDocked() {
    const world = this.state && this.state.world;
    if (!world || world.tumblerVaultClaimed !== true || world.tumblerTownNoticed === true) return;
    world.tumblerTownNoticed = true;
    if (this.bus) {
      this.bus.emit('tumblerVault:townNoticed', { t: Number(this.state.simTime) || 0 });
      this.bus.emit('toast', {
        text: 'Dockhands crowd the berth — word of the Sedna Tumbler got here ahead of you.',
        kind: 'info', ttl: 4.2,
      });
    }
  },

  _pullClamp(index, how) {
    const world = this.state.world;
    const key = `_clampPulled${index}`;
    if (world[key] === true) return;
    world[key] = true;
    this._clampsPulled += 1;
    const clamp = this._clampIds[index] != null && this.state.entities.get(this._clampIds[index]);
    if (clamp && clamp.data) {
      clamp.data.bolted = false;
      clamp.data.tumblerVaultClampFree = true;
    }
    if (this.bus) {
      this.bus.emit('tumblerVault:clampPulled', { clampIndex: index, how, count: this._clampsPulled, t: Number(this.state.simTime) || 0 });
      if (clamp && clamp.pos) {
        this.bus.emit('presentation:vfxCue', { id: 'plants.tumbler.clampSnap', lane: 'plants',
          pos: { x: clamp.pos.x, z: clamp.pos.z }, color: '#cfe8ff', particles: 8, lights: 1, magnitude: 1 });
      }
      this.bus.emit('audio:sfx', { id: 'clamp_snap' });
    }
    // Snapping a clamp without stealth wakes the sentries.
    const player = this.state.entities.get(this.state.playerId);
    if (!this._alerted && player && !playerStealthy(this.state, player)) this._alertSentries();
    if (this._clampsPulled >= 2 && !this._unsealed) this._unseal();
  },

  _alertSentries() {
    if (this._alerted) return;
    this._alerted = true;
    for (const id of this._sentryIds) {
      const sentry = this.state.entities.get(id);
      if (sentry && sentry.data) sentry.data.alerted = true;
    }
    if (this.bus) {
      this.bus.emit('tumblerVault:sentriesAlerted', { t: Number(this.state.simTime) || 0 });
      this.bus.emit('toast', { text: 'Vault sentries wake — clamps going hot!', kind: 'warn', ttl: 3.4 });
    }
  },

  _unseal() {
    this._unsealed = true;
    if (this.bus) {
      this.bus.emit('tumblerVault:unsealed', { t: Number(this.state.simTime) || 0 });
      this.bus.emit('toast', { text: 'Prototype vault unseals — the Tumbler ejects free!', kind: 'good', ttl: 3.6 });
    }
    if (typeof this.helpers?.spawnEntity !== 'function') return;
    const T = TUMBLER_VAULT_TUNING;
    const proto = this.helpers.spawnEntity({
      type: 'prop', mass: 40, radius: 8,
      pos: { x: T.anchor.x, z: T.anchor.z - 20 }, vel: { x: 0, z: -12 },
      data: { tumblerPrototype: true, tetherable: true, nonHostile: true, scanLabel: 'TUMBLER PROTOTYPE' },
    });
    if (proto && proto.id != null) this._prototypeId = proto.id;
  },

  _claim(state, how) {
    const world = state.world;
    if (world.tumblerVaultClaimed === true) return;
    world.tumblerVaultClaimed = true;
    this._claimed = true;
    if (this.bus) {
      this.bus.emit('ships:grantModule', {
        defId: 'wpn_tumbler_m',
        reason: 'tumbler_vault_heist',
        provenance: { label: 'Tumbler — cracked out of the Sedna prototype vault', source: 'tumbler_vault_heist' },
      });
      this.bus.emit(TUMBLER_CLAIMED_EVENT, { how, t: Number(state.simTime) || 0 });
      this.bus.emit('toast', { text: 'Tumbler prototype recovered — ready to fit at any Shipyard.', kind: 'good', ttl: 4.0 });
    }
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== TUMBLER_VAULT_TUNING.sector) return;
    const world = state.world;
    if (world.tumblerVaultClaimed === true && this._claimed) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = TUMBLER_VAULT_TUNING;

    if (!this._spawned) {
      if (world.tumblerVaultClaimed === true) return;
      if (Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const vault = this.helpers.spawnEntity({
        type: 'prop', mass: 600, radius: 24,
        pos: { ...T.anchor }, vel: { x: 0, z: 0 },
        data: { tumblerVault: true, nonHostile: true, scanLabel: 'PROTOTYPE VAULT', sealed: true },
      });
      if (vault && vault.id != null) this._vaultId = vault.id;
      for (let i = 0; i < 2; i += 1) {
        const clamp = this.helpers.spawnEntity({
          type: 'prop', mass: 160, radius: 10,
          pos: clampPos(T.anchor, i), vel: { x: 0, z: 0 },
          data: {
            tumblerVaultClamp: true, clampIndex: i, tetherable: true, nonHostile: true,
            scanLabel: 'VAULT CLAMP', bolted: true,
          },
        });
        if (clamp && clamp.id != null) this._clampIds[i] = clamp.id;
        const angle = i === 0 ? 0.9 : -0.9;
        const sentry = this.helpers.spawnEntity({
          type: 'ship', team: 2, mass: 90, radius: 10,
          pos: { x: T.anchor.x + Math.cos(angle) * T.sentryOrbitWu, z: T.anchor.z + Math.sin(angle) * T.sentryOrbitWu },
          vel: { x: 0, z: 0 },
          data: { tumblerVaultSentry: true, scanLabel: 'VAULT SENTRY', patrolAngle: angle, alerted: false },
        });
        if (sentry && sentry.id != null) this._sentryIds[i] = sentry.id;
      }
      return;
    }

    // Calm patrol: sentries circle the vault deterministically until alerted.
    for (let i = 0; i < this._sentryIds.length; i += 1) {
      const sentry = this._sentryIds[i] != null && state.entities.get(this._sentryIds[i]);
      if (!sentry || sentry.alive === false || !sentry.pos || !sentry.vel) continue;
      const data = sentry.data || {};
      if (data.alerted === true) continue;
      const angle = (Number(data.patrolAngle) || 0) + dt * 0.22;
      data.patrolAngle = angle;
      const tx = T.anchor.x + Math.cos(angle) * T.sentryOrbitWu;
      const tz = T.anchor.z + Math.sin(angle) * T.sentryOrbitWu;
      sentry.vel.x = (tx - sentry.pos.x) * 0.8;
      sentry.vel.z = (tz - sentry.pos.z) * 0.8;
      sentry.pos.x += sentry.vel.x * dt;
      sentry.pos.z += sentry.vel.z * dt;
    }

    // Loud approach wakes them: fast inside the alert radius without cloak.
    if (!this._alerted) {
      const dVault = Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z);
      if (dVault <= T.sentryAlertRadiusWu && !playerStealthy(state, player)) this._alertSentries();
    }

    if (this._unsealed) {
      // Claim once: fly within 70 of the prototype, or tow it 220 clear of the vault.
      const proto = this._prototypeId != null && state.entities.get(this._prototypeId);
      if (proto && proto.alive !== false && proto.pos) {
        const dPlayer = Math.hypot(player.pos.x - proto.pos.x, player.pos.z - proto.pos.z);
        const dVault = Math.hypot(proto.pos.x - T.anchor.x, proto.pos.z - T.anchor.z);
        if (dPlayer <= T.prototypeCollectWu) this._claim(state, 'collect');
        else if (dVault >= T.prototypeClearWu) this._claim(state, 'tow');
      }
      return;
    }

    // Clamp yaw: a latched clamp dragged 70+ off the vault anchor breaks free.
    for (let i = 0; i < this._clampIds.length; i += 1) {
      const key = `_clampPulled${i}`;
      if (world[key] === true) continue;
      const clamp = this._clampIds[i] != null && state.entities.get(this._clampIds[i]);
      if (!clamp || clamp.alive === false || !clamp.pos) continue;
      const latched = state.combat && state.combat.attachments && state.combat.attachments.byId
        && Object.values(state.combat.attachments.byId).some((att) => att
          && String(att.targetId) === String(clamp.id) && String(att.ownerId) === String(state.playerId));
      if (!latched) continue;
      // The player tows: the clamp creeps after them while still bolted (the vault holds).
      const dx = player.pos.x - clamp.pos.x;
      const dz = player.pos.z - clamp.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      if (!clamp.vel) clamp.vel = { x: 0, z: 0 };
      clamp.vel.x = (dx / d) * 20;
      clamp.vel.z = (dz / d) * 20;
      clamp.pos.x += clamp.vel.x * dt;
      clamp.pos.z += clamp.vel.z * dt;
      const separation = Math.hypot(clamp.pos.x - T.anchor.x, clamp.pos.z - T.anchor.z);
      if (separation >= T.clampFreeSeparationWu) this._pullClamp(i, 'yank');
    }
  },

  destroy() {
    if (Array.isArray(this._unsubs)) {
      for (const off of this._unsubs) { try { if (typeof off === 'function') off(); } catch (_) {} }
    }
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this.helpers = null;
    this._spawned = false;
    this._vaultId = null;
    this._clampIds = [];
    this._sentryIds = [];
    this._prototypeId = null;
    this._clampsPulled = 0;
    this._unsealed = false;
    this._alerted = false;
    this._claimed = false;
  },
};
