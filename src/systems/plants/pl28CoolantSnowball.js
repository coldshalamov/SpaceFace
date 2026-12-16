// PL-28 The coolant snowball fight — two Vesta coolant-crew skiffs on break, pelting each other
// with frozen lumps on a rhythm. Catch one and throw it back and you are in the fight. They aim
// at you now.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL28_JOINED_EVENT = 'plants:pl28:joinedFight';

export const PL28_TUNING = Object.freeze({
  plId: 'pl28',
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: -620, z: 740 }, 'sector_vesta_forge')),
  activationRadiusWu: 560,
  skiffSpacingWu: 130,
  tossRhythmS: 4,
  lumpSpeedWuS: 55,
  lumpMaxAge: 8,
  hitRangeWu: 40,
});

// The one sector this scene plays in: update()'s opening guard and the runtime's sector
// activation list both read it.
const PL28_SECTOR = 'sector_vesta_forge';

export const pl28CoolantSnowball = {
  modes: ['flight'],
  sectors: Object.freeze([PL28_SECTOR]),
  name: 'plants28',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._skiffIds = [];
    this._lumpIds = [];
    this._nextTossAt = 0;
    this._tosserIndex = 0;
    this._targetingPlayer = false;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== PL28_SECTOR) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL28_TUNING;

    if (!this._spawned) {
      if (Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      for (let i = 0; i < 2; i++) {
        const skiff = this.helpers.spawnEntity({
          type: 'ship', team: 0, mass: 22, radius: 6,
          pos: { x: T.anchor.x + (i === 0 ? -T.skiffSpacingWu / 2 : T.skiffSpacingWu / 2), z: T.anchor.z },
          vel: { x: 0, z: 0 },
          data: { pl28CoolantCrew: true, nonHostile: true, scanLabel: 'COOLANT CREW' },
        });
        if (skiff && skiff.id != null) this._skiffIds.push(skiff.id);
      }
      this._nextTossAt = now + T.tossRhythmS;
      return;
    }

    const skiffs = this._skiffIds.map((id) => state.entities.get(id)).filter((k) => k && k.alive !== false);
    if (skiffs.length < 2) return;

    // The toss rhythm: a lump arcs from one skiff at the other — or at the player, once you're in.
    if (now >= this._nextTossAt && typeof this.helpers?.spawnEntity === 'function') {
      this._nextTossAt = now + T.tossRhythmS;
      const tosser = skiffs[this._tosserIndex % skiffs.length];
      this._tosserIndex++;
      const target = this._targetingPlayer ? player : skiffs[this._tosserIndex % skiffs.length];
      if (tosser.pos && target.pos) {
        const dx = target.pos.x - tosser.pos.x;
        const dz = target.pos.z - tosser.pos.z;
        const d = Math.hypot(dx, dz) || 1;
        const lump = this.helpers.spawnEntity({
          type: 'debris', mass: 5, radius: 3, collides: true,
          pos: { x: tosser.pos.x, z: tosser.pos.z },
          vel: { x: (dx / d) * T.lumpSpeedWuS, z: (dz / d) * T.lumpSpeedWuS },
          data: { pl28Lump: true, tetherable: true, nonHostile: true, bornAt: now, pl28thrownByPlayer: false },
        });
        if (lump && lump.id != null) this._lumpIds.push(lump.id);
      }
    }

    // Lumps fly, age out, and — if the player sends one back — change the game.
    for (const id of [...this._lumpIds]) {
      const lump = state.entities.get(id);
      if (!lump || lump.alive === false) { this._lumpIds.splice(this._lumpIds.indexOf(id), 1); continue; }
      if (!lump.pos || !lump.vel) continue;
      lump.pos.x += lump.vel.x * dt;
      lump.pos.z += lump.vel.z * dt;
      if (now - (Number(lump.data && lump.data.bornAt) || 0) > T.lumpMaxAge) {
        lump.alive = false;
        this._lumpIds.splice(this._lumpIds.indexOf(id), 1);
        continue;
      }
      // Player-attributed return: canonical throw attribution or a lump flying fast near the player.
      if (!this._targetingPlayer) {
        const thrownByPlayer = lump.data && (lump.data.pl28thrownByPlayer === true
          || (Number(lump.data.thrownByPlayerUntil) > now)
          || (lump.data.lastThrowerId != null && String(lump.data.lastThrowerId) === String(state.playerId)));
        if (thrownByPlayer) {
          const lumpSpeed = Math.hypot(lump.vel.x || 0, lump.vel.z || 0);
          for (const skiff of skiffs) {
            if (!skiff.pos) continue;
            if (lumpSpeed >= 20 && Math.hypot(lump.pos.x - skiff.pos.x, lump.pos.z - skiff.pos.z) <= T.hitRangeWu) {
              this._targetingPlayer = true;
              lump.alive = false;
              if (this.bus) {
                this.bus.emit(PL28_JOINED_EVENT, { t: now });
                this.bus.emit('toast', { text: "Coolant crew grins — you're in the fight now.", kind: 'good', ttl: 3.4 });
              }
              break;
            }
          }
        }
      }
    }
  },

  destroy() {
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._skiffIds = [];
    this._lumpIds = [];
    this._targetingPlayer = false;
  },
};
