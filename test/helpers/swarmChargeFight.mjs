// Round 6 at the stock Hornet checkpoint. Catch the loose rock, circle the
// wrecks and let the next Bruiser cross the swing. Only normal inputs.
// node --import=./scripts/test-kit/register.mjs test/helpers/swarmChargeFight.mjs
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { haulStrengthNow, readHaul, readHaulStamp, thrownHaulBrokeWith } from '../../src/combat/haulState.js';
import { swarmKillClass } from '../../src/systems/survivalRewards.js';
import { openingFlight } from './swarmOpeningFlight.mjs';
import { watchLoad } from './swarmLoadApproach.mjs';
import { waspSweep } from './swarmWaspSweep.mjs';

const bruiser = e => e?.data?.lootTableId === 'bruiser_brawler';

function cargoOf(wreck, stamp) {
  // An ordinary gun kill may also shed a companion shard. A seam
  // fracture is a different effect and makes more than one piece.
  const form = wreck.data.fracturePiece ? 'seam' : wreck.mass < stamp.mass ? 'shed' : 'whole';
  return { from: stamp.victimId, original: stamp.mass, piece: wreck.mass, form };
}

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

async function play(wave) {
  const raider = wave === 9;
  const kind = raider ? 'tether_control_raider' : 'bruiser_brawler';
  const h = await openingFlight({ production: true, seed: 73311, wave });
  const { state, pilot, bus, step, close } = h;
  const sweep = waspSweep(h, raider ? { x: 0, z: 88 } : { x: 96, z: -48 });
  const result = { wave, shots: 0, kills: 0, room: 0, loads: [], hits: [], rewards: [], bonuses: [] };
  const trace = watchLoad(h, result);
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
      result.peak = Math.max(result.peak ?? 0, e.count);
      const wreck = body(e.memberId), stamp = readHaulStamp(wreck);
      if (stamp?.victimKind === kind) result.loads.push({ tick: time(), count: e.count, ...cargoOf(wreck, stamp) });
    });
    bus.on('haul:launched', e => {
      const load = readHaul(state, body(e.coreId));
      const cargo = state.haulFlying.ships.flatMap(row => {
        const wreck = body(row.id), stamp = readHaulStamp(wreck);
        if (!stamp || wreck.occupantGeneration !== row.gen || stamp.victimKind !== kind) return [];
        return [cargoOf(wreck, stamp)];
      });
      result.release = { tick: time(), count: load.count, speed: Math.round(e.speed), cargo,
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
      if (bruiser(foe)) (result.heavies ??= []).push({ tick: time(), id: e.id,
        by: e.impactorId, cause: swarmKillClass(e, foe, state) });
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
      result.bowled = raider ? e.facts.module.bowledWithRaider : e.facts.module.bowledBruiser;
      result.by = e.facts.killOrder.filter(k => k.loot === 'bruiser_brawler' && k.cls === 'room').map(k => k.by);
    });

    const limit = raider ? 5700 : 4200;
    while (time() < limit && state.run.phase === 'active' && pilot.alive) {
      const foes = state.entityList.filter(e => e.alive && e.type === 'ship' && e.data?.runCohort === 'survival')
        .sort((a, b) => range(a) - range(b));
      const next = foes.find(bruiser);
      core ??= body(state.player.tether?.targetId);
      aboard = state.haul?.ships.some(row => readHaulStamp(body(row.id))?.victimKind === kind);
      // One Raider is just 78t. Gather enough wrecks to break the 150t wall.
      const load = aboard && core && readHaul(state, core);
      const ready = load && haulStrengthNow(state, { ...load, held: false }) >= 150;
      let center, letGo = false;
      if (ready && next && !result.release) {
        center = { x: next.pos.x + 90, z: next.pos.z + 35 };
        const heldHit = result.hits.some(hit => hit.held && hit.closing > 90 && hit.hull > 0);
        if ((raider || heldHit) && crossing(core, next)) {
          result.heldStrength = haulStrengthNow(state, load);
          letGo = true;
        }
      } else if (!ready && !result.release) {
        for (const [w, gen] of wrecks) {
          if (!w.alive || w.occupantGeneration !== gen || readHaulStamp(w)?.victimKind !== kind) {
            wrecks.delete(w);
            continue;
          }
          if (w._haul) continue;
          center = { x: w.pos.x + w.vel.x * 0.45, z: w.pos.z + w.vel.z * 0.45 };
          break;
        }
      }
      // Fight the first heavy at the edge of the swing, then tow its wreck
      // into the next charge. Keep the gun off that second hull until release.
      if (!raider && !center && next && !result.release) center = { x: next.pos.x + 110, z: next.pos.z + 40 };
      const spare = next && !result.release && (aboard || wrecks.size > 0);
      const target = spare ? foes.find(e => !bruiser(e)) : foes[0];
      if (!result.release) trace(core, next, ready, letGo);
      sweep({ target: target ?? next, fire: !spare || !!target, center, letGo });
      step();
    }
    return { ...result, ticks: time(), phase: state.run.phase, hull: Math.round(pilot.hull),
      aboard: state.haul?.ships.length ?? 0, latched: state.player.tether?.active ?? false };
  } finally { close(); }
}

