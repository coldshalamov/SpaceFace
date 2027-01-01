// Round 6 at the stock Hornet checkpoint. Catch the loose rock, circle the
// wrecks and let the next Bruiser cross the swing. Only normal inputs.
// node --import=./scripts/test-kit/register.mjs test/helpers/swarmChargeFight.mjs
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { haulStrengthNow, readHaul, readHaulStamp, thrownHaulBrokeWith } from '../../src/combat/haulState.js';
import { armedOrdnanceCounts } from '../../src/data/impulseChargeReadModel.js';
import { swarmKillClass } from '../../src/systems/survivalRewards.js';
import { gunLead, passAcross } from './swarmGunPass.mjs';
import { contactAhead, flightRow, watchKills, watchLoad } from './swarmLoadApproach.mjs';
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

// The Raider load can leave a last Bruiser screened by the same post
// for an entire orbit. Read actual slug impacts and change the pass.
export function finishRaiders(h, time, result) {
  const { pilot, state, bus, aimAt, tap } = h;
  const flank = passAcross(h);
  const started = time();
  const follow = result.follow = { started, hits: 0, stoppedBy: {}, turns: [], sticks: [], catches: [] };
  let target, side = 1, blocked = 0, lastHit = started, lastTurn = started;
  bus.on('projectile:hit', e => {
    if (e.ownerId !== pilot.id) return;
    if (e.targetId === target?.id) {
      follow.hits++;
      lastHit = time();
      blocked = 0;
      return;
    }
    const wall = state.entities.get(e.targetId);
    const name = wall?.data?.foundryHallPieceId || wall?.type || 'other';
    follow.stoppedBy[name] = (follow.stoppedBy[name] || 0) + 1;
    if (wall?.type === 'station' || wall?.type === 'prop' || wall?.physicsBody?.dynamic === false) blocked++;
  }, { committedPresentation: true });
  bus.on('charge:stuck', e => follow.sticks.push([time(), e.hostId]));
  bus.on('tether:latched', e => follow.catches.push([time(), e.targetId]));
  for (const key of ['KeyW', 'KeyA', 'KeyX']) h.up(key);
  return foe => {
    const now = time(), elapsed = now - started;
    const aim = aimAt(gunLead(h, foe));
    if (!target) h.send({ type: 'mousedown', button: 0, cursorWorld: aim });
    if (target !== foe) {
      lastHit = now;
      blocked = 0;
      target = foe;
    }
    // The first load is gone. Pull a screened fighter out or drag its
    // cover with us instead of firing through a wall for a full orbit.
    if (now - lastTurn >= 90 && (blocked >= 3 || now - Math.max(lastHit, lastTurn) >= 180)) {
      tap('KeyF', foe.pos);
      side *= -1;
      follow.turns.push({ tick: now, id: foe.id, blocked, range: Math.round(Math.hypot(
        foe.pos.x - pilot.pos.x, foe.pos.z - pilot.pos.z)) });
      lastTurn = now;
      blocked = 0;
    }
    if (elapsed % 6 === 0) flank(foe, side);
    // A Bomb stuck to the near side of cover still has to obey that cover.
    if (elapsed % 180 === 8 && !armedOrdnanceCounts(state).total) tap('Digit4', aim);
    if (elapsed % 30 === 25 && armedOrdnanceCounts(state).total) tap('Digit4', aim);
    if (elapsed % 120 === 0) follow.last = { tick: now, id: foe.id, hull: Math.round(foe.hull),
      shield: Math.round(foe.shield), hits: follow.hits, pilot: [pilot.pos.x, pilot.pos.z].map(Math.round),
      foe: [foe.pos.x, foe.pos.z].map(Math.round) };
  };
}

