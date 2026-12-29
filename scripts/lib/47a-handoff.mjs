// Endurance fixture for the post-graduation encounter. Its pilot uses the
// same overhead left stick as the opening tape. Neither the pilot nor the
// spindle is repositioned after launch.
import { placeEntity, resolveScenarioEntity, stage47aHandoffActors } from '../../src/sim/runtime/simScenarioDriver.js';
import { findSwarmLocalSeat } from '../../src/systems/swarmSafety.js';
import { readCombatTrace } from '../../src/combat/trace.js';
import { playerTetherLink } from '../../src/combat/attachments.js';
import { SIM_DT } from '../../src/core/clock.js';
import { entityIndexLane } from '../../src/core/entityIndexRead.js';
import { LINE_ENVELOPE } from '../../src/core/constraints/masslineController.js';
import { getDressingRow, isSolidDressingRow } from '../../src/world/dressingTable.js';
import { modelTruthPlanarRadius } from '../../src/data/modelTruth.js';

const SPINDLE = 'evidence_spindle_47a';
const TOW_SPEED = 12;
const STICK_TICKS = 12;

// A struck spindle can run into its pilot while the rope is slack. Sweep the
// relative motion up to the next stick sample, including a fast crossing.
function towContactBeforeSample(ship, load, tick) {
  if (!ship?.alive || !load?.alive || load.data?.scenarioActorId !== SPINDLE) return false;
  const x = load.pos.x - ship.pos.x, z = load.pos.z - ship.pos.z;
  const vx = load.vel.x - ship.vel.x, vz = load.vel.z - ship.vel.z;
  const closing = -(x * vx + z * vz);
  if (closing <= 0) return false;
  const seconds = (STICK_TICKS - tick % STICK_TICKS) * SIM_DT;
  const t = Math.min(seconds, closing / (vx * vx + vz * vz));
  return Math.hypot(x + t * vx, z + t * vz) < ship.radius + load.radius;
}