export async function bowlWithWreck(wave) {
  assert.ok(wave === 6 || wave === 9);
  const result = await play(wave);
  const { release, heldStrength, hits } = result;
  try {
    assert.ok(result.hull > 0 && result.shots > 0, 'The pilot died or did not fire');
    if (wave === 6) {
      // The last slug can shed scrap or leave the hull intact. The focused
      // wreck-settles tests also throw a true seam fragment with F.
      assert.ok(result.loads.some(w => w.original === 150), 'No Bruiser wreck went aboard');
      assert.ok(hits.some(h => h.held && h.closing > 90 && h.hull > 0), 'Missing a hard, nonlethal held hit');
      assert.ok(release, 'No moving release lined up');
      const [aboard] = release.cargo;
      assert.ok(release.count === 1 && aboard?.original === 150 && aboard.piece > 0
        && (aboard.form === 'whole' ? aboard.piece === 150 : aboard.piece < 150)
        && result.heavies?.some(e => e.id === aboard.from && e.tick < release.tick && e.cause === 'gun'),
        'The launch did not carry the dead Bruiser the pilot shot');
      assert.ok(heldStrength === 99 && release.strength === 174 && release.livingMass === 150,
        'The same load did not cross the 150t break threshold at release');
    } else {
      assert.ok(result.loads.some(w => w.original === 78), 'No Raider went aboard');
      assert.ok(release?.strength >= 150 && release.cargo.some(c => c.original === 78), 'No full-strength Raider throw');
    }
    assert.ok(result.heavies?.length, 'No Bruiser was destroyed');
    assert.ok(result.break?.byPilot && result.break.byRock && result.break.cause === 'room',
      'The release did not break the Bruiser with pilot credit');
    assert.ok(hits.some(h => !h.held && h.tick === result.break.tick && h.id === result.break.id && h.closing >= 45),
      'Missing the lethal closing contact');
    assert.equal(result.rewards.filter(r => r.tick === result.break.tick && r.id === result.break.id && r.xp > 0).length, 1,
      'Expected a single paid kill');
    assert.equal(result.phase, 'cleanup', 'The room stayed live');
    assert.ok(result.bowled && result.by.includes('rock'), 'The ledger missed the bowling kill');
    assert.equal(result.bonuses.length, 1, 'Expected one throw bonus');
    assert.equal(result.bonuses[0].credits, wave * 5, 'Incorrect throw payment');
  } catch (error) {
    result.failure = error.message.split('\n')[0];
    throw error;
  } finally {
    console.log(JSON.stringify(result));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await bowlWithWreck(6);