async function play(wave) {
  const raider = wave === 9;
  const kind = raider ? 'tether_control_raider' : 'bruiser_brawler';
  const { openingFlight } = await import('./swarmOpeningFlight.mjs');
  const h = await openingFlight({ production: true, seed: 73311, wave });
  const { state, pilot, bus, step, close } = h;
  const sweep = waspSweep(h, raider ? { x: 0, z: 88 } : { x: 96, z: -48 });
  const result = { wave, shots: 0, kills: 0, room: 0, loads: [], hits: [], rewards: [], bonuses: [] };
  const finish = watchKills(h, result);
  const trace = watchLoad(h, result);
  const start = state.tick, time = () => state.tick - start;
  const body = id => state.entities.get(id);
  const range = e => Math.hypot(e.pos.x - pilot.pos.x, e.pos.z - pilot.pos.z);
  const wrecks = new Map();
  let core, aboard, lastRock, gunner, caughtHeavy;
  let retryAfter = 0;
  function recoverRock() {
    // A Raider cuts across the line. Aim F back at the loose rock when
    // possible and at a neighbouring free rock if the first one broke.
    const available = e => e?.alive && e.type === 'asteroid' && !e._haul
      && e.physicsBody?.dynamic && !e.data?.landmark && e.mass <= 100;
    const old = body(lastRock?.id);
    const recover = available(old) && old.occupantGeneration === lastRock.gen && range(old) < 230;
    const chosen = recover ? old : state.entityList.filter(available).sort((a, b) => range(a) - range(b))[0];
    if (chosen && range(chosen) < 270 && time() >= retryAfter) {
      h.tap('KeyF', chosen.pos);
      retryAfter = time() + 24;
    }
    return chosen?.pos;
  }
  try {
    bus.on('tether:latched', e => {
      if (!raider) return;
      const caught = body(e.targetId);
      caughtHeavy = bruiser(caught) && caught.type === 'ship' ? { id: caught.id, tick: time() } : null;
    });
    bus.on('combat:fire', e => { if (e.ownerId === pilot.id) result.shots++; });
    bus.on('wreck:settled', e => {
      if (!result.release && caughtHeavy && e.victimId === caughtHeavy.id && e.victimKind === 'bruiser_brawler') {
        result.handoff = { caught: caughtHeavy.tick, tick: time(), from: e.victimId,
          pieces: e.pieceIds.map(id => [id, body(id)?.occupantGeneration]) };
      }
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
      if (raider && result.break) return;
      const load = readHaul(state, body(e.coreId));
      const cargo = state.haulFlying.ships.flatMap(row => {
        const wreck = body(row.id), stamp = readHaulStamp(wreck);
        if (!stamp || wreck.occupantGeneration !== row.gen || stamp.victimKind !== kind) return [];
        return [cargoOf(wreck, stamp)];
      });
      const core = body(e.coreId);
      result.release = { tick: time(), core: { id: e.coreId, gen: e.coreGeneration, type: core.type,
        kind: readHaulStamp(core)?.victimKind, from: readHaulStamp(core)?.victimId }, count: load.count, speed: Math.round(e.speed), cargo,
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
      if (result.break || !bruiser(foe) || !thrownHaulBrokeWith(state, foe, kind)) return;
      const released = result.release?.core;
      result.break = { tick: time(), id: e.id, byPilot: e.killerId === pilot.id,
        byCore: !!released && e.impactorId === released.id && core?.id === released.id
          && (core.occupantGeneration ?? null) === released.gen
          && (e.impactorGeneration == null || e.impactorGeneration === released.gen),
        cause: swarmKillClass(e, foe, state) };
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
      const line = state.player.tether;
      // Misses scatter the load. The pilot can still take another swing
      // once the old throw has actually ended. Keep each attempt visible.
      if (raider && result.release && !result.break && !state.haulFlying) {
        (result.misses ??= []).push({ ...result.release, predicted: result.predicted, ended: time() });
        result.release = result.predicted = result.handoff = null;
      }
      if (!result.release) core = line?.active ? body(line.targetId) : null;
      if (raider && core?.type === 'asteroid' && (core.id !== lastRock?.id || core.occupantGeneration !== lastRock.gen)) {
        lastRock = { id: core.id, gen: core.occupantGeneration };
      }
      if (raider && result.break && foes.length) {
        gunner ??= finishRaiders(h, time, result);
        gunner(foes[0]);
        step();
        continue;
      }
      aboard = state.haul?.ships.some(row => readHaulStamp(body(row.id))?.victimKind === kind);
      // One Raider is just 78t. Gather enough wrecks to break the 150t wall.
      const load = aboard && core && readHaul(state, core);
      const ready = load && haulStrengthNow(state, { ...load, held: false }) >= 150;
      let center, letGo = false;
      if (ready && next && !result.release) {
        center = { x: next.pos.x + 90, z: next.pos.z + 35 };
        if (raider && Math.hypot(core.vel.x, core.vel.z) >= 58) {
          // A different Bruiser can be beside the cargo than the one in
          // front of the pilot. Cut F just before the outer seat connects.
          const contact = foes.filter(bruiser).map(e => contactAhead(state, core, e))
            .filter(Boolean).sort((a, b) => a.when - b.when)[0];
          // A seat already touching the first hull bounces before F gets
          // processed. That invalidates the line to a second hull behind it.
          if (contact?.when > 1 / 60 && contact.closing >= 55) {
            result.predicted = { tick: time(), ...contact };
            letGo = true;
          }
        } else if (!raider && result.hits.some(hit => hit.held && hit.closing > 90 && hit.hull > 0)) {
          letGo = crossing(core, next);
        }
        if (letGo) result.heldStrength = haulStrengthNow(state, load);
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
      if (raider && !result.release && !core && time() > 0) center = recoverRock() ?? center;
      const spare = next && !result.release && (aboard || wrecks.size > 0);
      const target = spare ? foes.find(e => !bruiser(e)) : foes[0];
      if (!result.release) trace(core, next, ready, letGo);
      sweep({ target: target ?? next, fire: !spare || !!target, center, letGo });
      step();
    }
    finish();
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
    assert.ok(result.break?.byPilot && result.break.byCore && result.break.cause === 'room',
      'The release did not break the Bruiser with pilot credit');
    assert.ok(hits.some(h => !h.held && h.tick === result.break.tick && h.id === result.break.id && h.closing >= 45),
      'Missing the lethal closing contact');
    assert.equal(result.rewards.filter(r => r.tick === result.break.tick && r.id === result.break.id && r.xp > 0).length, 1,
      'Expected a single paid kill');
    assert.equal(result.phase, 'cleanup', 'The room stayed live');
    // A cut can also leave a live Bruiser in the way of F. Follow that
    // ship into its own wreck, then prove it carried Raider mass above.
    const rock = release.core.type === 'asteroid';
    const transfer = result.handoff;
    const inherited = transfer && transfer.tick < release.tick && transfer.from === release.core.from
      && result.heavies.some(e => e.id === transfer.from && e.tick >= transfer.caught && e.tick <= transfer.tick)
      && release.core.kind === 'bruiser_brawler' && transfer.pieces.some(([id, gen]) =>
        id === release.core.id && gen === release.core.gen);
    assert.ok(rock || (wave === 9 && release.core.type === 'wreck'
      && (release.core.kind === 'tether_control_raider' || inherited)),
      'Expected the rock, a recovered Raider or a caught Bruiser that became this wreck');
    assert.ok(result.bowled && result.by.includes(rock ? 'rock' : release.core.kind),
      'The ledger missed the bowling kill');
    assert.equal(result.bonuses.length, 1, 'Expected one throw bonus');
    assert.equal(result.bonuses[0].credits, wave * 5, 'Incorrect throw payment');
  } catch (error) {
    result.failure = error.message.split('\n')[0];
    throw error;
  } finally {
    console.log(JSON.stringify(flightRow(result)));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await bowlWithWreck(6);
