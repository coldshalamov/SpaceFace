// PL-42 Tolliver's tow — Tolliver hauling a ship whose pilot is still in the seat and not quiet
// about it. Help the tower, help the towed, or stay out of it.

import { laneEncounter, laneSite, actor, movingActor, holdCourse } from '../plantLane.js';
import { keep } from '../plantSupport.js';
import { cruise } from '../plantMotion.js';

export const PL42_TOLLIVER_EVENT = 'plants:pl42:helpedTolliver';
export const PL42_PILOT_EVENT = 'plants:pl42:helpedPilot';

export const PL42_TUNING = Object.freeze({
  crawlSpeedWuS: 8.4,
  plId: 'pl42',
  ...laneSite('sector_charon_expanse', 840, -760, 620),
  dockDir: { x: 1, z: 0 },
  helpPushDistanceWu: 200,
  freeDistanceWu: 180,
  rewardCr: 550,
  complainIntervalS: 9,
});

const T = PL42_TUNING;
export const pl42TolliverTow = laneEncounter({
  name: 'plants42', site: T,
  bind(on, state) {
    const cut = (scene, p) => {
      const towed = actor(state, scene.towed);
      if (!towed?.data?.pl42TowedShip) return;
      const tower = scene.tolliver;
      const matches = id => id === towed.id || (tower && id === tower.id
        && (!state.entities.has(id) || actor(state, tower)?.data?.pl42Tolliver));
      if (matches(p.targetId) || matches(p.ownerId) || matches(p.actorId)) towed.data.towLineIntact = false;
    };
    on('tether:cut', cut);
    on('tether:broken', cut);
  },
  actors() {
    return {
      tolliver: {
        type: 'ship', team: 0, mass: 110, radius: 13,
        pos: { ...T.anchor }, vel: { x: T.crawlSpeedWuS, z: 0 },
        data: { pl42Tolliver: true, nonHostile: true, scanLabel: 'TOLLIVER' },
      },
      towed: {
        type: 'ship', team: 0, mass: 70, radius: 10,
        pos: { x: T.anchor.x - 46, z: T.anchor.z + 10 }, vel: { x: T.crawlSpeedWuS, z: 0 },
        data: { pl42TowedShip: true, nonHostile: true, scanLabel: 'TOWED SHIP', towLineIntact: true },
      },
    };
  },

  enter(scene, now) {
    const towed = actor(this.state, scene.towed);
    if (towed?.pos) scene.startPos = { x: towed.pos.x, z: towed.pos.z };
    scene.nextComplainAt = now + 3;
  },

  step(scene, state, player, dt, now) {
    if (scene.resolved) return;

    const towed = movingActor(state, scene.towed);
    if (!towed?.data.pl42TowedShip || !scene.startPos) return;

    // The pilot, on open radio, periodically.
    if (now >= scene.nextComplainAt) {
      scene.nextComplainAt = now + T.complainIntervalS;
      if (this.bus) this.bus.emit('toast', { text: 'Still in the seat here, Tolliver!', kind: 'info', ttl: 2.8 });
    }

    // The tow crawls dockward while the line holds.
    const tolliver = movingActor(state, scene.tolliver);
    if (tolliver) holdCourse(state, tolliver, T.crawlSpeedWuS, 0, now);
    // Tolliver's line sets only the dockward speed, so a shove or a second line still moves it aside.
    if (towed.data.towLineIntact !== false) cruise(towed, Math.max(T.crawlSpeedWuS, towed.vel.x), towed.vel.z);

    const lateral = Math.abs(towed.pos.z - scene.startPos.z);
    const playerNear = Math.hypot(player.pos.x - towed.pos.x, player.pos.z - towed.pos.z) <= 160;
    if (playerNear && lateral >= T.freeDistanceWu) {
      scene.resolved = keep(this);
      if (this.bus) {
        this.bus.emit(PL42_PILOT_EVENT, { towedId: towed.id, t: now });
        this.bus.emit('economy:grantCredits', { amount: T.rewardCr, reason: 'pl42_freed_pilot', label: 'GRATEFUL PILOT' });
        this.bus.emit('toast', { text: "Pilot breaks free: 'Owe you one!'", kind: 'good', ttl: 3.2 });
      }
      return;
    }

    // Helped Tolliver: ship pushed well dockward of where the tow started.
    if (playerNear && towed.pos.x - scene.startPos.x >= T.helpPushDistanceWu) {
      scene.resolved = keep(this);
      if (this.bus) {
        this.bus.emit(PL42_TOLLIVER_EVENT, { towedId: towed.id, t: now });
        this.bus.emit('economy:grantCredits', { amount: T.rewardCr, reason: 'pl42_helped_tolliver', label: 'TOLLIVER' });
        this.bus.emit('toast', { text: 'Tolliver flashes a grateful lamp.', kind: 'good', ttl: 3.0 });
      }
    }
  },
});
