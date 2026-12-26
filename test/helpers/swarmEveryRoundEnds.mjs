// Every one of the thirty rounds can be ended, in every room, by a pilot who only shoots.
//
// The real runtime plays each round's own cast. The pilot flies at the nearest ship that still
// counts and lands a starter ship's lightest shot on whatever is in gun range with nothing solid
// between. A ship that never comes into range, or that no shot can hurt, leaves the round open, and
// the failure names it and where it was.
//
// A plain run plays each round once, moving round the rooms, and plays the rounds that hold ships
// back (bosses, the freight) in all three. ROUNDS=4,12 plays those in every room, ROUNDS=all plays all
// ninety across swarm-every-round-ends-*.test.mjs. Timed rounds end regardless of who is left.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';

import { scalarHitToDamagePacket } from '../../src/combat/damage.js';
import { foundryHallEnclosed, foundryHallRoute } from '../../src/data/foundryHall.js';
import { activeFoundryHall } from '../../src/systems/foundryHallRuntime.js';
import { noteSwarmPilotAction } from '../../src/systems/swarmSafety.js';
import { bootFoundrySwarm, DT, steer } from './foundryHallRuntime.mjs';

const ROOMS = [['helios_core', 'ship_kestrel'], ['lagrange_crucible', 'ship_wasp'], ['cryo_drift', 'ship_mule']];
const IN_EVERY_ROOM = new Set([5, 10, 12, 15, 20, 25, 27, 30]);
const GUN_RANGE_WU = 320;
const LIGHTEST_SHOT = 10;
const SHOTS_A_TICK = 4;
const CAP_S = 150;
const ASKED = process.env.ROUNDS;

// A finished round's whole world is garbage; the machine is too small to keep a dozen of them.
setFlagsFromString('--expose-gc');
const collect = runInNewContext('gc');

const between = {};
function shootable(hall, player, entity) {
  if (Math.hypot(entity.pos.x - player.pos.x, entity.pos.z - player.pos.z) > GUN_RANGE_WU) return false;
  return !hall || (foundryHallEnclosed(hall, entity.pos.x, entity.pos.z)
    && !foundryHallRoute(hall, player.pos.x, player.pos.z, entity.pos.x, entity.pos.z, between));
}

async function playRound(arenaId, hullId, wave) {
  const { runtime, state, bus, player } = await bootFoundrySwarm({ arenaId, hullId, startWave: wave });
  try {
    const owner = runtime.getSystem('survivalWave');
    const { routeCombatDamage } = runtime.getHelpers();
    let cleared = false;
    bus.on('run:waveCleared', () => { cleared = true; });
    const seen = new Map();
    for (let tick = 0; tick < CAP_S * 60 && !cleared; tick++) {
      if (owner._swarm && !owner._swarm.killTarget) return null;
      noteSwarmPilotAction(state);
      player.hull = player.hullMax;
      player.flags.invuln = true;
      const hall = activeFoundryHall(state);
      let target = null, near = null, targetAt = Infinity, nearAt = Infinity;
      for (const { entity } of owner._cohort.values()) {
        if (!entity || entity.alive === false) continue;
        const at = Math.hypot(entity.pos.x - player.pos.x, entity.pos.z - player.pos.z);
        if (!seen.has(entity)) seen.set(entity, { reached: false, hurt: false });
        if (at < nearAt) { near = entity; nearAt = at; }
        if (at < targetAt && shootable(hall, player, entity)) { target = entity; targetAt = at; }
      }
      const way = near && hall && foundryHallRoute(hall, player.pos.x, player.pos.z, near.pos.x, near.pos.z, between)
        ? between : near?.pos;
      const closing = !target && !!way;
      steer(state, player, closing ? way.x - player.pos.x : 1, closing ? way.z - player.pos.z : 0);
      if (!closing) state.input.moveX = state.input.moveZ = 0;
      state.input.brake = state.input.actions.brake = !closing;
      for (let shot = 0; target && shot < SHOTS_A_TICK && target.alive; shot++) {
        const row = seen.get(target);
        row.reached = true;
        const hit = routeCombatDamage({ attackerId: player.id, targetId: target.id, origin: { kind: 'weapon' },
          packet: scalarHitToDamagePacket({ damage: LIGHTEST_SHOT, damageType: 'energy',
            // Round four's Bruiser is plated at the bow; a pilot shoots it as it goes past.
            approach: { x: Math.cos(target.rot), z: Math.sin(target.rot) } }) });
        if (!(hit?.totalApplied > 0)) break;
        row.hurt = true;
      }
      runtime.step(DT);
    }
    if (cleared) return null;
    const left = [...owner._cohort.values()].map(({ entity }) => entity).filter((e) => e && e.alive !== false);
    return `${owner._resolved} of ${owner._plannedBodies} down, ${owner._pendingBodies()} still owed; left: ${left.map((e) => {
      const row = seen.get(e);
      return `${e.data.lootTableId} at ${Math.round(e.pos.x)},${Math.round(e.pos.z)} (pilot ${Math.round(player.pos.x)},${
        Math.round(player.pos.z)}) ${row?.hurt ? 'hurt' : row?.reached ? 'in range but never hurt' : 'never in range'}, ${
        e.data.ai?.activity?.reason}`;
    }).join('; ') || 'nobody'}`;
  } finally {
    runtime.dispose();
  }
}

// Each arena gets its own test file so CI can run the same 46 cases across shards.
export function checkSwarmRounds(arenaId) {
  const room = ROOMS.findIndex(([id]) => id === arenaId);
  assert.notEqual(room, -1, 'unknown Swarm arena ' + arenaId);
  const [, hullId] = ROOMS[room];
  for (let wave = 1; wave <= 30; wave++) {
    const due = ASKED ? ASKED === 'all' || ASKED.split(',').includes(String(wave))
      : IN_EVERY_ROOM.has(wave) || wave % ROOMS.length === room;
    if (!due) continue;
    test(`round ${wave} ends in ${arenaId}, on ${hullId}'s guns alone`, async () => {
      const why = await playRound(arenaId, hullId, wave);
      collect();
      assert.equal(why, null, why || undefined);
    });
  }
}
