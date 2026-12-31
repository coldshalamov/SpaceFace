// The actual Hornet door and worker schedule at the first plated Bruiser.
// node scripts/test-kit/own-tree.mjs -- node --import=./scripts/test-kit/register.mjs test/helpers/swarmBruiserFight.mjs
// Pass any of wait, gun, early, throw for a shorter run. Every play starts
// from the same checkpoint. No pilot or world pose writes.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { SIM_DT } from '../../src/core/clock.js';
import { HAUL } from '../../src/data/haul.js';
import { haulStrengthNow, readHaul, readHaulHit, readHaulStamp } from '../../src/combat/haulState.js';
import { gunLead, passAcross } from './swarmGunPass.mjs';
import { activeFoundryHall } from '../../src/systems/foundryHallRuntime.js';
import { swarmKillClass } from '../../src/systems/survivalRewards.js';
import { contactAhead, flightRow, watchKills, watchLoad } from './swarmLoadApproach.mjs';
import { waspSweep } from './swarmWaspSweep.mjs';

// The early and clean attempts have different intended first contacts.
// Check the whole swinging stack against the pilot, posts and loose steel.
export function firstHit(state, core, target, blocked, physics) {
  const goal = contactAhead(state, core, target, 0.45, physics);
  if (!goal || goal.when <= 0 || goal.closing < (target.type === 'payload' ? 20 : 58)) return;
  for (const e of state.entityList) {
    if (e === core || e === target || !e.alive || !e.collides || e.type === 'projectile' || e.type === 'pickup') continue;
    if (e._haul || e.physicsBody === false || e.physicsBody?.material === 'sensor') continue;
    const obstruction = contactAhead(state, core, e, goal.when, physics);
    if (!obstruction) continue;
    // An outer seat can already rest against the pilot during a tight
    // swing. A slow touch is not a new interception after cutting F.
    if (obstruction.when === 0 && (obstruction.closing <= 0
      || (e.id === state.playerId && obstruction.closing < HAUL.burstMinClosing))) continue;
    blocked?.(e, obstruction, goal);
    return;
  }
  return goal;
}

// Keep pulling through the turn until the charge is within one steering
// beat. A touch on the next solve still belongs to the held Rope: the
// input cuts it after that solve. The free load must meet the ship later.
export function cutIntoCharge(hit) {
  return hit.when > SIM_DT && hit.when <= 6 * SIM_DT && hit.closing >= HAUL.breakSpeed;
}

// Stop turning into the gatehouse once a full swing is already at
// its wall. Steer the ship toward clear floor before resuming the spin.
function crossCourt({ pilot, up, hold }) {
  let turning = 'KeyA';
  return aim => {
    let turn = 'KeyA';
    if (aim) {
      const bearing = Math.atan2(aim.z - pilot.pos.z, aim.x - pilot.pos.x) - pilot.rot;
      const error = Math.atan2(Math.sin(bearing), Math.cos(bearing));
      turn = error < -0.18 ? 'KeyA' : error > 0.18 ? 'KeyD' : null;
    }
    if (turn === turning) return;
    if (turning) up(turning);
    if (turn) hold(turn);
    turning = turn;
  };
}

// Fly the Rope through a group of visible wrecks. When the pilot has
// taken that group, turn toward the next one instead of circling bare floor.
function salvageCenter(state, pilot) {
  const gate = activeFoundryHall(state).gateDoor;
  const loose = state.entityList.filter(e => e.alive && e.pos?.x > gate.pos.x && e.type === 'wreck' && !e._haul
    && readHaulStamp(e)?.victimKind === 'wasp_swarmer' && Math.hypot(e.pos.x - pilot.pos.x, e.pos.z - pilot.pos.z) < 460);
  let best, score = -Infinity;
  for (const wreck of loose) {
    let x = 0, z = 0, count = 0;
    for (const mate of loose) {
      if (Math.hypot(mate.pos.x - wreck.pos.x, mate.pos.z - wreck.pos.z) > 100) continue;
      x += mate.pos.x + mate.vel.x * 0.25;
      z += mate.pos.z + mate.vel.z * 0.25;
      count++;
    }
    const rank = count * 70 - Math.hypot(x / count - pilot.pos.x, z / count - pilot.pos.z);
    if (rank > score) { best = { x: x / count, z: z / count }; score = rank; }
  }
  return best;
}

