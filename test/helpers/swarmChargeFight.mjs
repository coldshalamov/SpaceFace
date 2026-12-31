// Round 6 at the stock Hornet checkpoint. Catch the loose rock, circle the
// wrecks and let the next Bruiser cross the swing. Only normal inputs.
// node --import=./scripts/test-kit/register.mjs test/helpers/swarmChargeFight.mjs
import assert from 'node:assert/strict';
import { haulStrengthNow, readHaul, readHaulStamp, thrownHaulBrokeWith } from '../../src/combat/haulState.js';
import { swarmKillClass } from '../../src/systems/survivalRewards.js';
import { openingFlight } from './swarmOpeningFlight.mjs';
import { waspSweep } from './swarmWaspSweep.mjs';

const kind = 'bruiser_brawler';
const bruiser = e => e?.data?.lootTableId === kind;

// Let go only with a close, approaching target in the line of travel.
// Nothing changes its heading on release. The room can still turn it.
function crossing(core, target) {
  const dx = target.pos.x - core.pos.x, dz = target.pos.z - core.pos.z;
  const vx = core.vel.x - target.vel.x, vz = core.vel.z - target.vel.z;
  const speed = Math.hypot(vx, vz) || 1;
  const time = (dx * vx + dz * vz) / (speed * speed);
  return Math.hypot(dx, dz) < 180 && time > 0 && time < 1.35
    && Math.abs(dx * vz - dz * vx) / speed < 32 && Math.round(Math.hypot(core.vel.x, core.vel.z)) > 55;
}

async function play() {
  const h = await openingFlight({ production: true, seed: 73311, wave: 6 });
  const { state, pilot, bus, step, close } = h;
  const sweep = waspSweep(h, { x: 96, z: -48 });
  const result = { shots: 0, kills: 0, room: 0, loads: [], hits: [], rewards: [], bonuses: [] };
  const start = state.tick, time = () => state.tick - start;
  const body = id => state.entities.get(id);
  const range = e => Math.hypot(e.pos.x - pilot.pos.x, e.pos.z - pilot.pos.z);
  const wrecks = new Map();
  let core, aboard;
  try {
    bus.on('combat:fire', e => { if (e.ownerId === pilot.id) result.shots++; });
    bus.on('wreck:settled', e => {
      if (e.victimKind !== kind) return;
      for (const id of e.pieceIds) {
        const wreck = body(id);
        if (wreck) wrecks.set(wreck, wreck.occupantGeneration);
      }
    });
    bus.on('haul:grew', e => {
      const wreck = body(e.memberId), stamp = readHaulStamp(wreck);
      if (stamp?.victimKind === kind) result.loads.push({ tick: time(), original: stamp.mass,
        piece: Math.round(wreck.mass), from: stamp.victimId, count: e.count });
    });
    bus.on('haul:launched', e => {
      const load = readHaul(state, body(e.coreId));
      result.release = { tick: time(), count: load.count, speed: Math.round(e.speed),
        coreMass: load.coreMass, livingMass: load.livingMass, strength: haulStrengthNow(state, load) };
    });
    bus.on('physics:impact', e => {
      if (!core) return;
      const id = e.aId === core.id ? e.bId : e.bId === core.id ? e.aId : null;
      const foe = body(id);
      if (bruiser(foe) && (aboard || result.release)) result.hits.push({ tick: time(), id,
        held: !result.release, closing: Math.round(e.preSolveClosingSpeed), hull: Math.round(foe.hull) });
    });
    bus.on('entity:killed', e => {
      const foe = body(e.id);
      if (!bruiser(foe) || !thrownHaulBrokeWith(state, foe, kind)) return;
      result.break = { tick: time(), id: e.id, byPilot: e.killerId === pilot.id,
        byRock: e.impactorId === core.id, cause: swarmKillClass(e, foe, state) };
    });
    bus.on('combat:rewardPaid', e => {
      if (e.playerId === pilot.id && bruiser(body(e.victimId))) {
        result.rewards.push({ tick: time(), id: e.victimId, xp: e.xp, credits: e.credits });
      }
    });
    bus.on('run:awarded', e => {
      if (e.reason === 'kill') {
        result.kills++;
        if (e.roomPay > 1) result.room++;
      }
      if (e.reason === 'swarm:flourish') result.bonuses.push({ line: e.causePhrase, credits: e.credits });
    });
    bus.on('swarm:roundFacts', e => {
      result.bowled = e.facts.module.bowledBruiser;
      result.by = e.facts.killOrder.filter(k => k.loot === kind && k.cls === 'room').map(k => k.by);
    });

    while (time() < 3000 && state.run.phase === 'active' && pilot.alive) {
      const foes = state.entityList.filter(e => e.alive && e.type === 'ship' && e.data?.runCohort === 'survival')
        .sort((a, b) => range(a) - range(b));
      const next = foes.find(bruiser);
      core ??= body(state.player.tether?.targetId);
      aboard = state.haul?.ships.some(row => readHaulStamp(body(row.id))?.victimKind === kind);
      let center, letGo = false;
      if (aboard && next && !result.release) {
        center = { x: next.pos.x + 90, z: next.pos.z + 35 };
        if (crossing(core, next)) {
          result.heldStrength = haulStrengthNow(state, readHaul(state, core));
          letGo = true;
        }
      } else if (!aboard) {
        for (const [w, gen] of wrecks) {
          if (!w.alive || w.occupantGeneration !== gen || readHaulStamp(w)?.victimKind !== kind) continue;
          center = { x: w.pos.x + w.vel.x * 0.45, z: w.pos.z + w.vel.z * 0.45 };
          break;
        }
      }
      sweep({ target: foes[0], fire: true, center, letGo });
      step();
    }
    return { ...result, ticks: time(), phase: state.run.phase, hull: Math.round(pilot.hull) };
  } finally { close(); }
}

const result = await play();
console.log(JSON.stringify(result));
const { release, heldStrength, hits } = result;
assert.equal(result.phase, 'cleanup');
assert.ok(result.hull > 0 && result.shots > 0);
assert.ok(hits.some(h => h.held && h.closing > 90 && h.hull > 0), 'a hard held hit leaves the Bruiser alive');
assert.ok(result.loads.some(w => w.piece < 150 && w.original === 150));
assert.ok(heldStrength < 150 && release.strength >= 150 && release.livingMass === 150);
assert.ok(result.break?.byPilot && result.break.byRock && result.break.cause === 'room');
assert.ok(hits.some(h => !h.held && h.tick === result.break.tick && h.id === result.break.id && h.closing >= 45));
assert.equal(result.rewards.filter(r => r.tick === result.break.tick && r.id === result.break.id && r.xp > 0).length, 1);
assert.ok(result.bowled && result.by.includes('rock'));
assert.equal(result.bonuses.length, 1);
assert.ok(result.bonuses[0].credits > 0);
