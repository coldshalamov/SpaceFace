// A staged combat comparison. The pilot, rack, volleys and their contacts run in the simulation.
// node --import=./scripts/test-kit/register.mjs test/helpers/swarmPicket.mjs
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { preloadBattleCore } from '../../src/core/battle/battleCore.js';
import { flightKeyDownDescriptor } from '../../src/core/inputCapture.js';
import { SWARM_SHOVE_CARD_ID } from '../../src/data/swarmRanks.js';
import { createTacticalAISystem } from '../../src/systems/tacticalAI.js';
import { aiPorts } from '../../src/systems/aiPorts.js';
import { applyFlightKeyEvent } from '../../src/systems/input.js';
import { countermeasures } from '../../src/systems/countermeasures.js';
import { fields } from '../../src/systems/fields.js';
import { spawnBudget } from '../../src/systems/spawnBudget.js';
import { survivalRewards, swarmKillClass } from '../../src/systems/survivalRewards.js';
import { createRoundLedger } from '../../src/systems/swarmRoundLedger.js';
import { createSwarmCardTricks } from '../../src/systems/swarmCardTricks.js';
import { materializeWaveBatch } from '../../src/systems/waveMaterialization.js';
import { fight } from './swarmGunFight.mjs';

export async function room(t, { x = 120, z = 0, light = false, ranked = false } = {}) {
  await preloadBattleCore();
  let tricks;
  const cards = {
    name: 'tricks',
    init(ctx) { tricks = createSwarmCardTricks(ctx); tricks.init(); },
    update() { tricks.update(); },
    destroy() { tricks.destroy(); },
  };
  const h = await fight(t, { seed: 42, cards: 0, light, nodes: ranked ? [SWARM_SHOVE_CARD_ID] : [],
    systems: [spawnBudget, createTacticalAISystem(), aiPorts, cards, fields, countermeasures, survivalRewards] });
  const { sim, fire } = h;
  const { state, bus } = sim;
  state.run.wave = 12;
  state.run.arenaId = 'helios_core';
  fire(1, -500, 0); // An actual attack ends the opening protection.
  const receipt = materializeWaveBatch(sim, { seed: 42, wave: 12, swarm: true, ownerId: 'survival-wave:12',
    arenaId: state.run.arenaId, enemyId: 'picket', gateGroup: 'front', level: 4, count: 1,
    role: 'elite', positions: [{ x, z }] });
  assert.equal(receipt.admitted, 1);
  const rack = state.entities.get(receipt.spawnedIds[0]);
  rack.rot = Math.atan2(-z, -x);
  const launches = [], cues = [], damage = [], turns = [], stops = [], kills = [], awards = [], returns = [];
  const ledger = createRoundLedger({ wave: 12, arenaId: state.run.arenaId, budget: 1, turnOn: 'half' });
  bus.on('ai:telegraph', e => { if (e.entityId === rack.id) cues.push({ tick: state.tick, kind: e.kind }); });
  bus.on('combat:damage', e => damage.push({ tick: state.tick, source: e.attackerId, victim: e.targetId,
    hull: e.hullDamage, armor: e.armorDamage, shield: e.shieldDamage }));
  bus.on('combat:fire', e => {
    if (e.ownerId !== rack.id) return;
    const p = state.entityIndex.projectiles.at(-1);
    const dx = p.pos.x - rack.pos.x, dz = p.pos.z - rack.pos.z;
    launches.push({ tick: state.tick, id: p.id, life: p.occupantGeneration, speed: Math.hypot(p.vel.x, p.vel.z),
      lane: Math.cos(rack.rot) * dz - Math.sin(rack.rot) * dx, distance: Math.hypot(p.pos.x, p.pos.z),
      kind: p.data.kind, damage: p.data.damage, splash: p.data.splashDmg, max: p.data.projSpeed, turn: p.data.turnRate });
  });
  bus.on('seeker:turned', e => turns.push({ ...e, tick: state.tick }));
  bus.on('seeker:intercepted', e => stops.push({ ...e, tick: state.tick }));
  bus.on('entity:killed', e => {
    if (rack.id !== e.id) return;
    kills.push(e.killerId);
    ledger.onKilled(e, rack, swarmKillClass(e, rack, state), state);
  });
  bus.on('run:awarded', e => { if (e.reason === 'kill') awards.push(e); });
  bus.on('swarm:returnToSender', e => { returns.push(e); ledger.onReturnToSender(e); });
  const incoming = () => {
    for (let i = 0; i < 420 && !launches.length; i++) sim.step();
    assert.equal(launches.length, 1);
    return state.entities.get(launches[0].id);
  };
  return { ...h, rack, launches, cues, damage, incoming, turns, stops, awards, kills, returns, facts: ledger.facts };
}