// The gatehouse lifts ships behind a shut door. A perimeter door
// seats them on the apron, already in front of its wall.
function trackDoor(state, foe) {
  const hall = activeFoundryHall(state);
  const distance = d => Math.hypot(foe.pos.x - d.pos.x, foe.pos.z - d.pos.z);
  const door = hall.doors.reduce((nearest, d) => distance(d) < distance(nearest) ? d : nearest);
  const depth = () => (foe.pos.x - door.pos.x) * door.normal.x + (foe.pos.z - door.pos.z) * door.normal.z;
  const seat = depth();
  const inside = door === hall.gateDoor ? 0 : seat + foe.radius * 2;
  return { id: door.id, seat: Math.round(seat), crossed: () => depth() > inside };
}

async function fight(play) {
  assert.ok(['gun', 'wait', 'early', 'throw'].includes(play));
  const gun = play === 'gun', wait = play === 'wait';
  const { openingFlight } = await import('./swarmOpeningFlight.mjs');
  const h = await openingFlight({ production: true, wave: 4, seed: 73311 });
  const { state, bus, pilot, step, aimAt, send, close } = h;
  const sweep = waspSweep(h), flank = passAcross(h), steer = crossCourt(h);
  try {
    const physics = h.sim.helpers.combatPhysics;
    if (!gun && !wait) assert.ok(physics?.sweepFloorBody, 'Missing loose-body collision query');
    const start = state.tick, origin = { ...pilot.pos }, time = () => state.tick - start;
    const range = body => Math.hypot(body.pos.x - pilot.pos.x, body.pos.z - pilot.pos.z);
    const speed = body => Math.round(Math.hypot(body.vel.x, body.vel.z));
    const crew = body => body?.alive && body.type === 'ship' && body.data?.runCohort === 'survival';
    const result = { play, kills: 0, shots: 0, room: 0, shield: pilot.shield, nearest: Infinity, impacts: [] };
    const finish = watchKills(h, result);
    const trace = !gun && !wait && watchLoad(h, result);
    let bruiser, doorway, active = false, core, lastPosition;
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
      result.peak = Math.max(result.peak ?? 0, e.count);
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
      if (!core || result.impacts.length >= 8 || result.burst) return;
      const otherId = e.aId === core.id ? e.bId : e.bId === core.id ? e.aId : null;
      const other = state.entities.get(otherId);
      if (!other) return;
      const impact = [time(), other === pilot ? 'pilot' : other.data?.lootTableId || other.type,
        Math.round(e.preSolveClosingSpeed), other.id, other.data?.payloadType ?? other.name ?? other.data?.name ?? other.data?.kind];
      if (result.launch) result.impacts.push(impact);
      else if (result.full) {
        const held = result.heldContacts ??= [];
        held.push(impact);
        if (held.length > 8) held.shift();
      }
    });
    bus.on('entity:killed', e => {
      if (!bruiser || e.id !== bruiser.id) return;
      const contact = readHaulHit(state, e.id, e.generation ?? bruiser.occupantGeneration);
      result.out = { at: time(), cause: swarmKillClass(e, bruiser, state), byPilot: e.killerId === pilot.id,
        byLoad: !!core && contact?.coreId === core.id && contact.coreGen === core.occupantGeneration };
    });
    const gate = activeFoundryHall(state).gateDoor;
    let winching = false, returning = false;
    const limit = gun ? 3700 : 4100;
    for (let i = 0; i < limit && state.run.phase === 'active' && pilot.alive; i++) {
      const foes = state.entityList.filter(crew).sort((a, b) => range(a) - range(b));
      bruiser ??= foes.find(e => e.data.lootTableId === 'bruiser_brawler');
      if (bruiser?.alive) {
        result.entered ??= time();
        result.approach ??= [Math.round(bruiser.pos.x - origin.x), Math.round(bruiser.pos.z - origin.z)];
        doorway ??= trackDoor(state, bruiser);
        result.entry ??= { id: doorway.id, seat: doorway.seat };
        if (doorway.crossed()) result.door ??= time();
        if (bruiser.data.foundryGateDone) result.open ??= time();
        result.nearest = Math.min(result.nearest, Math.round(range(bruiser)));
        if (lastPosition) result.maxStep = Math.max(result.maxStep ?? 0,
          Math.round(Math.hypot(bruiser.pos.x - lastPosition.x, bruiser.pos.z - lastPosition.z)));
        lastPosition = { ...bruiser.pos };
      }
      if (gun || wait) {
        if (gun && bruiser?.alive && result.door && result.plate && i % 6 === 0) flank(bruiser);
        const target = gun && bruiser?.alive ? bruiser : foes[0];
        const aim = aimAt(gun && result.door && bruiser?.alive
          ? gunLead(h, bruiser)
          : target?.pos ?? { x: pilot.pos.x - 300, z: pilot.pos.z });
        const fire = gun || !bruiser || (!!target && target !== bruiser);
        if (active !== fire) {
          send({ type: fire ? 'mousedown' : 'mouseup', button: 0, cursorWorld: aim });
          active = fire;
        }
      } else {
        core ??= state.entities.get(state.player.tether?.targetId);
        let letGo = false;
        const count = state.haul?.ships.length ?? 0;
        let center;
        if (bruiser?.alive && core && !result.launch && count === 8) {
          result.held = haulStrengthNow(state, readHaul(state, core));
          // The last wreck can sit a ship length from the gatehouse. Pull
          // back before dragging a full swing across its steel.
          const nearWall = core.pos.x < gate.pos.x + 95 && core.vel.x < 0;
          // A payload can still be inside the gatehouse while the load
          // is moving out. The early attempt spends the swing on it before
          // pulling the load back. Steel and other moving bodies still count.
          const early = play === 'early';
          const payloads = early ? state.entityList.filter(e => e.alive && e.type === 'payload' && e.collides) : [];
          const cannon = payloads.find(e => e.data?.looseCannon);
          if (speed(core) > 65 && (early || !nearWall)) {
            const targets = early ? payloads : [bruiser];
            let hit;
            for (const target of targets) {
              const contact = firstHit(state, core, target, (other, blocker, goal) => {
                const blockers = result.intercepted ??= [];
                const prior = blockers.find(b => b.id === other.id && b.goal === goal.id);
                if (prior) prior.last = time();
                else if (blockers.length < 10) blockers.push({ tick: time(), goal: goal.id,
                  type: other === pilot ? 'pilot' : other.type, y: Math.round(other.pos.y ?? 0),
                  goalTime: goal.when, ...blocker });
              }, physics);
              if (contact && (!hit || contact.when < hit.when)) hit = contact;
            }
            if (hit && !early && !cutIntoCharge(hit)) {
              result.firstLine ??= { tick: time(), ...hit };
              result.lastHeldLine = { tick: time(), ...hit };
            } else if (hit) {
              result.predicted = { tick: time(), ...hit };
              letGo = true;
            }
          }
          if (nearWall && !letGo && !result.pull) {
            result.pull = time();
            h.tap('Digit1', core.pos);
            h.hold('BracketLeft');
            winching = true;
            returning = true;
          }
          const dx = pilot.pos.x - bruiser.pos.x, dz = pilot.pos.z - bruiser.pos.z;
          const offset = 100 / Math.max(100, Math.hypot(dx, dz));
          center = { x: bruiser.pos.x + dx * offset, z: bruiser.pos.z + dz * offset };
          // An arrival through a distant perimeter door leaves time to turn
          // back to the open floor. Avoid carrying the whole swing through
          // the columns to chase a hull that is already charging at us.
          if (range(bruiser) > 390) center = { x: origin.x - 35, z: origin.z - 35 };
          if (returning && pilot.pos.x > origin.x - 90 && core.pos.x > gate.pos.x + 115) returning = false;
          if (returning) center = { x: origin.x + 30, z: origin.z - 25 };
          // Carry the early swing toward the standing Loose Cannon. The
          // smaller drops lying below the flight are only targets if lifted.
          if (cannon && !returning) {
            center = { x: cannon.pos.x + cannon.vel.x * 0.4, z: cannon.pos.z + cannon.vel.z * 0.4 };
            const gap = Math.round(Math.hypot(cannon.pos.x - core.pos.x, cannon.pos.z - core.pos.z));
            if (gap < (result.cannon?.gap ?? Infinity)) result.cannon = { tick: time(), gap,
              id: cannon.id, y: Math.round(cannon.pos.y ?? 0), speed: speed(core) };
          }
          steer(returning || (cannon && range(cannon) > 90) ? center : null);
        } else if (!result.launch && bruiser && count && i % 6 === 0) center = salvageCenter(state, pilot);
        if (returning && (letGo || count < 8)) {
          steer(null);
          returning = false;
        }
        if (winching && (letGo || range(core) < 48 || core.pos.x > gate.pos.x + 120)) {
          h.up('BracketLeft');
          winching = false;
        }
        if (!result.launch) trace(core, bruiser, count === 8, letGo);
        sweep({ target: foes[0], fire: !bruiser, center, letGo });
      }
      step();
      result.shield = Math.min(result.shield, Math.round(pilot.shield));
      if (result.out && !gun && i > result.out.at + 80) break;
      if (result.burst && !result.out && i > result.burst.at + HAUL.landTicks) break;
      if (wait && result.breakaway && i > result.breakaway + 25) break;
    }
    if (core) result.cargo = { id: core.id, aboard: state.haul?.ships.length ?? 0,
      held: state.player.tether?.targetId === core.id, mass: Math.round(core.mass) };
    if (bruiser?.alive) result.remaining = [Math.round(bruiser.shield), Math.round(bruiser.hull)];
    finish();
    result.ticks = time();
    result.phase = state.run.phase;
    return { ...result, alive: pilot.alive, maxShield: pilot.shieldMax };
  } finally { close(); }
}

