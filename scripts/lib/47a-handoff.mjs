// Endurance fixture for the post-graduation encounter. Its pilot uses the
// same overhead left stick as the opening tape. Neither the pilot nor the
// spindle is repositioned after launch.
import { placeEntity, resolveScenarioEntity, stage47aHandoffActors } from '../../src/sim/runtime/simScenarioDriver.js';
import { findSwarmLocalSeat } from '../../src/systems/swarmSafety.js';
import { readCombatTrace } from '../../src/combat/trace.js';
import { playerTetherLink } from '../../src/combat/attachments.js';
import { getDressingRow, isSolidDressingRow } from '../../src/world/dressingTable.js';
import { modelTruthPlanarRadius } from '../../src/data/modelTruth.js';
import { flyTow, unexplained, wayRound } from './47a-tow-pilot.mjs';

const SPINDLE = 'evidence_spindle_47a';
const STICK_TICKS = 12;      // a hand on the stick, five decisions a second
const STRAINED_TICKS = 3;    // quicker once the line starts to load up
const CRUISE = 24;           // quick enough to bring a thrown load back, slow enough to stop in its own length of rope
const BERTH = 100;
const STILL = { x: 0, z: 0 };
const GRUDGE_TICKS = 1200;   // shoot back until it is dead, gone, or has left us alone this long
const SIGHT = 520;           // about a screen around either hull
const SOLID = new Set(['asteroid', 'ship', 'drone', 'station', 'gate', 'wreck', 'payload', 'structure']);

// What the pilot can see and could hit. Ships turn under thrust, so only their next few
// seconds are believed. Berth equipment is solid too, and lives outside entityList.
function solidsNear(state, ship, load) {
  const out = [], seen = new Set([ship.id, load?.id]);
  const add = (body, radius, trust) => {
    if (seen.has(body.id) || !(radius > 0)) return;
    const x = body.pos.x, z = body.pos.z;
    const range = Math.min(Math.hypot(x - ship.pos.x, z - ship.pos.z), load ? Math.hypot(x - load.pos.x, z - load.pos.z) : Infinity);
    if (range - radius > SIGHT) return;
    if (body.id != null) seen.add(body.id);
    out.push({ x, z, vx: body.vel?.x ?? 0, vz: body.vel?.z ?? 0, radius, trust });
  };
  for (const body of state.entityList) {
    if (!body.alive || !body.pos || body.physicsBody === false || !SOLID.has(body.type)) continue;
    if (body.type === 'asteroid' && body.collides === false) continue;
    add(body, body.physicsBody?.radius ?? body.radius, body.type === 'ship' || body.type === 'drone' ? 2.5 : 10);
  }
  // Rocks at rest wait on the field's own shelf until something comes close.
  for (const rock of state.world?.asteroidField?.byId?.values() ?? []) {
    if (rock.alive !== false && rock.pos) add(rock, rock.radius, 10);
  }
  for (const row of state.world?.dressing?.rows ?? []) {
    if (isSolidDressingRow(row)) add(row, modelTruthPlanarRadius(row), 10);
  }
  return out;
}

// Lead the shot, and hold it while the load is in the way.
function shotAt(ship, foe, load) {
  const gun = ship.data?.weapons?.[0];
  if (!gun?.range || !foe?.alive) return null;
  const dx = foe.pos.x - ship.pos.x, dz = foe.pos.z - ship.pos.z, far = Math.hypot(dx, dz);
  if (far > gun.range) return null;
  const t = far / (gun.projSpeed || Infinity);
  const ax = dx + (foe.vel.x - ship.vel.x) * t, az = dz + (foe.vel.z - ship.vel.z) * t, aim = Math.hypot(ax, az) || 1;
  if (load) {
    const lx = load.pos.x - ship.pos.x, lz = load.pos.z - ship.pos.z, along = (lx * ax + lz * az) / aim;
    if (along > 0 && along < far && Math.abs(lx * az - lz * ax) / aim < load.radius + 6) return null;
  }
  return { fire: true, fireGroup: 1, aimAngle: Math.atan2(az, ax) };
}

function describe(body, previous) {
  const last = body ?? previous;
  if (!last?.pos) return 'missing';
  const { x, z } = last.pos;
  const speed = last.vel ? ` v=(${Math.round(last.vel.x)},${Math.round(last.vel.z)})` : '';
  return `#${last.id} ${!body ? 'last seen' : body.alive ? 'live' : 'dead'} (${Math.round(x)},${Math.round(z)})${speed} hull=${last.hull}`;
}

