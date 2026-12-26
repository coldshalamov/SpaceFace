// PL-75 The snagged tender — a Charon pruning tender caught in the growth it was pruning.
// Pull gently and both come through. Yank and you free it the ugly way.

import { laneEncounter, laneSite, actor, movingActor, drift, playerAttached } from '../plantLane.js';
import { keep } from '../plantSupport.js';

export const PL75_GENTLE_EVENT = 'plants:pl75:freedGently';
export const PL75_TORN_EVENT = 'plants:pl75:torn';

export const PL75_TUNING = Object.freeze({
  plId: 'pl75',
  ...laneSite('sector_charon_expanse', -760, 780, 560),
  freeSeparationWu: 75,
  gentleMaxSpeedWuS: 42,
  hardYankSpeedWuS: 65,
  rewardCr: 650,
});

const T = PL75_TUNING;
const receipt = 'plantsPl75Freed';

export const pl75SnaggedTender = laneEncounter({
  name: 'plants75', site: T, receipt,
  bind(on, state) {
    const tenderHit = (scene, p) => scene.tender && (p.targetId ?? p.entityId) === scene.tender.id
      && actor(state, scene.tender)?.data?.pl75Tender;
    const crushing = p => p.crushing === true || p.rating === 'crushing';
    on('tether:releaseRated', (scene, p) => {
      if (!tenderHit(scene, p)) return;
      const speed = Math.max(Math.abs(Number(p.playerSpeed) || 0), Math.abs(Number(p.tangentialSpeed) || 0),
        Math.abs(Number(p.speed) || 0), Math.abs(Number(p.releaseSpeed) || 0));
      if (speed > T.hardYankSpeedWuS || p.classification === 'razor' || crushing(p)) scene.hardYank = true;
    });
    on('tether:whipImpact', (scene, p) => {
      if (crushing(p) && tenderHit(scene, p)) scene.hardYank = true;
    });
  },
  actors() {
    return {
      tender: {
        type: 'ship', team: 0, mass: 60, radius: 9,
        pos: { ...T.anchor }, vel: { x: 0, z: 0 },
        data: { pl75Tender: true, tetherable: true, nonHostile: true, scanLabel: 'SNAGGED TENDER', snagged: true },
      },
    };
  },

  step(scene, state, player, dt, now) {
    if (scene.resolved) return;

    const tender = movingActor(state, scene.tender);
    if (!tender?.data.pl75Tender) return;

    // The snag grips: only a latched Line moves it at all, and gently unless helped.
    const latched = playerAttached(state, tender);
    if (latched) {
      const dx = player.pos.x - tender.pos.x;
      const dz = player.pos.z - tender.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      // The player tows: the tender creeps after them while snagged.
      const playerSpeed = Math.hypot(player.vel?.x || 0, player.vel?.z || 0);
      const creep = Math.min(playerSpeed * 0.5, 30);
      tender.vel.x = (dx / d) * creep;
      tender.vel.z = (dz / d) * creep;
      if (playerSpeed > T.hardYankSpeedWuS) scene.hardYank = true;
    } else {
      tender.vel.x *= 0.9;
      tender.vel.z *= 0.9;
    }
    drift(tender, dt);

    const separation = Math.hypot(tender.pos.x - T.anchor.x, tender.pos.z - T.anchor.z);
    if (separation >= T.freeSeparationWu) {
      scene.resolved = keep(this, receipt);
      tender.data.snagged = false;
      const speed = Math.hypot(tender.vel.x, tender.vel.z);
      const playerSpeed = Math.hypot(player.vel?.x || 0, player.vel?.z || 0);
      const gentle = !scene.hardYank && speed <= T.gentleMaxSpeedWuS && playerSpeed <= T.gentleMaxSpeedWuS;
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
});
