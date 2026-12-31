// The actual Hornet door and worker schedule at the first plated Bruiser.
// node scripts/test-kit/own-tree.mjs -- node --import=./scripts/test-kit/register.mjs test/helpers/swarmBruiserFight.mjs
// Pass any of wait, gun, early, throw for a shorter run. Every play starts
// from the same checkpoint. No pilot or world pose writes.
import assert from 'node:assert/strict';
import { haulStrengthNow, readHaul, readHaulHit } from '../../src/combat/haulState.js';
import { primitiveBlocksSegment } from '../../src/combat/lineOfSight.js';
import { swarmKillClass } from '../../src/systems/survivalRewards.js';
import { openingFlight } from './swarmOpeningFlight.mjs';
import { waspSweep } from './swarmWaspSweep.mjs';

function canLetGo(state, core, foe) {
  const dx = foe.pos.x - core.pos.x, dz = foe.pos.z - core.pos.z;
  const vx = core.vel.x - foe.vel.x, vz = core.vel.z - foe.vel.z;
  const relative = Math.hypot(vx, vz) || 1;
  const travel = (dx * vx + dz * vz) / relative / relative;
  const miss = Math.abs(dx * vz - dz * vx) / relative;
  if (travel <= 0 || travel >= 1.5 || miss >= 30 || Math.hypot(dx, dz) >= 320) return false;
  // An on-course throw into a press column is still a miss.
  const tip = { x: core.pos.x + core.vel.x * travel, z: core.pos.z + core.vel.z * travel };
  return !state.entityList.some(e => {
    if (!e.alive || !e.collides || !e.data?.foundryHallBox) return false;
    const { hx, hz } = e.data.foundryHallBox;
    return primitiveBlocksSegment(core.pos, tip, { kind: 'obb', ...e.pos, rot: 0, hx: hx + 34, hz: hz + 34 });
  });
}

