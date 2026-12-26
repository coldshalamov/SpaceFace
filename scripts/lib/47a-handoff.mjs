// Endurance fixture for the post-graduation encounter. Its pilot uses the
// same overhead left stick as the opening tape. Neither the pilot nor the
// spindle is repositioned after launch.
import { placeEntity, resolveScenarioEntity, stage47aHandoffActors } from '../../src/sim/runtime/simScenarioDriver.js';
import { findSwarmLocalSeat } from '../../src/systems/swarmSafety.js';
import { readCombatTrace } from '../../src/combat/trace.js';

export function create47aEncounter(h, targetId, metrics, eventTrace) {
  const { state, bus } = h;
  const actor = id => resolveScenarioEntity(state, id);
  const player = () => state.entities.get(state.playerId);
  const station = state.entityList.find(e => e.type === 'station' && e.data?.stationId === 'station_helios');
  const start = { ...player().pos };
  // Head just inside the sanctuary, leaving room to coast before the station.
  const cover = { x: start.x + (station.pos.x - start.x) / 4, z: start.z + (station.pos.z - start.z) / 4 };
  // B0 is the protected tutorial. This encounter starts after the first
  // contract, still requiring the spindle, demand, refusal and no-fire wait.
  state.story.beatIndex = 1;
  let staged = false;
  bus.on('scenario:safeOpeningDemand', () => bus.emit('scenario:scavengerResponse', { choice: 'refuse' }));
  let stick;
  let opening;
  return {
    get opening() { return opening; },
    steer(tick, input) {
      if (state.simTime < 18) return input;
      // The scripted line actions are complete. Keep their actual receipts
      // before later combat rolls the bounded trace over or a load resets it.
      opening ??= {
        records: eventTrace.snapshot(),
        combatTrace: readCombatTrace(state.combat, { actorId: state.playerId }),
      };
      if (stick && tick % 12) return stick;
      const handoff = targetId && state.scenario?.enteredBeatIds?.includes('recovery_tug');
      const target = handoff ? actor(targetId)?.pos : metrics.hostileCombatFire ? cover : start;
      const body = handoff ? actor('evidence_spindle_47a') : player();
      if (!target || !body?.alive) throw new Error('47-A tow lost its pilot, payload or destination');
      const velocity = player().vel;
      const dx = target.x - body.pos.x;
      const dz = target.z - body.pos.z;
      const distance = Math.hypot(dx, dz);
      const speed = Math.hypot(velocity.x, velocity.z);
      const brake = speed > 12 && (speed * 3 > distance || dx * velocity.x + dz * velocity.z < 0);
      // Leave enough input above the gamepad dead zone to start the tow.
      // A hard burn through the braking turn exceeds the line's break load.
      const power = brake || distance < (handoff ? 80 : 32) ? 0 : Math.min(.35, .17 + distance / 1200);
      const scale = power / (distance || 1);
      stick = { ...input, moveX: dx * scale, moveZ: dz * scale, brake };
      return stick;
    },
    stage() {
      const guard = !staged && actor('scavenger_harasser');
      if (guard?.data?._liveColdStartActivated && guard.team === 1) {
        // A lone gunner makes the first pass. The rest of the wing
        // screens the tug and contests the line. The standoff doctrine
        // still has to announce, aim and fire after the refusal window.
        guard.data.ai.squadId = '47a_scavenger_vanguard';
        const p = player().pos;
        const range = guard.data.weapons[0].range;
        const away = Math.atan2(p.z - station.pos.z, p.x - station.pos.x);
        const seat = findSwarmLocalSeat(state, {
          x: p.x + Math.cos(away) * range * .8, z: p.z + Math.sin(away) * range * .8,
        }, guard.radius, { reach: range * .15 });
        if (!seat) throw new Error('47-A scavenger approach is obstructed');
        placeEntity(guard, seat.x, seat.z, Math.atan2(p.z - seat.z, p.x - seat.x));
        guard.flags = { ...guard.flags, noInterp: true };
        guard.physicsSleeping = false;
        staged = true;
      }
      if (state.scenario?.enteredBeatIds?.includes('recovery_tug')) {
        stage47aHandoffActors(state, actor('official_recovery_tug'), state.simTime, null, true);
      }
    },
  };
}