function verify(result) {
  const { play, alive, maxShield } = result;
  assert.ok(alive, 'Pilot was destroyed');
  assert.ok(result.entered && result.open < result.door, 'Bruiser did not cross its doorway after it opened');
  assert.ok(!result.jump && result.maxStep < 5, 'Bruiser was relocated during the approach');
  if (play === 'wait') {
    assert.equal(result.commit - result.engine_flare, 36, 'Charge did not follow the full warning');
    assert.ok(result.counterfire >= result.commit && result.counterfire < result.breakaway, 'No counterfire on the pass');
    assert.ok(result.nearest < 150 && result.shield < maxShield && result.remaining, 'The waiting pilot escaped the charge');
  } else if (play === 'gun') {
    assert.equal(result.ledger, 'gun', result.remaining ? 'Bruiser survived gunfire' : 'Gun kill was not recorded');
    assert.equal(result.flourish, undefined, 'Gun received the throw bonus');
    assert.ok(result.plate?.count && result.stern?.count && result.stern.max > result.plate.max * 4,
      'Did not demonstrate the difference between hitting the plate and the stern');
  } else {
    assert.equal(result.peak, 8, 'Did not collect eight Wasp wrecks');
    assert.ok(result.launch, 'No release lined up with the target');
    assert.equal(result.ships, 8, 'Load shed a Wasp before release');
    assert.ok(result.full < result.launch && result.speed >= 65, 'Released without a full moving load');
    assert.equal(result.held, 88, 'Wrong strength on the line');
    assert.equal(result.released, 152, 'Wrong strength after release');
    assert.ok(result.impacts.length, 'The load made no contact in flight');
    if (play === 'early') {
      assert.equal(result.impacts[0][1], 'payload', 'The first pass missed the payload');
      assert.ok(result.remaining && result.burst && !result.paid && !result.flourish, 'Early throw scored through the payload');
    } else {
      assert.equal(result.impacts[0][1], 'bruiser_brawler', 'Another body intercepted the throw');
      assert.ok(result.out?.byLoad && result.out.byPilot, 'The load did not break the Bruiser');
      assert.equal(result.ledger, 'room', 'Missing room kill');
      assert.ok(result.flourish?.credits > 0, 'Missing throw bonus');
    }
  }
  if (play === 'gun' || play === 'throw') {
    assert.equal(result.phase, 'cleanup', 'The room stayed live');
    assert.equal(result.paid, 1, 'Expected exactly one payment for the Bruiser');
    assert.ok(result.payment.xp > 0, 'Missing XP');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const names = process.argv.slice(2);
  let failure;
  for (const play of names.length ? names : ['wait', 'gun', 'early', 'throw']) {
    const result = await fight(play);
    try { verify(result); }
    catch (error) {
      result.failure = error.message.split('\n')[0];
      failure ??= error;
    }
    console.log(JSON.stringify(flightRow(result)));
  }
  if (failure) throw failure;
}