async function fight(play) {
  assert.ok(['gun', 'wait', 'early', 'throw'].includes(play));
  const gun = play === 'gun', wait = play === 'wait';
  const h = await openingFlight({ production: true, wave: 4, seed: 73311 });
  const { state, bus, pilot, step, aimAt, send, close } = h;
  const sweep = waspSweep(h);
  try {
    const start = state.tick, origin = { ...pilot.pos }, time = () => state.tick - start;
    const range = body => Math.hypot(body.pos.x - pilot.pos.x, body.pos.z - pilot.pos.z);
    const speed = body => Math.round(Math.hypot(body.vel.x, body.vel.z));
    const crew = body => body?.alive && body.type === 'ship' && body.data?.runCohort === 'survival';
    const result = { play, kills: 0, shots: 0, room: 0, shield: pilot.shield, nearest: Infinity, impacts: [] };
    let bruiser, active = false, core, lastPosition;
    bus.on('swarm:roundFacts', e => {
      result.ledger = e.facts.killOrder.find(k => k.loot === 'bruiser_brawler')?.cls;
    });
    bus.on('run:awarded', e => {
      if (e.reason === 'swarm:flourish') result.flourish = { line: e.causePhrase, credits: e.credits };
      if (e.reason !== 'kill') return;
      result.kills++;
      if (e.roomPay > 1) result.room++;
    });
    bus.on('combat:rewardPaid', e => {
      if (bruiser && e.victimId === bruiser.id && e.playerId === pilot.id) {
        result.payment = { xp: e.xp, credits: e.credits };
        result.paid = (result.paid ?? 0) + 1;
      }
    });
    bus.on('swarm:stragglerPulled', e => { if (bruiser && e.id === bruiser.id) result.jump = time(); });
    bus.on('combat:fire', e => {
      if (e.ownerId === pilot.id) result.shots++;
      if (bruiser && e.ownerId === bruiser.id) result.counterfire ??= time();
    });
    bus.on('ai:doctrinePhase', e => {
      if (bruiser && e.entityId === bruiser.id) result[e.phase] ??= time();
    });
    bus.on('haul:grew', e => {
      if (e.count === 8) result.full ??= time();
    });
    bus.on('haul:launched', e => {
      result.launch = time();
      result.released = haulStrengthNow(state, readHaul(state, core));
      result.ships = e.count;
      result.speed = Math.round(e.speed);
    });
    bus.on('haul:burst', e => { result.burst = { at: time(), reason: e.reason, struck: e.struck }; });
    bus.on('combat:damage', e => {
      if (!bruiser || e.targetId !== bruiser.id || e.attackerId !== pilot.id
        || e.origin?.kind !== 'weapon' || !e.approach) return;
      const damage = (e.shieldDamage || 0) + (e.hullDamage || 0);
      if (!(damage > 0)) return;
      const front = e.approach.x * Math.cos(bruiser.rot) + e.approach.z * Math.sin(bruiser.rot) < 0;
      const hits = result[front ? 'plate' : 'stern'] ??= { count: 0, max: 0 };
      hits.count++;
      hits.max = Math.max(hits.max, Math.round(damage * 100) / 100);
    });
    bus.on('physics:impact', e => {
      if (!result.launch || !core || result.impacts.length >= 8 || result.burst) return;
      const otherId = e.aId === core.id ? e.bId : e.bId === core.id ? e.aId : null;
      const other = state.entities.get(otherId);
      if (other) result.impacts.push([time(), other.data?.lootTableId || other.type, Math.round(e.preSolveClosingSpeed)]);
    });
    bus.on('entity:killed', e => {
      if (!bruiser || e.id !== bruiser.id) return;
      const contact = readHaulHit(state, e.id, e.generation ?? bruiser.occupantGeneration);
      result.out = { at: time(), cause: swarmKillClass(e, bruiser, state), byPilot: e.killerId === pilot.id,
        byLoad: !!core && contact?.coreId === core.id && contact.coreGen === core.occupantGeneration };
    });
    const limit = gun ? 2650 : 2050;
    for (let i = 0; i < limit && state.run.phase === 'active' && pilot.alive; i++) {
      const foes = state.entityList.filter(crew).sort((a, b) => range(a) - range(b));
      bruiser ??= foes.find(e => e.data.lootTableId === 'bruiser_brawler');
      if (bruiser?.alive) {
        result.entered ??= time();
        if (bruiser.pos.x > origin.x - 280) result.door ??= time();
        if (bruiser.data.foundryGateDone) result.open ??= time();
        result.nearest = Math.min(result.nearest, Math.round(range(bruiser)));
        if (lastPosition) result.maxStep = Math.max(result.maxStep ?? 0,
          Math.round(Math.hypot(bruiser.pos.x - lastPosition.x, bruiser.pos.z - lastPosition.z)));
        lastPosition = { ...bruiser.pos };
      }
      if (gun || wait) {
        const target = gun && bruiser?.alive ? bruiser : foes[0];
        const aim = aimAt(target?.pos ?? { x: pilot.pos.x - 300, z: pilot.pos.z });
        const fire = gun || !bruiser || (!!target && target !== bruiser);
        if (active !== fire) {
          send({ type: fire ? 'mousedown' : 'mouseup', button: 0, cursorWorld: aim });
          active = fire;
        }
      } else {
        core ??= state.entities.get(state.player.tether?.targetId);
        let letGo = false;
        if (bruiser?.alive && core && !result.launch && state.haul?.ships?.length === 8) {
          result.held = haulStrengthNow(state, readHaul(state, core));
          const near = play === 'early' || Math.hypot(bruiser.pos.x - core.pos.x, bruiser.pos.z - core.pos.z) < 165;
          letGo = near && speed(core) > 65 && canLetGo(state, core, bruiser);
        }
        // Start both throws with the same eight. On the second pass, advance
        // the swing past the cargo sled before letting go.
        const chase = play === 'throw' && result.full && !result.launch && bruiser?.alive ? bruiser : null;
        sweep({ target: foes[0], fire: !bruiser, chase, letGo });
      }
      step();
      result.shield = Math.min(result.shield, Math.round(pilot.shield));
      if (result.out && !gun && i > result.out.at + 80) break;
      if (play === 'early' && result.burst && i > result.burst.at + 75) break;
      if (wait && result.breakaway && i > result.breakaway + 25) break;
    }
    if (bruiser?.alive) result.remaining = [Math.round(bruiser.shield), Math.round(bruiser.hull)];
    result.ticks = time();
    result.phase = state.run.phase;
    console.log(JSON.stringify(result));
    return { ...result, alive: pilot.alive, maxShield: pilot.shieldMax };
  } finally { close(); }
}

function verify(result) {
  const { play, alive, maxShield } = result;
  assert.ok(alive && result.entered && result.open < result.door, 'the Bruiser crossed its actual doorway');
  assert.ok(!result.jump && result.maxStep < 5, 'no straggler pull or pose warp');
  if (play === 'wait') {
    assert.equal(result.commit - result.engine_flare, 36);
    assert.ok(result.counterfire >= result.commit && result.counterfire < result.breakaway);
    assert.ok(result.nearest < 150 && result.shield < maxShield && result.remaining);
  } else if (play === 'gun') {
    assert.equal(result.ledger, 'gun');
    assert.equal(result.flourish, undefined);
    assert.ok(result.plate.count && result.stern.count && result.stern.max > result.plate.max * 4);
  } else {
    assert.equal(result.ships, 8);
    assert.ok(result.full < result.launch && result.speed >= 65);
    assert.equal(result.held, 88);
    assert.equal(result.released, 152);
    if (play === 'early') {
      assert.equal(result.impacts[0][1], 'payload', 'the sled is in the way');
      assert.ok(result.remaining && result.burst && !result.paid && !result.flourish);
    } else {
      assert.ok(result.out?.byLoad && result.out.byPilot, 'the haul broke this life of the Bruiser');
      assert.equal(result.ledger, 'room');
      assert.equal(result.impacts[0][1], 'bruiser_brawler');
      assert.ok(result.flourish?.credits > 0);
    }
  }
  if (play === 'gun' || play === 'throw') {
    assert.equal(result.phase, 'cleanup');
    assert.equal(result.paid, 1);
    assert.ok(result.payment.xp > 0);
  }
}

const names = process.argv.slice(2), results = [];
for (const play of names.length ? names : ['wait', 'gun', 'early', 'throw']) results.push(await fight(play));
results.forEach(verify);