export function create47aEncounter(h, targetId, metrics, eventTrace) {
  const { state, bus } = h;
  const actor = id => resolveScenarioEntity(state, id);
  const player = () => state.entities.get(state.playerId);
  const station = state.entityList.find(e => e.type === 'station' && e.data?.stationId === 'station_helios');
  const start = { ...player().pos };
  const sx = station.pos.x - start.x, sz = station.pos.z - start.z;
  // Move across the gunner's approach during the refusal countdown, staying
  // outside the sanctuary until the wing has actually fired.
  const flank = { x: start.x - sz / 16, z: start.z + sx / 16 };
  // After the first volley, take the station's clear side at 45 degrees.
  // The other side is the carrier wreck and the drifting starter belt.
  const cover = { x: start.x + (sx + sz) / 4, z: start.z + (sz - sx) / 4 };
  // B0 is the protected tutorial. This encounter starts after the first
  // contract, still requiring the spindle, demand, refusal and no-fire wait.
  state.story.beatIndex = 1;
  let staged = false;
  bus.on('scenario:safeOpeningDemand', () => bus.emit('scenario:scavengerResponse', { choice: 'refuse' }));
  let lastShip = player(), lastLoad = actor(SPINDLE), lastGoal = targetId && actor(targetId);
  let released = false, broken, stick, last = null, felt = null, way = null, wayTick = 0, wayGoal = null;
  const path = metrics.towPath = [];
  bus.on('scenario:beatEntered', () => {
    const load = actor(SPINDLE);
    if (load?.alive && path.length < 8) {
      // A late loss can begin at restore, several minutes before contact.
      // Retain one requested/accepted sample per beat, never a second trace.
      const input = state.input;
      const accepted = input?.actions?.directionalStick ? 'drive' : input?.brake ? 'brake' : 'idle';
      const pad = metrics.saveReloads ? `/${stick ? Math.round(stick.moveX * 100) + ',' + Math.round(stick.moveZ * 100) : 'ease'}:${accepted}` : '';
      path.push(`${state.tick}:${Math.round(load.pos.x)},${Math.round(load.pos.z)}@${Math.round(load.vel.x)},${Math.round(load.vel.z)}${pad}`);
    }
  });
  bus.on('fields:deployed', event => {
    if (event.kind === 'cone' && event.sourceId === actor('scavenger_harasser')?.id) {
      metrics.firstGunnerCone ??= state.tick;
    }
  });
  function status() {
    return `tick=${state.tick} time=${state.simTime.toFixed(2)} beat=${state.scenario?.active?.activeBeatId} `
      + `pilot=${describe(player(), lastShip)} spindle=${describe(actor(SPINDLE), lastLoad)}`
      + (targetId ? ` ${targetId}=${describe(actor(targetId), lastGoal)}` : '')
      + ` path=[${path}]`;
  }
  const ownLine = event => (event.ownerId ?? event.actorId) === state.playerId
    && (event.targetId === lastLoad?.id || event.targetId === actor(SPINDLE)?.id);
  // Capture what the line was reacting to, before the endpoints fly apart.
  // Keep four real impacts, never a full physics trace on an endurance run.
  const impacts = [];
  let warning;
  const own = id => id === state.playerId || id === lastLoad?.id;
  const label = e => e?.data?.scenarioActorId ?? e?.data?.defId ?? e?.data?.placeId ?? e?.type;
  bus.on('physics:impact', ({ aId, bId, dp }) => {
    if (!(dp > 0) || (!own(aId) && !own(bId))) return;
    const otherId = own(aId) ? bId : aId;
    const other = state.entities.get(otherId) ?? getDressingRow(state, otherId);
    impacts.push(`${state.tick}:${aId}/${bId}:${label(other)}:${Math.round(dp)}`);
    if (impacts.length > 4) impacts.shift();
  });
  bus.on('tether:nearBreak', event => {
    if (!ownLine(event)) return;
    const load = actor(SPINDLE);
    if (!load?.pos) return;
    const distance = e => Math.hypot(e.pos.x - load.pos.x, e.pos.z - load.pos.z);
    const near = state.entityList.filter(e => e.alive && e.pos && !own(e.id) && distance(e) < 280)
      .sort((a, b) => distance(a) - distance(b)).slice(0, 4).map(e => `${label(e)} ${describe(e)}`);
    warning = `${status()} nearby=[${near}]`;
  });
  bus.on('tether:broken', event => {
    if (!ownLine(event)) return;
    if (event.reason === 'action_cut' && event.actorId === state.playerId) released = true;
    else broken = `47-A line broke (${event.reason}, tension=${event.tension}, actor=${event.actorId}) ${status()}`
      + ` gunnerCone=${metrics.firstGunnerCone ?? 'none'} firstShot=${metrics.firstHostileShotTick}`
      + ` impacts=[${impacts}] warning=${warning}`;
  });
  // A pirate who shoots at the pilot or his load gets shot at. The scene's own scavengers are left
  // alone: contesting the tow with their plows is what these flights are for.
  let foe, foeTick = 0;
  bus.on('combat:damage', ({ targetId: hurt, attackerId }) => {
    const by = own(hurt) && state.entities.get(attackerId);
    if (by?.team === 1 && !by.data?.scenarioActorId) { foe = by; foeTick = state.tick; }
  });
  let opening;
  return {
    get opening() { return opening; },
    steer(tick, input) {
      if (broken) throw new Error(broken);
      if (state.simTime < 18) return input;
      // The scripted line actions are complete. Keep their actual receipts
      // before later combat rolls the bounded trace over or a load resets it.
      opening ??= {
        records: eventTrace.snapshot(),
        combatTrace: readCombatTrace(state.combat, { actorId: state.playerId }),
      };
      // A restored line is already live. No fresh latch event is required,
      // and the previous pilot sample belongs to the old pair of bodies.
      const ship = player(), line = released ? null : playerTetherLink(state);
      const strained = line && (line.nearBreakWarned || line.loadRatio > .5);
      const same = lastShip === ship && ship?.alive
        && (released || (lastLoad?.alive && state.entities.get(lastLoad.id) === lastLoad));
      const hunted = foe?.alive && state.entities.get(foe.id) === foe && state.tick - foeTick < GRUDGE_TICKS;
      if (stick && same && tick % (strained || hunted ? STRAINED_TICKS : STICK_TICKS)) return stick;
      const load = released ? null : actor(SPINDLE), goal = targetId && actor(targetId);
      const lost = !ship?.alive ? 'pilot' : !released && !load?.alive ? SPINDLE : targetId && !goal?.alive ? targetId : null;
      if (lost) throw new Error(`47-A lost ${lost} ${status()}`);
      if (!same) way = last = felt = null;
      lastShip = ship;
      if (!released) lastLoad = load;
      lastGoal = goal;
      if (state.scenario?.active?.activeBeatId === 'resolution_branch') metrics.tow = status();
      const handoff = goal && state.scenario?.enteredBeatIds?.includes('recovery_tug');
      const waiting = state.scenario?.safeOpening?.response === 'refuse' && !metrics.hostileCombatFire;
      let target = handoff ? goal.pos : waiting ? flank : metrics.hostileCombatFire ? cover : start;
      const body = load ?? ship;
      if (handoff && goal.physicsBody !== false) {
        // The tug is solid. Bring the load up beside it and stop there, well inside the
        // contract's 180 WU, on whichever side the pair is already coming from.
        const x = body.pos.x - goal.pos.x, z = body.pos.z - goal.pos.z, away = Math.hypot(x, z) || 1;
        target = { x: goal.pos.x + x / away * BERTH, z: goal.pos.z + z / away * BERTH };
      }
      const bodies = solidsNear(state, ship, load);
      if (!way || tick >= wayTick || Math.hypot(wayGoal.x - target.x, wayGoal.z - target.z) > 24) {
        way = wayRound(body.pos, target, bodies, Math.max(ship.radius, load?.radius ?? 0) + 16);
        wayTick = tick + 60;
        wayGoal = { ...target };
      }
      const push = load && felt ? unexplained(felt, ship, load, line, (tick - felt.tick) / 60) : null;
      const sample = flyTow({ ship, load, line, bodies, goal: target, cruise: CRUISE, left: way, last, push });
      last = sample.want;
      felt = load && { tick, ratio: line?.loadRatio ?? 0, thrust: sample.thrust,
        ship: { vx: ship.vel.x, vz: ship.vel.z, push: push?.ship ?? STILL },
        load: { vx: load.vel.x, vz: load.vel.z, push: push?.load ?? STILL } };
      stick = { ...input, ...(hunted && shotAt(ship, foe, load)), moveX: sample.moveX, moveZ: sample.moveZ };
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
        // Approach the pilot's end of the line at weapon range. Spawning
        // behind the spindle put it deep inside the gunner's clearing cone
        // before the first shot. After entry both AI and plow run normally.
        const from = released ? station.pos : actor(SPINDLE)?.pos ?? station.pos;
        const away = Math.atan2(p.z - from.z, p.x - from.x);
        const distance = range - 1;
        const seat = findSwarmLocalSeat(state, {
          x: p.x + Math.cos(away) * distance, z: p.z + Math.sin(away) * distance,
        }, guard.radius, {
          reach: range * .15,
          inside: pos => Math.hypot(pos.x - p.x, pos.z - p.z) <= range,
        });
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