export function press(sim, code, x, z) {
  const host = sim.registry.get('input');
  host.ingestLaneDomEvent({ type: 'cursorProjection', x, z, active: true });
  host.ingestLaneDomEvent(flightKeyDownDescriptor(sim.state, { code }, () => ({ x, z, active: true })));
  applyFlightKeyEvent(host, { code, pressed: false });
  sim.step();
}

// Same first attack and wind-up in every 120 WU room. Delays count simulation
// ticks since the first launch. The weakened rack is a separate scoring control.
export function answerPicket(h, play) {
  const { sim, fire, rack } = h;
  const p = h.incoming();
  const inputs = [];
  const key = (code, target) => {
    inputs.push({ tick: sim.state.tick, code });
    press(sim, code, target.pos.x, target.pos.z);
  };
  switch (play) {
    case 'watch': break;
    case 'miss':
    case 'shoot':
    case 'shoot and roll': {
      sim.runTicks(9);
      const dz = play === 'miss' ? 24 : 0;
      const tick = sim.state.tick;
      const [shot] = fire(1, p.pos.x, p.pos.z + dz);
      inputs.push({ tick, code: 'pulse', offsetZ: dz, firedAt: shot.tick });
      sim.runTicks(14);
      if (play === 'shoot and roll') key('Space', rack);
      break;
    }
    case 'roll':
    case 'late roll':
      sim.runTicks(play === 'roll' ? 29 : 40);
      key('Space', p);
      break;
    case 'shove':
    case 'shove wounded':
      sim.runTicks(18);
      if (play === 'shove wounded') rack.hull = 5;
      key('Digit2', p);
      break;
    default: throw new Error('Unknown Picket play ' + play);
  }
  return { p, inputs };
}

export const picketPlays = ['watch', 'miss', 'shoot', 'shoot and roll', 'roll', 'late roll', 'shove', 'shove wounded'];

export async function observePicket(play) {
  const after = [];
  try {
    const x = play === 'watch' ? 360 : 120;
    const h = await room({ after: fn => after.push(fn) }, { x });
    const { sim, rack, ship, cues, launches, turns, stops, damage, awards, hits } = h;
    const { inputs } = answerPicket(h, play);
    const first = launches[0].tick;
    sim.runTicks(first + (play === 'watch' ? 420 : 105) - sim.state.tick);
    assert.ok(cues.length && cues[0].tick < first, 'first launch needs a readable warning');
    const impacts = id => damage.filter(d => d.victim === id)
      .map(({ tick, hull, armor, shield }) => ({ tick, hull, armor, shield }));
    const projectileDamageAtRack = hits.filter(hit => hit.id === rack.id).map(hit => hit.damage);
    return {
      play, seed: 42, wave: 12, hz: 60,
      setup: { staged: 'Isolated Kestrel vs one level 4 Picket facing the pilot. Opening pulse fired away.',
        rackStartWU: x, cards: 0, ...(play === 'shove wounded' && { rackHullSetBeforeShove: 5 }) },
      inputs, cueTicks: cues.map(c => c.tick), warningTicks: first - cues[0].tick,
      launches: launches.map(({ tick, distance, lane, id, life }) => {
        const same = e => e.missileId === id && e.missileGeneration === life;
        return { tick, distanceWU: Math.round(distance * 10) / 10, cellOffsetWU: Math.round(lane * 10) / 10,
          turnedAt: turns.find(same)?.tick, interceptedAt: stops.find(same)?.tick };
      }),
      interceptTicks: stops.map(e => e.tick), turnTicks: turns.map(e => e.tick),
      pilotImpacts: impacts(ship.id), rackImpacts: impacts(rack.id), projectileDamageAtRack,
      awards: awards.map(({ xp, roomPay, causePhrase }) => ({ xp, roomPay, cause: causePhrase })),
      endTick: sim.state.tick,
    };
  } finally {
    for (const dispose of after.reverse()) dispose();
  }
}

if (!process.env.NODE_TEST_CONTEXT && process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const names = process.argv.slice(2);
  for (const play of names.length ? names : picketPlays) console.log(JSON.stringify(await observePicket(play)));
}
