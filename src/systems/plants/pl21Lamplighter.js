// PL-21 The lamplighter — Helios crescent. A skiff goes lamp to lamp along the crescent arc,
// lighting each, and stalls at the last high dark one it cannot reach. Fly up to the dark lamp
// yourself and it lights. Lazy-spawns ONLY inside the activation radius — the 47-A replay path
// never comes near, so zero spawns and zero RNG draws off-route.

import * as lifecycle from '../plantLifecycle.js';

export const PL21_LAMP_LIT_EVENT = 'plants:pl21:lampLit';
export const PL21_DARK_REACHED_EVENT = 'plants:pl21:darkLampReached';
export const PL21_DARK_LIT_EVENT = 'plants:pl21:darkLampLit';

export const PL21_TUNING = Object.freeze({
  plId: 'pl21',
  anchor: { x: -1520, z: 1180 },
  activationRadiusWu: 620,
  lampCount: 5,
  lampSpacingWu: 110,
  darkLampOffset: { x: 40, z: -420 },
  darkLampRangeWu: 90,
  litIntervalS: 6,
});

export const pl21Lamplighter = {
  modes: ['flight'],
  sectors: Object.freeze(['sector_helios_prime']),
  name: 'plants21',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._skiffId = null;
    this._lampIds = [];
    this._darkLampId = null;
    this._litIndex = 0;
    this._nextLitAt = 0;
    this._stalled = false;
    this._unsubs = [];
    // A new or loaded game recycles ids: the ones held here would name other bodies.
    const forget = () => {
      this._spawned = false;
      this._skiffId = null;
      this._lampIds = [];
      this._darkLampId = null;
      this._litIndex = 0;
      this._nextLitAt = 0;
      this._stalled = false;
    };
    for (const event of ['game:new', 'game:newGame', 'save:loaded']) lifecycle.listenIfPresent(this)(event, forget);
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== 'sector_helios_prime') return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL21_TUNING;
    const playerDistAnchor = Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z);

    // Lazy spawn: nothing exists, nothing is decided, until the player actually comes near.
    if (!this._spawned) {
      if (playerDistAnchor > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const skiff = this.helpers.spawnEntity({
        type: 'ship', team: 0, mass: 26, radius: 7,
        pos: { x: T.anchor.x, z: T.anchor.z }, vel: { x: 0, z: 0 },
        data: { pl21Lamplighter: true, nonHostile: true, scanLabel: 'LAMPLIGHTER' },
      });
      if (skiff && skiff.id != null) this._skiffId = skiff.id;
      for (let i = 0; i < T.lampCount; i++) {
        const lamp = this.helpers.spawnEntity({
          type: 'prop', mass: 0, radius: 5, collides: false,
          pos: { x: T.anchor.x + 60 + i * T.lampSpacingWu, z: T.anchor.z - i * 30 },
          vel: { x: 0, z: 0 },
          data: { pl21Lamp: true, lampIndex: i, lit: false, nonHostile: true },
        });
        if (lamp && lamp.id != null) this._lampIds.push(lamp.id);
      }
      const dark = this.helpers.spawnEntity({
        type: 'prop', mass: 0, radius: 5, collides: false,
        pos: { x: T.anchor.x + T.darkLampOffset.x, z: T.anchor.z + T.darkLampOffset.z },
        vel: { x: 0, z: 0 },
        data: { pl21DarkLamp: true, lit: false, nonHostile: true, scanLabel: 'DARK LAMP' },
      });
      if (dark && dark.id != null) this._darkLampId = dark.id;
      this._nextLitAt = now + T.litIntervalS;
      return;
    }

    const skiff = this._skiffId != null && state.entities.get(this._skiffId);
    if (!skiff || skiff.alive === false) return;

    // Lamp to lamp on the rhythm; the skiff hops to each one as it lights.
    if (!this._stalled && now >= this._nextLitAt && this._litIndex < this._lampIds.length) {
      const lamp = state.entities.get(this._lampIds[this._litIndex]);
      if (lamp && lamp.alive !== false && lamp.data) {
        lamp.data.lit = true;
        skiff.pos.x = lamp.pos.x; skiff.pos.z = lamp.pos.z;
        if (this.bus) this.bus.emit(PL21_LAMP_LIT_EVENT, { lampIndex: this._litIndex, t: now });
        this._litIndex++;
        this._nextLitAt = now + T.litIntervalS;
      }
    }

    // The last one is too high. It hovers beneath and stalls.
    const darkLamp = this._darkLampId != null && state.entities.get(this._darkLampId);
    if (!this._stalled && this._litIndex >= this._lampIds.length && darkLamp && darkLamp.pos) {
      this._stalled = true;
      skiff.pos.x = darkLamp.pos.x; skiff.pos.z = darkLamp.pos.z + 60;
      if (skiff.vel) { skiff.vel.x = 0; skiff.vel.z = 0; }
      if (this.bus) this.bus.emit(PL21_DARK_REACHED_EVENT, { skiffId: skiff.id, t: now });
    }

    // The player reaches the dark one.
    if (this._stalled && darkLamp && darkLamp.alive !== false && darkLamp.pos && darkLamp.data && !darkLamp.data.lit) {
      if (Math.hypot(player.pos.x - darkLamp.pos.x, player.pos.z - darkLamp.pos.z) <= T.darkLampRangeWu) {
        darkLamp.data.lit = true;
        darkLamp.data.lampsFlashing = true;
        darkLamp.data.lampFlashUntil = now + 2;
        if (this.bus) {
          this.bus.emit(PL21_DARK_LIT_EVENT, { t: now });
          this.bus.emit('presentation:vfxCue', {
            id: 'plants.pl21.lampLit',
            lane: 'plants',
            pos: { x: darkLamp.pos.x, z: darkLamp.pos.z },
            particles: 10,
            lights: 1,
            magnitude: 1.2,
          });
          this.bus.emit('toast', { text: 'Last crescent lamp lit.', kind: 'good', ttl: 3.2 });
        }
      }
    }
  },

  destroy() {
    lifecycle.unsubscribe(this);
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._skiffId = null;
    this._lampIds = [];
    this._darkLampId = null;
    this._litIndex = 0;
    this._stalled = false;
  },
};