// A loaded tug cannot dodge on contact. Project the approach of the whole
// tow so its ends never choose opposite sides of a crossing body.
function clearTowCourse(state, tow, radius, course, ship, load) {
  let soonest = 8; // seconds of lead for the 960-ton spindle
  let offsetX = 0, offsetZ = 0;
  let urgent = false;
  function consider(body, ux, uz, horizon, bodyRadius, fixedCrossing = false) {
    const rx = tow.x - body.pos.x, rz = tow.z - body.pos.z;
    const speed2 = ux * ux + uz * uz;
    if (speed2 < 1) return;
    const t = -(rx * ux + rz * uz) / speed2;
    if (t <= 0 || t >= soonest || t > horizon) return;
    const cross = ux * rz - uz * rx;
    const clearance = bodyRadius + radius + TOW_SPEED; // one second of travel in reserve
    if (cross * cross >= clearance * clearance * speed2) return;
    soonest = t;
    // Correct the crossing component, preserving our forward progress.
    // A belt of rocks must not replace the destination with endless sidesteps.
    const speed = Math.sqrt(speed2);
    const sign = cross < 0 ? -1 : 1;
    const nx = -uz * sign / speed, nz = ux * sign / speed;
    const missing = (clearance - Math.abs(cross) / speed) / t;
    // A shoved spindle can run several times faster than cruise. When
    // clearing fixed equipment needs more than cruise speed, spend thrust
    // first on the crossing and the pilot's swing toward the obstruction.
    // Trying to cancel all forward momentum leaves almost no lateral stick.
    urgent = fixedCrossing && speed > TOW_SPEED && missing > TOW_SPEED;
    if (urgent) {
      const swing = (ship.vel.x - tow.vx) * nx + (ship.vel.z - tow.vz) * nz;
      const across = Math.min(speed, missing) - Math.min(0, swing);
      const brake = TOW_SPEED / speed;
      offsetX = tow.vx - course.x + nx * across - ux * brake;
      offsetZ = tow.vz - course.z + nz * across - uz * brake;
      return;
    }
    const planned = (course.x - tow.vx) * nx + (course.z - tow.vz) * nz;
    const correction = Math.max(0, Math.min(TOW_SPEED, missing) - planned);
    offsetX = nx * correction;
    offsetZ = nz * correction;
  }
  // At rest the current velocity predicts no crossing with a stationary
  // asteroid. Check the departure path before committing both hulls to it.
  const departing = tow.vx * tow.vx + tow.vz * tow.vz < 1;
  for (const body of state.entityList) {
    const traffic = body.type === 'ship' && body.id !== state.playerId;
    if ((!traffic && body.type !== 'asteroid') || !body.alive || body.collides === false || body.physicsBody === false) continue;
    // Ships turn under thrust. Only react to their immediate passes.
    const leave = departing && !traffic && body.vel.x * body.vel.x + body.vel.z * body.vel.z < 1;
    consider(body, (leave ? course.x : tow.vx) - body.vel.x, (leave ? course.z : tow.vz) - body.vel.z,
      traffic ? 2 : 8, body.physicsBody?.radius ?? body.radius);
  }
  // Berth structures live outside entityList. Test the planned five-second
  // approach against their measured silhouettes even when starting at rest.
  for (const row of state.world?.dressing?.rows ?? []) {
    if (!isSolidDressingRow(row)) continue;
    const bodyRadius = modelTruthPlanarRadius(row);
    // The tow midpoint may have passed a post while the spindle is pinned
    // behind it. Pull the line sideways on its near flank until both ends clear.
    const sx = ship.pos.x - load.pos.x, sz = ship.pos.z - load.pos.z;
    const bx = row.pos.x - load.pos.x, bz = row.pos.z - load.pos.z;
    const along = bx * sx + bz * sz, span2 = sx * sx + sz * sz;
    if (along > 0 && along < span2 && bx * course.x + bz * course.z > 0) {
      const span = Math.sqrt(span2);
      const side = (sx * bz - sz * bx) / span;
      if (Math.abs(side) < bodyRadius + load.radius) {
        const lateral = (side < 0 ? -1 : 1) * TOW_SPEED * 2 / span;
        course.x = sz * lateral;
        course.z = -sx * lateral;
        return false;
      }
    }
    // After a shove, the spindle can coast through a rack well before the
    // commanded course reaches it. Check both paths against the same horizon.
    if (!departing) consider(row, tow.vx, tow.vz, 5, bodyRadius, true);
    consider(row, course.x, course.z, 5, bodyRadius);
  }
  course.x += offsetX;
  course.z += offsetZ;
  return urgent;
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
  let released = false, broken, stick;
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
  let warning, lastContactAvoidance;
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
      + ` impacts=[${impacts}] lastContactAvoidance=${lastContactAvoidance ?? 'none'} warning=${warning}`;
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
      const ship = player(), line = !released && playerTetherLink(state);
      const matchLoad = line && (line.nearBreakWarned || towContactBeforeSample(ship, state.entities.get(line.targetId), tick));
      const easing = matchLoad || line?.loadRatio > .5;
      if (!easing && stick && tick % STICK_TICKS && lastShip === ship && lastShip?.alive
          && (released || (lastLoad?.alive && state.entities.get(lastLoad.id) === lastLoad))) return stick;
      const load = released ? ship : actor(SPINDLE), goal = targetId && actor(targetId);
      const lost = !ship?.alive ? 'pilot' : !load?.alive ? SPINDLE : targetId && !goal?.alive ? targetId : null;
      if (lost) throw new Error(`47-A lost ${lost} ${status()}`);
      lastShip = ship;
      if (!released) lastLoad = load;
      lastGoal = goal;
      // Neutral holds the ship against the coasting load. Instead close the
      // opening gap while the tension gauge climbs, then resume the course.
      if (easing) {
        const rx = load.pos.x - ship.pos.x, rz = load.pos.z - ship.pos.z;
        let dx = rx, dz = rz, effort = .25;
        if (matchLoad) {
          if (!line.nearBreakWarned) lastContactAvoidance = tick;
          // Match both velocity components. A fast crossing can have zero
          // radial speed, yet pull the rope taut on the far side in one tick.
          // Only close the free space between the hulls, at most at tow speed.
          const span = Math.hypot(rx, rz);
          const touch = ship.radius + load.radius;
          const gap = Math.max(0, span - touch);
          const seconds = LINE_ENVELOPE.warningTicks * SIM_DT;
          const close = Math.min(TOW_SPEED, gap / seconds) / (span || 1);
          const vx = load.vel.x - ship.vel.x, vz = load.vel.z - ship.vel.z;
          dx = vx + rx * close;
          dz = vz + rz * close;
          // If the closing hulls will pass clear during the warning, spend thrust
          // damping sideways slip. Keep the outward brake for a collision course.
          const alongLine = rx * dx + rz * dz;
          if (alongLine < 0) {
            const speed2 = vx * vx + vz * vz;
            const cross = rx * vz - rz * vx;
            if (-(rx * vx + rz * vz) <= seconds * speed2 && cross * cross > touch * touch * speed2) {
              const radial = alongLine / (span * span);
              dx -= rx * radial;
              dz -= rz * radial;
            }
          }
          // A rock can be behind the tow midpoint but still between pilot and spindle.
          // Cap the closing velocity at its face, keeping the tangential correction.
          let excess = 0, cutX = 0, cutZ = 0;
          function clipAgainst(body, radius) {
            const x = body.pos.x - ship.pos.x, z = body.pos.z - ship.pos.z;
            const along = x * rx + z * rz;
            if (along <= 0 || along >= span * span) return;
            const reach = ship.radius + radius;
            if (Math.abs(x * rz - z * rx) >= reach * span) return;
            const distance = Math.hypot(x, z);
            const inward = ((ship.vel.x + dx - (body.vel?.x ?? 0)) * x + (ship.vel.z + dz - (body.vel?.z ?? 0)) * z) / distance;
            const over = inward - Math.max(0, distance - reach) / seconds;
            if (over > excess) {
              excess = over;
              cutX = x * over / distance;
              cutZ = z * over / distance;
            }
          }
          for (const rock of entityIndexLane(state, 'asteroids') ?? state.entityList) {
            if (rock.type !== 'asteroid' || !rock.alive || rock.collides === false || rock.physicsBody === false) continue;
            clipAgainst(rock, rock.physicsBody?.radius ?? rock.radius);
          }
          // Racks are solid even during the scavenger beat, before handoff.
          for (const row of state.world?.dressing?.rows ?? []) {
            if (isSolidDressingRow(row)) clipAgainst(row, modelTruthPlanarRadius(row));
          }
          dx -= cutX;
          dz -= cutZ;
          effort += Math.min(.5, Math.max(0, Math.hypot(dx, dz) - TOW_SPEED) / (4 * TOW_SPEED));
        }
        const scale = effort / (Math.hypot(dx, dz) || 1);
        stick = null;
        return { ...input, moveX: dx * scale, moveZ: dz * scale };
      }
      if (state.scenario?.active?.activeBeatId === 'resolution_branch') metrics.tow = status();
      const handoff = goal && state.scenario?.enteredBeatIds?.includes('recovery_tug');
      const waiting = state.scenario?.safeOpening?.response === 'refuse' && !metrics.hostileCombatFire;
      const target = handoff ? goal.pos : waiting ? flank : metrics.hostileCombatFire ? cover : start;
      // Fly the midpoint of the pair. Aiming the spindle at the tug's
      // centre drives the leading ship straight through its occupied berth.
      // Steer the geometric midpoint but counter the pair's momentum.
      // A 35-ton ship swinging around the 960-ton spindle is not a reversal.
      const share = !released && metrics.hostileCombatFire ? ship.mass / (ship.mass + load.mass) : .5;
      const tow = { x: (ship.pos.x + load.pos.x) / 2, z: (ship.pos.z + load.pos.z) / 2,
        vx: load.vel.x + (ship.vel.x - load.vel.x) * share,
        vz: load.vel.z + (ship.vel.z - load.vel.z) * share };
      const dx = target.x - tow.x, dz = target.z - tow.z;
      const distance = Math.hypot(dx, dz);
      // Cross the sector at cruise once the handoff opens. Start slowing
      // five seconds out so both ends settle short of the occupied berth.
      const berth = handoff && goal.collides !== false;
      const standOff = handoff ? (berth ? 96 : 0) : 24;
      // Keep steering the pair around the solid receiver, but do not park
      // before the trailing spindle reaches it. The contract measures the load.
      const loadDistance = berth ? Math.hypot(target.x - load.pos.x, target.z - load.pos.z) : 0;
      const gap = Math.max(0, Math.max(distance, loadDistance) - standOff);
      const speed = Math.min(waiting ? 6 : handoff ? TOW_SPEED * 2 : TOW_SPEED, gap / 5);
      // Use the pad brake to spend shared overspeed. Never brake the ship
      // against a load moving the other way or a line already under strain.
      const together = !released && metrics.hostileCombatFire && ship.vel.x * load.vel.x + ship.vel.z * load.vel.z > 0;
      const overspeed = together && Math.hypot(tow.vx, tow.vz) > Math.max(speed, TOW_SPEED) * 1.5;
      const approach = speed / (distance || 1);
      const cruiseX = dx * approach, cruiseZ = dz * approach;
      const course = { x: cruiseX, z: cruiseZ };
      let urgent = false;
      if (!released && metrics.hostileCombatFire) {
        const radius = Math.hypot(tow.x - ship.pos.x, tow.z - ship.pos.z) + Math.max(ship.radius, load.radius);
        urgent = clearTowCourse(state, tow, radius, course, ship, load);
      }
      // Even 1 WU/s of drift carries the pair 90 WU between the last two
      // beats. Hold the pad brake at berth unless traffic calls for a dodge.
      const avoiding = course.x !== cruiseX || course.z !== cruiseZ;
      if (!avoiding && (overspeed || (berth && together && !gap))) {
        stick = { ...input, moveX: 0, moveZ: 0, brake: true };
        return stick;
      }
      let vx = course.x - tow.vx, vz = course.z - tow.vz;
      // After a shove the pilot can end up behind the spindle. Slide around
      // its nearer shoulder instead of continually pushing into the load.
      if (!released && handoff && gap && !avoiding) {
        const x = ship.pos.x - load.pos.x, z = ship.pos.z - load.pos.z;
        const span = Math.hypot(x, z);
        if (dx * x + dz * z < 0 && span <= ship.radius + load.radius + speed * STICK_TICKS * SIM_DT) {
          // The destination picks the side. Momentum affects only how hard to turn.
          const slip = (x * tow.vz - z * tow.vx) / span;
          const tangent = ((x * dz - z * dx < 0 ? -speed : speed) - slip) / span;
          vx = -z * tangent;
          vz = x * tangent;
        }
      }
      const error = Math.hypot(vx, vz);
      const scale = error < 2 ? 0 : Math.min(urgent ? 1 : .28, .15 + error / 170) / error;
      stick = { ...input, moveX: vx * scale, moveZ: vz * scale };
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
