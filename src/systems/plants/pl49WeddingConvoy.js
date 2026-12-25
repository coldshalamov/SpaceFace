// PL-49 The wedding convoy — three ships linked by ribbon lines in Helios, far off the beaten
// corridor. Slip clean under the ribbons and they flash gold for you. Boost through them and
// every horn in the convoy tells the sector. Lazy-spawn ONLY inside the activation radius —
// the 47-A replay never comes near.

export const PL49_UNDER_EVENT = 'plants:pl49:flewUnder';
export const PL49_BROKEN_EVENT = 'plants:pl49:ribbonBroken';

export const PL49_TUNING = Object.freeze({
  plId: 'pl49',
  anchor: { x: 1580, z: -1360 },
  activationRadiusWu: 560,
  shipSpacingWu: 80,
  ribbonGapRangeWu: 90,
  cleanSpeedWuS: 25,
  boostSpeedWuS: 60,
});

export const pl49WeddingConvoy = {
  modes: ['flight'],
  sectors: Object.freeze(['sector_helios_prime']),
  name: 'plants49',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._shipIds = [];
    this._resolved = false;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== 'sector_helios_prime') return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos || !player.vel) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL49_TUNING;

    if (!this._spawned) {
      if (Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      for (let i = 0; i < 3; i++) {
        const ship = this.helpers.spawnEntity({
          type: 'ship', team: 0, mass: 60, radius: 10,
          pos: { x: T.anchor.x, z: T.anchor.z - T.shipSpacingWu + i * T.shipSpacingWu },
          vel: { x: 16, z: 0 },
          data: {
            pl49WeddingShip: true, convoyIndex: i, nonHostile: true,
            scanLabel: 'WEDDING CONVOY', ribbonIntact: true,
          },
        });
        if (ship && ship.id != null) this._shipIds.push(ship.id);
      }
      return;
    }
    if (this._resolved) return;

    const ships = this._shipIds.map((id) => state.entities.get(id)).filter((s) => s && s.alive !== false);
    if (ships.length < 3) return;
    for (const ship of ships) {
      if (!ship.pos || !ship.vel) continue;
      ship.pos.x += ship.vel.x * dt;
      ship.pos.z += ship.vel.z * dt;
    }

    // The ribbon line runs down the convoy's flank — the gap is the midpoint of the line.
    const midZ = (ships[0].pos.z + ships[2].pos.z) / 2;
    const lineX = (ships[0].pos.x + ships[1].pos.x + ships[2].pos.x) / 3;
    const distToGap = Math.hypot(player.pos.x - lineX, player.pos.z - midZ);
    const playerSpeed = Math.hypot(player.vel.x || 0, player.vel.z || 0);

    if (distToGap <= T.ribbonGapRangeWu) {
      if (playerSpeed >= T.boostSpeedWuS) {
        this._resolved = true;
        for (const ship of ships) if (ship.data) ship.data.ribbonIntact = false;
        if (this.bus) {
          this.bus.emit(PL49_BROKEN_EVENT, { t: now });
          this.bus.emit('audio:sfx', { id: 'horn_chorus' });
          this.bus.emit('toast', { text: 'You snapped the wedding ribbon. Every horn in the convoy blares.', kind: 'warn', ttl: 3.8 });
        }
      } else if (playerSpeed <= T.cleanSpeedWuS) {
        this._resolved = true;
        if (this.bus) {
          this.bus.emit(PL49_UNDER_EVENT, { t: now });
          this.bus.emit('presentation:vfxCue', { id: 'plants.pl49.ribbonGold', lane: 'plants',
            pos: { x: lineX, z: midZ }, color: '#ffcc44', particles: 10, lights: 2, magnitude: 3 });
          this.bus.emit('toast', { text: 'Wedding convoy flashes gold — clean pass under the ribbons.', kind: 'good', ttl: 3.8 });
        }
      }
    }
  },

  destroy() {
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._shipIds = [];
    this._resolved = false;
  },
};
