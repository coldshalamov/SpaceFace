// PL-22 The Slipway kids — three tiny skiffs race the 600 WU Slipway sprint in Helios. Beat their
// line and they fall in on your wing for a minute. Lose and the whole crescent hears about it
// on the band (Static PL-211). Lazy-spawns ONLY inside the activation radius — zero spawns and
// zero RNG draws on the 47-A replay path.

export const PL22_PLAYER_WON_EVENT = 'plants:pl22:playerWon';
export const PL22_KID_WON_EVENT = 'plants:pl22:kidWon';
export const PL211_RADIO_EVENT = 'plants:pl211:kidWonRace';

export const PL22_TUNING = Object.freeze({
  plId: 'pl22',
  anchor: { x: 1480, z: 1240 },
  activationRadiusWu: 620,
  sprintLengthWu: 600,
  joinRangeWu: 160,
  kidSpeedWuS: 88,
  escortDurationS: 60,
  settleRangeWu: 420,
});

export const pl22SlipwayKids = {
  modes: ['flight'],
  sectors: Object.freeze(['sector_helios_prime']),
  name: 'plants22',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._kidIds = [];
    this._racing = false;
    this._raceStartAt = 0;
    this._decided = false;
    this._escortUntil = -Infinity;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== 'sector_helios_prime') return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos || !player.vel) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL22_TUNING;
    const finishX = T.anchor.x + T.sprintLengthWu;

    if (!this._spawned) {
      if (Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      for (let i = 0; i < 3; i++) {
        const kid = this.helpers.spawnEntity({
          type: 'ship', team: 0, mass: 14, radius: 5,
          pos: { x: T.anchor.x, z: T.anchor.z - 24 + i * 24 }, vel: { x: 0, z: 0 },
          data: { pl22Kid: true, kidIndex: i, nonHostile: true, scanLabel: 'SLIPWAY KID' },
        });
        if (kid && kid.id != null) this._kidIds.push(kid.id);
      }
      return;
    }

    const kids = this._kidIds.map((id) => state.entities.get(id)).filter((k) => k && k.alive !== false);
    if (!kids.length) return;

    // Escort: the winner's minute on the player's wing.
    if (now < this._escortUntil) {
      for (let i = 0; i < kids.length; i++) {
        const kid = kids[i];
        if (!kid.pos || !kid.vel) continue;
        const tx = player.pos.x - 30 - i * 14;
        const tz = player.pos.z + (i - 1) * 26;
        kid.vel.x += Math.max(-90 * dt, Math.min(90 * dt, (tx - kid.pos.x) * 1.6 * dt * 10));
        kid.vel.z += Math.max(-90 * dt, Math.min(90 * dt, (tz - kid.pos.z) * 1.6 * dt * 10));
        kid.pos.x += kid.vel.x * dt;
        kid.pos.z += kid.vel.z * dt;
      }
      return;
    }

    // Joining the line: player at the start, slow, while the kids hold.
    if (!this._racing && !this._decided) {
      const playerSpeed = Math.hypot(player.vel.x || 0, player.vel.z || 0);
      const atLine = Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) <= T.joinRangeWu;
      if (atLine && playerSpeed <= 30) {
        this._racing = true;
        this._raceStartAt = now;
        for (const kid of kids) if (kid.vel) kid.vel.x = T.kidSpeedWuS;
      }
      return;
    }

    if (!this._racing || this._decided) return;

    // Kids run the sprint.
    let firstKidAcross = null;
    for (const kid of kids) {
      if (!kid.pos || !kid.vel) continue;
      kid.pos.x += kid.vel.x * dt;
      kid.pos.z += kid.vel.z * dt;
      if (firstKidAcross == null && kid.pos.x >= finishX) firstKidAcross = kid;
    }

    const playerAcross = player.pos.x >= finishX && player.pos.z >= T.anchor.z - 200 && player.pos.z <= T.anchor.z + 200;

    if (playerAcross && firstKidAcross == null) {
      this._decided = true;
      this._racing = false;
      this._escortUntil = now + T.escortDurationS;
      if (this.bus) {
        this.bus.emit(PL22_PLAYER_WON_EVENT, { t: now, raceS: now - this._raceStartAt });
        this.bus.emit('toast', { text: 'The Slipway kids fall in on your wing.', kind: 'good', ttl: 3.6 });
      }
    } else if (firstKidAcross != null && !playerAcross) {
      this._decided = true;
      this._racing = false;
      if (this.bus) {
        this.bus.emit(PL22_KID_WON_EVENT, { kidId: firstKidAcross.id, t: now });
        this.bus.emit(PL211_RADIO_EVENT, { kidId: firstKidAcross.id, t: now });
      }
    } else if (playerAcross && firstKidAcross != null) {
      // Same tick: the kid's nose decides it honestly — player must cross strictly first.
      this._decided = true;
      this._racing = false;
      if (this.bus) {
        this.bus.emit(PL22_KID_WON_EVENT, { kidId: firstKidAcross.id, t: now });
        this.bus.emit(PL211_RADIO_EVENT, { kidId: firstKidAcross.id, t: now });
      }
    }
  },

  destroy() {
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._kidIds = [];
    this._racing = false;
    this._decided = false;
    this._escortUntil = -Infinity;
  },
};
