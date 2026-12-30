// PL-41 The gate racer — first to the next beacon, ropes allowed. Win it, lose it, or win it
// for them on a technicality.

import { laneEncounter, laneSite, movingActor, playerAttached, playerThrew } from '../plantLane.js';
import { keep } from '../plantSupport.js';
import { cruise } from '../plantMotion.js';

export const PL41_CHALLENGED_EVENT = 'plants:pl41:challenged';
export const PL41_PLAYER_WON_EVENT = 'plants:pl41:playerWon';
export const PL41_RACER_WON_EVENT = 'plants:pl41:racerWon';
export const PL41_SLUNG_EVENT = 'plants:pl41:slungIntoBeacon';

export const PL41_TUNING = Object.freeze({
  plId: 'pl41',
  ...laneSite('sector_dione_lane', -820, -720, 600),
  challengeRangeWu: 300,
  legLengthWu: 700,
  racerSpeedWuS: 92,
  beaconRangeWu: 60,
  slungRangeWu: 110,
  rewardCr: 600,
});

const T = PL41_TUNING;
const beacon = { x: T.anchor.x + T.legLengthWu, z: T.anchor.z };
export const pl41GateRacer = laneEncounter({
  name: 'plants41', site: T,
  actors() {
    return {
      racer: {
        type: 'ship', team: 0, mass: 30, radius: 7,
        pos: { ...T.anchor }, vel: { x: 0, z: 0 },
        data: { pl41Racer: true, nonHostile: true, scanLabel: 'EAGER RACER' },
      },
    };
  },

  step(scene, state, player, dt, now) {
    if (scene.decided) return;
    const racer = movingActor(state, scene.racer);
    if (!racer) return;

    if (!scene.racing) {
      if (Math.hypot(player.pos.x - racer.pos.x, player.pos.z - racer.pos.z) <= T.challengeRangeWu) {
        scene.racing = true;
        if (this.bus) {
          this.bus.emit(PL41_CHALLENGED_EVENT, { t: now });
          this.bus.emit('toast', { text: 'First to the next beacon. Ropes allowed.', kind: 'info', ttl: 3.2 });
        }
      }
      return;
    }

    // It flies the leg itself, unless a Line has hold of it or has flung it.
    if (!playerAttached(state, racer) && !playerThrew(state, racer, now)) cruise(racer, T.racerSpeedWuS, 0);

    // The technicality: slung into the beacon on the player's Line.
    const distance = Math.hypot(racer.pos.x - beacon.x, racer.pos.z - beacon.z);
    if (distance <= T.slungRangeWu && playerThrew(state, racer, now)) {
      scene.decided = true;
      if (this.bus) {
        this.bus.emit(PL41_SLUNG_EVENT, { racerId: racer.id, t: now });
        this.bus.emit('toast', { text: 'Technically they hit the beacon first.', kind: 'info', ttl: 3.4 });
      }
      return;
    }

    const racerThere = distance <= T.beaconRangeWu;
    const playerThere = Math.hypot(player.pos.x - beacon.x, player.pos.z - beacon.z) <= T.beaconRangeWu;
    if (playerThere && !racerThere) {
      scene.decided = keep(this);
      if (this.bus) {
        this.bus.emit(PL41_PLAYER_WON_EVENT, { t: now });
        this.bus.emit('economy:grantCredits', { amount: T.rewardCr, reason: 'pl41_race_won', label: 'BEACON RACE' });
      }
    } else if (racerThere && !playerThere) {
      scene.decided = true;
      if (this.bus) this.bus.emit(PL41_RACER_WON_EVENT, { t: now });
    }
  },
});
