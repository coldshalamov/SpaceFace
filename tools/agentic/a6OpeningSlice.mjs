// §22 A6 — the opening slice, played on the default route (build_map.md §22.3 row A6).
//
// One scenario, seed 4242, no debug spawns, no mission-fail. The pilot drives the real
// production system set through the player input contract (input axes/actions, the massline
// command packet, nav.autopilot) and the same dock/economy service seams the browser UI calls,
// and asserts the beats in order:
//
//   raid -> a throw that kills -> cargo or wreck collected -> patrol in frame
//        -> dock -> Swing Drive bought from the first-haul offer -> undock with it fitted
//
// The fiction: the Hitch cannot joust the raid's Hornets (500 ehp vs 195), so the honest play
// is the fantasy itself — tether the lightest raider, swing it taut, release it into a kill,
// hoover the field under the answering patrol's cover, hot-dock when the hull is going, and
// spend the sweep on the Swing Drive S that Helios keeps on the first-haul rack.
//
// Run: node tools/agentic/a6OpeningSlice.mjs   (exit 1 on any missed beat)
// Test: node --test test/wave-a6-opening-slice.test.mjs

import { createAuthoritativeRuntime } from '../../src/runtime/createAuthoritativeRuntime.js';
import { getNodeSystemFactoryTable } from '../../src/runtime/nodeSystemFactoryTable.js';
import * as THREE from '../../node_modules/three/build/three.module.js';
import { resolveDockDeny } from '../../src/ui/dockDenyBanner.js';
import { buildSlotList, makeShipEntitySpec, fittingsFromDefaultModules } from '../../src/systems/ships.js';
import { SHIPS } from '../../src/data/ships.js';
import { MODULES } from '../../src/data/modules.js';
import { NEW_GAME } from '../../src/data/newGameDefaults.js';
import { solveCadenceRelease } from '../../src/combat/masslineReleaseGeometry.js';
import { PLOUGH_FLIGHT_TICKS } from '../../src/combat/ploughFlight.js';
import { isMasslineLatchedPickup } from '../../src/systems/mining.js';
import { isFairGame } from '../../src/systems/scannerReadModel.js';
import { readCadencePair } from '../../src/systems/masslineControlLaw.js';
import { HAUL } from '../../src/data/haul.js';

const DT = 1 / 60;
const ASPECT = 16 / 9, FOV = 50, TILT = 60;
const SEED = 4242;
const STATION = 'station_helios';
const SWING_DRIVE = 'mod_swing_drive_s';
const FIRST_HAUL_PRICE = MODULES.find(m => m.id === SWING_DRIVE).shopOffers[STATION].price;
const BEAT_ORDER = ['raid', 'throw_kill', 'collect', 'patrol_in_frame', 'dock', 'buy_fit', 'undock_fitted'];

function camForFocus(focus, zoom) {
  const tilt = (TILT * Math.PI) / 180;
  const c = new THREE.PerspectiveCamera(FOV, ASPECT, 1, 14000);
  c.position.set(focus.x, Math.sin(tilt) * zoom, focus.z - Math.cos(tilt) * zoom);
  c.lookAt(focus.x, 0, focus.z);
  c.updateMatrixWorld(true); c.updateProjectionMatrix();
  return c;
}
function inFrame(cam, p) {
  const v = new THREE.Vector3(p.x, 0, p.z).project(cam);
  return Math.abs(v.x) <= 1.001 && Math.abs(v.y) <= 1.001 && v.z >= -1 && v.z <= 1;
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// A shelved far actor is a real hull in space but a kinematic-frozen one: its mirrored vel
// is the row's last measured drift, not motion it is doing now — and it carries no live
// collider, so a freed hull flies straight through it. Read it as static and never cut on
// it: walking a ghost's stale velocity forward spends the catch on a meeting that never was.
const SHELF_TIERS = new Set(['S2_ABSTRACT', 'S3_DORMANT', 'S4_AGGREGATE']);
const shelfFrozen = (e) => !!(e && e.activity && SHELF_TIERS.has(e.activity.simTier));

// Save the captured hull for a substantial target. A scout drone can
// dodge during the flight and takes the pilot off the main encounter.
const AIMABLE = new Set(['ship', 'asteroid', 'station', 'wreck', 'payload']);
const CUT_SPEED = 150;

// The Rope releases immediately. Use its actual exit vector and swept
// hulls, not a second orbit predictor. A ship can dodge a long flight.
export function firstHitScan(payload, entities, playerId, hostile) {
  const speed = Math.hypot(payload.vel.x, payload.vel.z);
  if (speed < CUT_SPEED) return null;
  let first = null, droneAt = Infinity;
  for (const e of entities) {
    if (!e?.pos || e.alive === false || e.collides === false || e.id === playerId || e.id === payload.id
        || (e.type !== 'drone' && !AIMABLE.has(e.type)) || shelfFrozen(e) || dist(e.pos, payload.pos) > 2200) continue;
    const c = solveCadenceRelease(payload, e, { horizon: 2.5 });
    if (!c.onSolution || (first && first.c.impactTime <= c.impactTime)) continue;
    // A scout still deflects the throw if we cross its hull before the intended hit.
    if (e.type === 'drone') droneAt = Math.min(droneAt, c.impactTime);
    else first = { e, c };
  }
  if (!first || droneAt < first.c.impactTime) return null;
  const { e, c } = first;
  // A passing freighter or patrol blocks the shot. Keep swinging until the
  // path clears instead of throwing at it or aiming through it.
  if (e.type === 'ship' && !hostile?.(e)) return null;
  // The cut arrives on the next simulation tick. Do not drop the load
  // for a meeting already in progress by the time the pilot lets go.
  if (c.impactTime <= DT) return null;
  // Drifting wrecks and powered craft can both change course before arrival.
  if (e.type !== 'asteroid' && e.type !== 'station' && c.impactTime > 0.5) return null;
  // A grazing impact loses too little speed to be a useful throw.
  return c.clearance >= (payload.radius + e.radius) / 3 ? first : null;
}

const WATCHED_EVENTS = [
  'encounter:spawned', 'tether:attached', 'tether:detached', 'tether:broke', 'tether:broken',
  'tether:released', 'tether:cut', 'tether:whipImpact', 'tether:releaseRated', 'tether:nearBreak', 'entity:killed',
  'combat:damage', 'loot:collected', 'cargo:itemAdded', 'cargo:changed', 'dock:range',
  'dock:docked', 'dock:undocked', 'module:purchased', 'module:equipped', 'economy:chargeCredits',
  'economy:saleExecuted', 'law:incidentOpened', 'law:dispatchStarted', 'law:incidentResolved',
  'law:responseDeferred', 'law:distressRaised', 'heat:changed',
  'massline:releaseCancelled', 'tether:latchDenied', 'tether:cutDenied',
  'massline:throw', 'economy:grantCredits', 'combat:fire',
  'economy:cargoSold', 'mission:failed', 'encounter:resolved', 'salvage:completed',
  'pickup:collected', 'world:playerRelocated',
];

/** Live law responders: incident-assigned plus anything already running enforcement AI. */
function lawResponders(state) {
  const out = [];
  const law = state.lawSecurity || {};
  for (const inc of Object.values(law.incidents || {})) {
    for (const rid of inc.responderIds || []) {
      const e = state.entities.get(rid);
      if (e && e.alive !== false && e.pos) out.push(e);
    }
  }
  for (const e of state.entityList || []) {
    if (e && e.alive !== false && e.pos && e.type === 'ship' && e.data && e.data.ai
      && (e.data.ai.motive === 'law_enforcement' || e.data.ai.witnessRole || e.data.ai.securityTargetId != null)
      && !out.includes(e)) out.push(e);
  }
  return out;
}

/**
 * Play the opening slice to completion. Returns { beats, ordered, phase, events, credits }.
 * `beats` is the ordered beat log ({name, t}); `ordered` is true only when every required beat
 * fired in BEAT_ORDER sequence; `phase` is 'done' on full success or the fail_* stop reason.
 */
export async function runOpeningSliceA6({ seed = SEED, verbose = false, maxSimSeconds = 14 * 60, stopAfterBeat = null } = {}) {
  const log = verbose ? (...a) => console.log(...a) : () => {};
  const lookup = getNodeSystemFactoryTable();
  // The DOM input adapter is a no-op in this headless slice: the pilot publishes the same
  // normalized command packet the input grammar would (playthroughPilots convention).
  lookup.set('input', { name: 'input', init() {}, update() {}, destroy() {} });
  const runtime = await createAuthoritativeRuntime({
    profileId: 'production', nodeSafeOnly: true, seed, systemLookup: lookup,
    exclusions: ['input:no-op-headless'],
  });
  const { state, bus } = runtime;

  const events = [];
  const shipIds = new Set(); // which of the damaged bodies were ships, for the caller to read
  const lostInSwing = p => p.id === payloadId
    && (p.killerId == null || p.killerId === payloadId || p.killerId === playerId)
    && (p.provenance?.kind === 'collision' || p.provenance?.weaponId === 'massline');
  for (const ev of WATCHED_EVENTS) bus.on(ev, p => {
    events.push({ t: state.simTime, ev, p: bus.snapshotPayload(ev, p) });
    if (ev === 'combat:damage' && state.entities.get(p?.targetId)?.type === 'ship') shipIds.add(p.targetId);
  });

  // D60 writer attribution: wrap every system's update and flag the one that moves the
  // player >300 u in a single call — the silent teleport leaves no event trail, but the
  // per-system pos diff names the owner outright. Verbose-only; zero cost in CI.
  if (verbose) {
    for (const name of lookup.keys()) {
      const sys = runtime.getSystem(name);
      if (!sys || typeof sys.update !== 'function' || sys.update._d60Wrapped) continue;
      const orig = sys.update.bind(sys);
      const wrapped = function (dt, s) {
        const pl = s && s.entities && state.playerId != null ? s.entities.get(state.playerId) : null;
        const bx = pl && pl.pos ? pl.pos.x : null, bz = pl && pl.pos ? pl.pos.z : null;
        const w0 = s && s.world || {};
        const fo0 = w0.frameOrigin ? { x: w0.frameOrigin.x, z: w0.frameOrigin.z } : null;
        const seq0 = w0.frameOriginSeq;
        const r = orig(dt, s);
        if (bx != null && pl && pl.pos) {
          const jumped = Math.hypot(pl.pos.x - bx, pl.pos.z - bz);
          if (jumped > 300) {
            const fo1 = w0.frameOrigin || {};
            const dx = pl.pos.x - bx, dz = pl.pos.z - bz;
            const odx = fo1.x - (fo0 ? fo0.x : 0), odz = fo1.z - (fo0 ? fo0.z : 0);
            log(`  !!WRITER=${name} t=${(state.simTime || 0).toFixed(2)} moved player ${jumped.toFixed(0)}u (${bx.toFixed(0)},${bz.toFixed(0)}) -> (${pl.pos.x.toFixed(0)},${pl.pos.z.toFixed(0)}) vel=${JSON.stringify(pl.vel)}`
              + ` frameOrigin=(${fo0 ? `${fo0.x.toFixed(0)},${fo0.z.toFixed(0)}` : '?'})->(${fo1.x},${fo1.z}) seq=${seq0}->${w0.frameOriginSeq} jumpΔ=(${dx.toFixed(0)},${dz.toFixed(0)}) originΔ=(${odx.toFixed(0)},${odz.toFixed(0)}) jump−originΔ=(${(dx - odx).toFixed(0)},${(dz - odz).toFixed(0)})`);
          }
        }
        return r;
      };
      wrapped._d60Wrapped = true;
      try { sys.update = wrapped; } catch (_) { /* frozen system — skip */ }
    }
  }
  // Full-fidelity tap for the position-jump hunt: record every emission verbatim so the
  // teleport cause can't hide behind the watch list. Verbose-only so the fixture stays lean.
  if (verbose) {
    const origEmit = bus.emit.bind(bus);
    bus.emit = (name, payload) => {
      events.push({ t: state.simTime, ev: `*${name}`, p: payload });
      return origEmit(name, payload);
    };
  }

  // boot to flight — the same new-game route as the live default
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.settings.gameplay.aiBackend = 'sg06-tactical';
  state.settings.gameplay.tutorialHints = false;
  if (!state.input.actions) state.input.actions = {};
  state.player.credits = NEW_GAME.credits;
  const shipsSys = runtime.getSystem('ships');
  shipsSys.newGame();
  const player0 = runtime.spawn(makeShipEntitySpec(NEW_GAME.shipId, {
    team: 0, factionId: 'faction_free', isPlayer: true, player: state.player,
    fittings: fittingsFromDefaultModules(NEW_GAME.shipId, NEW_GAME.fittedModules || []),
    pos: { x: 0, z: 0 }, rot: 0,
  }));
  state.playerId = player0.id;
  // Mirror bootstrapScene's post-spawn step: recomputeActiveShip emits
  // ship:cargoCapChanged so player.cargo.capVolume tracks the hull's derived hold
  // (250 on the Hitch) instead of sitting at the createGameState default of 40 —
  // a 40-unit hold silently starves the collect beat and shortfalls the buy.
  if (typeof shipsSys.recomputeActiveShip === 'function') shipsSys.recomputeActiveShip();
  const world = runtime.getSystem('world');
  if (typeof world.newGame === 'function') world.newGame();
  const econ0 = runtime.getSystem('economy');
  if (econ0 && typeof econ0.newGame === 'function') econ0.newGame();
  world.enterSector('sector_helios_prime', {});
  bus.emit('game:started', {});
  await runtime.getSystem('physics').prepareBackend(state, { reset: true });
  runtime.runTicks(60, DT);

  // D60 sub-step attribution: the per-system trap named `physics`; now name the sub-step.
  // Wraps the physics system's sg02-branch methods and, once the owner resolves, its internals
  // (world.step vs the post passes) so a one-tick million-unit write is attributed exactly.
  if (verbose) {
    const physSys = runtime.getSystem('physics');
    const wrapPos = (obj, method, label) => {
      if (!obj || typeof obj[method] !== 'function' || obj[method]._d60) return;
      const orig = obj[method].bind(obj);
      const w = function (...args) {
        const pl = state.entities && state.playerId != null ? state.entities.get(state.playerId) : null;
        const bx = pl && pl.pos ? pl.pos.x : null, bz = pl && pl.pos ? pl.pos.z : null;
        const r = orig(...args);
        if (bx != null && pl && pl.pos) {
          const j = Math.hypot(pl.pos.x - bx, pl.pos.z - bz);
          if (j > 300) log(`  !!SUBSTEP=${label} moved player ${j.toFixed(0)}u (${bx.toFixed(0)},${bz.toFixed(0)}) -> (${pl.pos.x.toFixed(0)},${pl.pos.z.toFixed(0)})`);
        }
        return r;
      };
      w._d60 = true;
      try { obj[method] = w; } catch (_) {}
    };
    for (const m of ['_syncSg02FrameOrigin', '_queueSectorFenceImpulses', '_syncSg02DynamicAuthorityEntities',
      '_reconcileCombatPhysicsBeforeStep', 'step', 'collectPickups', 'sweepProjectiles', 'updateDockRange',
      '_syncDynamicSpatialHash', 'integrate', 'collide']) {
      wrapPos(physSys, m, `physics.${m}`);
    }
    const armOwnerWrap = () => {
      const owner = physSys && physSys._sg02;
      if (!owner) return false;
      for (const m of ['_applyAttachmentSprings', '_readPostStepKinematics', '_applyStructuralGive',
        '_enforcePlane', '_clampSpeed', '_canonicalizeManualSpringBody', '_syncEntityFromKinematics',
        '_applyCommand', '_maybeResyncBodyPose', '_syncRecord', '_createRecord', '_applyProjectileContinuation',
        'syncFromEntities', 'syncFromEntityLayers']) {
        wrapPos(owner, m, `sg02.${m}`);
      }
      if (owner.world && typeof owner.world.step === 'function' && !owner.world.step._d60) {
        wrapPos(owner.world, 'step', 'rapier.world.step');
      }
      return true;
    };
    if (!armOwnerWrap()) {
      // owner resolves on a promise — poll until present (bounded)
      let tries = 0;
      const t = setInterval(() => { if (armOwnerWrap() || ++tries > 600) clearInterval(t); }, 50);
    }
  }

  const playerId = state.playerId;
  const player = state.entities.get(playerId);
  const input = state.input;
  input.actions = input.actions || {};

  // ---- helpers ---------------------------------------------------------------
  const shipsNear = (r) => (state.entityList || []).filter(e =>
    e && e.alive !== false && e.type === 'ship' && e.id !== playerId && e.pos && dist(e.pos, player.pos) < r);
  // Law responders are cover, not targets: every patrol answer comes in on team 1
  // with no friendly marker, so the raw team check would count the rescue as a
  // threat — the pilot could shoot the law (assault -> wanted heat -> warrant
  // hunter -> dock fine) and the "pocket clear" test could never empty. A law hull
  // only counts hostile when it has genuinely turned on the player: a warrant
  // hunter, or a responder assigned the player as its security target.
  let lawIds = new Set();
  const comesForPilot = (e) => {
    const ai = e.data && e.data.ai;
    return !!ai && (ai.motive === 'wanted_warrant' || ai.securityTargetId === playerId);
  };
  const isHostileToPlayer = (e) => {
    const ai = e.data && e.data.ai;
    if (comesForPilot(e)) return true;
    if (lawIds.has(e.id)) return false;
    // A raider that has broken off is no threat, and the game marks it so. Shooting it in the back is
    // the pilot's own crime: the law then hunts him and the station shuts its berth.
    if (ai && ai.pirateDisengaged === true && ai.passive === true) return false;
    // Ask what the target panel asks. Reading the team alone took passing traffic for raiders.
    return isFairGame(e, player.team, state);
  };
  const raiders = () => shipsNear(3000).filter(e =>
    (e.data && e.data.ai && e.data.ai.encounterRole === 'raider') || (isHostileToPlayer(e) && e.data && e.data.ai));
  const helios = () => (state.entityList || []).find(e => e && e.alive !== false && e.type === 'station'
    && e.data && e.data.stationId === STATION);

  function steerTo(target, opts = {}) {
    const pos = target && (target.pos || target);
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) { clearAutopilot(); return Infinity; }
    const d = dist(player.pos, pos);
    const pass = passBystander(target, pos, d);
    state.nav.autopilot = {
      active: true, targetEntityId: pass ? null : target.id ?? null,
      target: pass || (target.id != null ? null : { x: pos.x, z: pos.z }),
      label: 'a6', arrivalRadius: pass ? 10 : opts.arrivalRadius ?? 30, status: 'cruise',
    };
    return d;
  }
  // Where the ship is drifting right now, for the moments nobody is steering it.
  function driftPoint() {
    const vx = player.vel?.x || 0, vz = player.vel?.z || 0, v = Math.hypot(vx, vz);
    return v < 5 ? null : { x: player.pos.x + vx / v * 400, z: player.pos.z + vz / v * 400 };
  }
  // A raider on a line sweeps a wide circle, and it needs a rock to hit. Pick open space in front of
  // the nearest rock, with nobody else in the circle. The pilot tows it there, then winds it up.
  let spot = null;
  const SWING_ROOM = HAUL.swingLength + 110;
  const crowded = (p, room) => (state.entityList || []).some(e => e && e.alive !== false && e.type === 'ship'
    && e.id !== playerId && e.id !== payloadId && e.pos && !isHostileToPlayer(e)
    && dist(e.pos, p) < room + (e.radius || 12));
  // The nearest bystander within `room` of the pilot, now or a second from now.
  function bystanderNear(room) {
    let best = null, bd = Infinity;
    for (const e of shipsNear(room + 400)) {
      if (e.id === payloadId || isHostileToPlayer(e)) continue;
      const vx = (e.vel?.x || 0) - (player.vel?.x || 0), vz = (e.vel?.z || 0) - (player.vel?.z || 0);
      const now = dist(e.pos, player.pos);
      const soon = dist({ x: e.pos.x + vx, z: e.pos.z + vz }, player.pos);
      const d = Math.min(now, soon) - (e.radius || 12);
      if (d < room && d < bd) { bd = d; best = e; }
    }
    return best;
  }
  // A thrown hull carries on through what it meets, so nobody may be anywhere along its flight.
  function throwEndangers(payload) {
    const r = payload.radius || 8;
    return (state.entityList || []).some(e => {
      if (!e || e.alive === false || e.type !== 'ship' || e.id === playerId || e.id === payloadId || !e.pos
        || isHostileToPlayer(e)) return false;
      const x = e.pos.x - payload.pos.x, z = e.pos.z - payload.pos.z;
      const vx = payload.vel.x - (e.vel?.x || 0), vz = payload.vel.z - (e.vel?.z || 0);
      const at = Math.max(0, Math.min(3, (x * vx + z * vz) / (vx * vx + vz * vz || 1)));
      return Math.hypot(x - vx * at, z - vz * at) < r + (e.radius || 12) + 20;
    });
  }
  function swingSpot() {
    if (spot && state.entities.get(spot.rockId)?.alive !== false && !crowded(spot, SWING_ROOM - 40)) return spot;
    spot = null;
    let bd = Infinity;
    for (const rock of state.entityList || []) {
      if (!rock || rock.type !== 'asteroid' || rock.alive === false || !rock.pos || shelfFrozen(rock) || (rock.radius || 0) < 14) continue;
      const far = dist(rock.pos, player.pos);
      if (far > 2600) continue;
      for (let k = 0; k < 8; k++) {
        const a = Math.atan2(player.pos.z - rock.pos.z, player.pos.x - rock.pos.x) + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * Math.PI / 4;
        const r = rock.radius + 260;
        const p = { x: rock.pos.x + Math.cos(a) * r, z: rock.pos.z + Math.sin(a) * r, rockId: rock.id };
        const d = dist(p, player.pos);
        if (d < bd && !crowded(p, SWING_ROOM)) { bd = d; spot = p; }
      }
    }
    return spot;
  }
  // Somebody else's ship on the line to the target gets flown around. Ramming one is a crime, and
  // it is not how a pilot flies through a harbour. Returns the point beside it, or null.
  // Once round one side of a ship, keep to that side. If that leads nowhere for eight seconds, try the other.
  let passing = { id: null, side: 1, since: 0 };
  function passBystander(target, pos, d, seconds = 2.2) {
    const speed = Math.hypot(player.vel?.x || 0, player.vel?.z || 0);
    const look = Math.min(d, Math.max(140, speed * seconds));
    if (d < 1) return null;
    const ux = (pos.x - player.pos.x) / d, uz = (pos.z - player.pos.z) / d;
    let best = null, nearest = Infinity;
    for (const e of shipsNear(look + 120)) {
      // The ship being flown to counts too: pull up beside a patrol, never through it.
      if (e.id === payloadId || isHostileToPlayer(e)) continue;
      const ex = e.pos.x - player.pos.x, ez = e.pos.z - player.pos.z;
      const eta = Math.max(0, ex * ux + ez * uz) / Math.max(60, speed);
      const x = ex + (e.vel?.x || 0) * eta, z = ez + (e.vel?.z || 0) * eta;
      const along = x * ux + z * uz, across = x * -uz + z * ux;
      const room = (player.radius || 8) + (e.radius || 12) + (state.player.tether?.active ? 95 : 35);
      if (along < -10 || along > look || Math.abs(across) > room || along >= nearest) continue;
      nearest = along;
      best = { id: e.id, x, z, across, room };
    }
    if (!best) return null;
    const now = state.simTime;
    if (best.id !== passing.id) passing = { id: best.id, side: best.across > 0 ? -1 : 1, since: now };
    else if (now - passing.since > 8) passing = { id: best.id, side: -passing.side, since: now };
    // Aim past its shoulder, not level with it, or the autopilot brakes to a stop beside it.
    const wide = passing.side * (best.room + 25), past = best.room;
    return { x: player.pos.x + best.x - uz * wide + ux * past, z: player.pos.z + best.z + ux * wide + uz * past };
  }
  function clearAutopilot() {
    state.nav.autopilot = { active: false, target: null, targetEntityId: null, label: '', arrivalRadius: 36, status: 'idle' };
  }
  function masslineCmd(cmd) {
    input.actions.massline = Object.assign({
      phase: 'idle', latch: false, cut: false, lineControl: false, lineLength: 0,
      reelIn: 0, payOut: 0, orbitDirection: 0, pump: false, buffered: false, source: null,
    }, cmd);
    input.actions.tetherFire = !!cmd.latch;
  }
  const masslineIdle = () => masslineCmd({});
  function aimAndFire(tgt, range) {
    // Wanted or not, this pilot runs from a patrol. Trading shots with it turns a fine into a warrant.
    if (tgt?.data?.ai?.lawful === true) return;
    const d = dist(tgt.pos, player.pos);
    const hv = tgt.vel || { x: 0, z: 0 };
    const lead = d / 320; // pulse_laser_s projectile speed
    input.aimAngle = Math.atan2(tgt.pos.z + hv.z * lead - player.pos.z, tgt.pos.x + hv.x * lead - player.pos.x);
    state.player.targetId = tgt.id;
    input.fireGroup = 1;
    // Nobody else's hull may stand in the lane, this side of the mark or as far past it as a miss flies.
    const ux = Math.cos(input.aimAngle), uz = Math.sin(input.aimAngle);
    input.fire = d < range && !shipsNear(1500).some(e => {
      if (e.id === tgt.id || isHostileToPlayer(e)) return false;
      const ex = e.pos.x - player.pos.x, ez = e.pos.z - player.pos.z;
      return ex * ux + ez * uz > 0 && Math.abs(ez * ux - ex * uz) < (e.radius || 12) + 25;
    });
    return d;
  }

  // What the thrown payload should meet. The release solver has a 6 s contact horizon, so the
  // aim must sit within ~6×relativeSpeed of the PAYLOAD — the nearest aimable body wins.
  let pinnedAimId = null;
  function throwAimTarget() {
    const payload = payloadId != null ? state.entities.get(payloadId) : null;
    const ref = (payload && payload.pos) || player.pos;
    const cur = pinnedAimId != null ? state.entities.get(pinnedAimId) : null;
    if (cur && cur.alive !== false && !shelfFrozen(cur) && dist(cur.pos, ref) < 1400) return cur;
    pinnedAimId = null;
    // Prefer a STATIC body — a manoeuvring ship aim keeps the turn tracker degraded.
    const STATIC = new Set(['asteroid', 'station', 'wreck']);
    let best = null, bd = Infinity;
    for (const e of state.entityList || []) {
      if (!e || e.alive === false || e.id === player.id || e.id === payloadId) continue;
      if (!e.pos || !STATIC.has(e.type)) continue;
      if (shelfFrozen(e)) continue; // a kinematic ghost is not cover — the throw flies through it
      if ((e.mass || 0) < 100 && (e.radius || 0) < 12) continue;
      const d = dist(e.pos, ref);
      if (d < bd && d < 2200) { bd = d; best = e; }
    }
    if (!best) {
      for (const e of state.entityList || []) {
        if (!e || e.alive === false || e.id === player.id || e.id === payloadId) continue;
        if (!e.pos || !AIMABLE.has(e.type)) continue;
        if (shelfFrozen(e)) continue;
        if ((e.mass || 0) < 100 && (e.radius || 0) < 12) continue;
        const d = dist(e.pos, ref);
        if (d < bd && d < 1200) { bd = d; best = e; }
      }
    }
    if (best) pinnedAimId = best.id;
    return best;
  }

  function tryEmergencyDock() {
    // docking is the honest escape — only when the hull is actually going. The patrol beat
    // logs before this runs each tick, so beat order survives a hot landing.
    if ((player.hull || 0) >= 60) return false;
    if (!beats.some(b => b.name === 'patrol_in_frame')) return false;
    const inR = events.slice().reverse().find(e => e.ev === 'dock:range');
    if (!(inR && inR.p && inR.p.inRange && inR.p.stationId === STATION)) return false;
    const deny = resolveDockDeny(state, STATION);
    if (deny) return false;
    clearAutopilot();
    state.ui.docked = true; state.ui.dockedStationId = STATION;
    bus.emit('dock:attempt', { stationId: STATION });
    bus.emit('dock:docked', { stationId: STATION });
    beat('dock', { hot: true });
    return true;
  }

  // ---- phase machine -----------------------------------------------------------
  const beats = [];
  const holdQty = () => Object.values(state.player.cargo?.items || {}).reduce((sum, qty) => sum + (Number(qty) || 0), 0);
  let holdAtKill = 0;
  const beat = (name, extra) => {
    if (name === 'throw_kill') holdAtKill = holdQty();
    beats.push({ name, t: state.simTime, ...(extra || {}) }); log(`BEAT ${name} @${state.simTime.toFixed(1)}`, extra || '');
  };
  let phase = 'wait_raid';
  let lastPhase = phase;
  // A fragile wreck can be destroyed by the physics contact before the
  // whip observer can report it. Retain only contacts of this throw.
  const struckAt = new Map();
  const throws = [];
  let attempt;
  bus.on('physics:impact', ({ aId, bId, contactAdmitted, preSolveClosingSpeed }) => {
    if (phase !== 'post_throw' || payloadId == null) return;
    if (aId === payloadId) struckAt.set(bId, state.simTime);
    if (bId === payloadId) struckAt.set(aId, state.simTime);
    // Keep only scalars from the pooled receipt. A ricochet can hit another
    // hull later, so the first contact cannot stand in for the kill.
    const id = aId === payloadId ? bId : bId === payloadId ? aId : null;
    if (contactAdmitted && id != null && attempt?.payload === payloadId && !attempt.contact) {
      attempt.contact = { atS: state.simTime, id, closingWUPerS: preSolveClosingSpeed };
    }
  });
  let swingTurn = 0, winding = false;
  let payloadId = null, haulerId = null, swingStart = null, throwTries = 0;
  let docked = false, bought = false, collectTargetId = null, resumePhase = null, lastPos = null;
  let lastFrameOrigin = null, lastAct = null, sweepCovered = false, flyMin = null;
  // Zero-accept embargo: a target parked in contact range that yields nothing for a few
  // seconds is uncollectable (hold volume full, forbidden cargo class, dry pool the value
  // filter misjudged). A real pilot doesn't park on a container that won't open — strike
  // it off the sweep and move to the next one. Keyed on entity id, one-shot per run.
  const uncollectable = new Map();
  let dwellId = null, dwellSince = 0, dwellValue = 0;
  let killPos = null, expectedVictimId = null, releasedAt = null;
  let phaseStart = state.simTime;

  const MAX_TICKS = Math.round(maxSimSeconds * 60);
  for (let i = 0; i < MAX_TICKS && phase !== 'done'; i++) {
    // B10 bounded vehicle: stop one tick after the named beat lands. The full-slice
    // verdict below still requires every beat, so an early stop never reads ordered.
    if (stopAfterBeat != null) {
      let landed = false;
      for (const b of beats) if (b.name === stopAfterBeat) { landed = true; break; }
      if (landed) break;
    }
    const t = state.simTime;
    lawIds = new Set(lawResponders(state).map(e => e.id));
    masslineIdle();
    input.fire = false;
    // the DOM adapter publishes a fresh packet every tick; the autopilot's own writes must
    // not persist and read back as "manual input" (which would disengage it next tick)
    input.moveX = 0; input.moveZ = 0; input.turnIntent = 0;
    input.boost = false; input.brake = false;
    input.actions.brake = false;
    input.aimIntentActive = false;
    input.tetherPointer = null;

    if (phase !== lastPhase) { log(`  -> phase ${lastPhase} => ${phase} t=${t.toFixed(1)}`); lastPhase = phase; }

    // frame-origin watch: entity.pos = frameOrigin + bodyLocal, so a runaway origin
    // reads as a teleport. The origin is derived from the player pos — a shift should
    // never outrun the hull by more than the 4096 quantum.
    const fo = state.world && state.world.frameOrigin;
    if (fo && lastFrameOrigin && (fo.x !== lastFrameOrigin.x || fo.z !== lastFrameOrigin.z)) {
      log(`  FRAME ORIGIN t=${t.toFixed(1)} (${lastFrameOrigin.x},${lastFrameOrigin.z}) -> (${fo.x},${fo.z}) seq=${state.world.frameOriginSeq} player=(${player.pos.x.toFixed(0)},${player.pos.z.toFixed(0)})`);
    }
    lastFrameOrigin = fo ? { x: fo.x, z: fo.z } : lastFrameOrigin;

    // activity-stamp watch: catchUpEntity fires on a non-exact -> exact promotion and
    // adds vel * (simTime - lastExactT) on top of the live-synced pos — a stale stamp
    // reads as a velocity-preserving teleport. Log the player's stamp transitions.
    const act = player.activity;
    if (act && lastAct
      && (act.simTier !== lastAct.simTier
        || act.lastExactT < lastAct.lastExactT - 1e-4
        || act.lastExactT > lastAct.lastExactT + 1
        || act.graceUntilT !== lastAct.graceUntilT)) {
      log(`  ACT STAMP t=${t.toFixed(1)} tier=${lastAct.simTier}->${act.simTier} lastExactT=${lastAct.lastExactT}->${act.lastExactT} grace=${act.graceUntilT} simT=${t.toFixed(3)}`);
    }
    if (act) lastAct = { simTier: act.simTier, lastExactT: act.lastExactT, graceUntilT: act.graceUntilT };

    // ejection watch: a teleport-scale position jump means something threw the hull —
    // catch the tick it happens and who was nearby.
    if (lastPos && dist(player.pos, lastPos) > 300) {
      log(`  !!POSITION JUMP t=${t.toFixed(1)} (${lastPos.x.toFixed(0)},${lastPos.z.toFixed(0)}) -> (${player.pos.x.toFixed(0)},${player.pos.z.toFixed(0)}) v=${Math.hypot(player.vel?.x || 0, player.vel?.z || 0).toFixed(0)} phase=${phase} sector=${state.world && state.world.currentSectorId} mode=${state.mode} docked=${!!(state.ui && state.ui.docked)} auto=${JSON.stringify(state.nav && state.nav.autopilot && state.nav.autopilot.target)}`);
      for (const e of events.slice(-20)) {
        let ps = '';
        try {
          if (e.ev === 'heat:changed' && e.p && ((e.p.value || 0) >= 0.15 || (e.p.previousValue || 0) >= 0.15)) {
            ps = JSON.stringify({ value: e.p.value, reason: e.p.reason, incident: e.p.incident, wanted: e.p.wanted });
          } else {
            ps = e.p ? JSON.stringify(e.p).slice(0, 200) : '';
          }
        } catch (_) { ps = '[unserializable]'; }
        log(`    evt ${e.t.toFixed(2)} ${e.ev} ${ps}`);
      }
      const near = (state.entityList || []).filter(e => e && e.id !== playerId && e.pos && dist(e.pos, player.pos) < 800)
        .map(e => `${e.id}:${e.type}@${dist(e.pos, player.pos).toFixed(0)}`);
      log(`    near(after): ${JSON.stringify(near.slice(0, 30))}`);
    }
    lastPos = { x: player.pos.x, z: player.pos.z };

    // patrol-in-frame is an OBSERVATION beat, not a phase: the raid's hostile_fire incidents
    // already dispatched responders that are fighting around us. Log it the first tick one
    // sits inside the composed chase frame — checked every tick so loiter phases see it.
    if (player.alive !== false
      && !beats.some(b => b.name === 'patrol_in_frame')
      && beats.some(b => b.name === 'collect')) {
      // A patrol on its way to arrest the pilot is not the one the raid called.
      const responders = lawResponders(state).filter(e => !comesForPilot(e));
      if (responders.length) {
        const cam = camForFocus(player.pos, 72);
        if (responders.some(e => inFrame(cam, e.pos))) beat('patrol_in_frame', { responders: responders.length });
      }
    }

    // collect is an observation beat too: the magnet banks pods during ANY phase — a
    // defend joust still sweeps pods in passing — so gating the beat on the collect
    // phase was what stranded it inside the defend<->collect joust loop.
    if (player.alive !== false
      && !beats.some(b => b.name === 'collect')
      && beats.some(b => b.name === 'throw_kill')) {
      // Cutting a wreck loose, or banking a credit chip, puts nothing in the hold. Only cargo does.
      const gained = holdQty() - holdAtKill;
      if (gained > 0) {
        beat('collect', { gained, hold: { ...state.player.cargo.items } });
        if (phase === 'collect') { phase = 'collect2'; phaseStart = t; continue; }
      }
    }

    // hot-dock escape hatch for the loiter/flee phases
    if (player.alive !== false
      && (phase === 'defend' || phase === 'survive_patrol' || phase === 'collect2')
      && tryEmergencyDock()) {
      docked = true;
      input.fire = false; input.fireGroup = 0;
      phase = 'docked'; phaseStart = t; continue;
    }

    // self-preservation: while loitering (collect), answer fire with fire
    if (player.alive !== false && (phase === 'collect' || phase === 'collect2')) {
      const attackerId = (() => {
        for (let k = events.length - 1; k >= 0; k--) {
          const e = events[k];
          if (e.t < state.simTime - 10) break;
          if (e.ev === 'combat:damage' && e.p && e.p.targetId === playerId && e.p.attackerId != null) return e.p.attackerId;
        }
        return null;
      })();
      const hostile = attackerId != null ? state.entities.get(attackerId) : null;
      if ((hostile && hostile.alive !== false)
        || (attackerId == null && events.some(e => e.ev === 'combat:damage' && e.t > state.simTime - 4 && e.p && e.p.targetId === playerId))) {
        resumePhase = phase; phase = 'defend'; phaseStart = t; continue;
      }
    }

    if (phase === 'wait_raid') {
      const r = raiders().filter(e => e.data?.ai?.encounterRole === 'raider');
      if (r.length) {
        beat('raid', { n: r.length, ids: r.map(e => `${e.id}:${e.data?.defId} m${e.mass}`) });
        // the lightest raider is the payload; the hauler is the scripted victim
        const byMass = r.slice().sort((a, b) => (a.mass || 1e9) - (b.mass || 1e9));
        payloadId = byMass[0].id;
        const hauler = shipsNear(2000).find(e => e.data?.ai?.encounterRole === 'hauler'
          || (e.data?.defId === 'ship_mule' && !isHostileToPlayer(e) && e.data?.factionId === 'faction_mts'));
        haulerId = hauler ? hauler.id : null;
        if (haulerId != null) state.player.targetId = haulerId; // seeds the release target at latch
        log('payload', payloadId, 'hauler', haulerId, 'raider dist', dist(byMass[0].pos, player.pos).toFixed(0));
        phase = 'latch'; phaseStart = t;
      }
      // the day-0 guarantee is [60,170]s; a silent no_budget waits 14 min otherwise
      if (t - phaseStart > 240) { log('raid never fired'); phase = 'fail_raid'; break; }
    } else if (phase === 'latch') {
      pinnedAimId = null; // a pin belongs to the throw that earned it — never survives a cycle
      let target = payloadId != null ? state.entities.get(payloadId) : null;
      // The thrown hull went on into the next rock, or the raider it struck tumbled into one. The pilot
      // had turned back for the line by then, but it is still that throw's kill.
      const late = attempt?.payload === payloadId && attempt.release
        && events.find(({ ev, p, t: at }) => ev === 'entity:killed' && p?.type === 'ship'
          && at >= attempt.release.atS && at <= attempt.release.atS + 12
          && (lostInSwing(p) || (struckAt.get(p.id) <= at && p.killerId === playerId && p.provenance?.kind === 'collision')));
      if (late) {
        beat('throw_kill', { victim: late.p.id, expected: attempt.cut?.target, killerId: late.p.killerId, payload: payloadId, via: 'late' });
        killPos = late.p.pos || null;
        phase = 'collect'; phaseStart = t; continue;
      }
      if (!target || target.alive === false) {
        const alt = raiders().filter(e => e.data?.ai?.encounterRole === 'raider' && (e.mass || 1e9) < player.mass)
          .sort((a, b) => a.mass - b.mass)[0];
        payloadId = alt ? alt.id : null; target = alt || null;
        if (!payloadId) { phase = 'fail_no_payload'; break; }
      }
      const tether = state.player.tether;
      if (tether && tether.active && tether.targetId != null) {
        const latched = state.entities.get(tether.targetId);
        const isRaider = latched && latched.data && latched.data.ai && latched.data.ai.encounterRole === 'raider';
        const light = latched && (latched.mass || 1e9) < player.mass;
        if (isRaider && light) {
          payloadId = tether.targetId;
          swingStart = releasedAt = spot = null; winding = false;
          struckAt.clear();
          attempt = { payload: payloadId, ship: latched.data.defId, latchS: t,
            latchLineWU: Math.round(tether.restLength), peakWUPerS: 0, scanTicks: 0, atSpeedTicks: 0 };
          throws.push(attempt);
          beat('latch', { payload: payloadId });
          phase = 'swing'; phaseStart = t; continue;
        }
        masslineCmd({ cut: true }); // wrong body — drop it and keep hunting
      } else {
        const d = steerTo(target, { arrivalRadius: 60 });
        // Flying at a raider doesn't put the pointer on it. Supply the
        // device point and let real acquisition choose the body under it.
        input.aimWorld = { x: target.pos.x, z: target.pos.z };
        input.aimIntentActive = true;
        input.tetherPointer = { ...input.aimWorld, active: true };
        const acq = state.masslineAcquisition && state.masslineAcquisition.selected;
        // The catch swings the raider round the bow at once, so take it with room to spare.
        if (acq && acq.status === 'ready' && acq.targetId === payloadId && !bystanderNear(170)) {
          masslineCmd({ latch: true, phase: 'latch' });
        }
        if (i % 30 === 0) {
          const tg = runtime.getSystem('tetherGameplay');
          log(`  latch dbg t=${t.toFixed(1)} d=${d.toFixed(0)} denial=${JSON.stringify(tg && tg._lastLatchDenial)} acq=${acq ? acq.targetId + ':' + acq.status : 'none'}`);
        }
      }
      if (t - phaseStart > 45) { log('latch window missed'); phase = 'fail_latch'; break; }
    } else if (phase === 'swing' || phase === 'release') {
      const payload = state.entities.get(payloadId);
      if (!payload || payload.alive === false) {
        // 'the throw kills whoever the ray crossed first' — including the payload
        // on a rock. A tethered hull that dies at swing speed is still the throw
        // doing the killing; count it instead of waiting for a release that
        // can never come now that the line's target is gone.
        // Terrain slams attribute to the victim itself; whip/meeting kills attribute to the
        // player. A shooter's bullet is not the throw — never credit weapons fire.
        const kill = events.slice().reverse().find(e => e.ev === 'entity:killed' && e.p
          && e.t >= phaseStart && t - e.t <= 3 && lostInSwing(e.p));
        if (kill) {
          log(`  mid-swing kill t=${t.toFixed(1)}: payload ${payloadId} died on the line (killer=${kill.p.killerId})`);
          beat('throw_kill', { victim: kill.p.id, expected: expectedVictimId, killerId: kill.p.killerId, payload: payloadId, via: 'mid_swing' });
          killPos = kill.p.pos || (payload ? { ...payload.pos } : null);
          phase = 'collect'; phaseStart = t; continue;
        }
        log(`  swing end t=${t.toFixed(1)}: payload ${payloadId} dead/absent alive=${payload && payload.alive}`);
        for (const e of events.slice(-12)) log(`    ${e.t.toFixed(2)} ${e.ev} ${e.p ? JSON.stringify(e.p).slice(0, 200) : ''}`);
        if (releasedAt == null) {
          payloadId = null; swingStart = null; expectedVictimId = null;
          phase = 'latch';
        } else { phase = 'post_throw'; }
        phaseStart = t; continue;
      }
      const tether = state.player.tether;
      if (!tether || !tether.active || tether.targetId !== payloadId) {
        const why = events.slice().reverse().find(e => /tether:/.test(e.ev));
        log(`  swing end t=${t.toFixed(1)}: tether=${tether ? `${tether.phase} active=${tether.active} target=${tether.targetId} strain=${Number(tether.strain).toFixed(2)}` : 'none'} last=${why ? `${why.ev}@${why.t.toFixed(1)} ${JSON.stringify(why.p)}` : 'none'}`);
        phase = 'post_throw'; phaseStart = t; continue;
      }
      // Observe the moving raider, not the ship-pair relative speed. The
      // release scan and the coast after a cut use that same world velocity.
      const speed = Math.hypot(payload.vel.x, payload.vel.z);
      attempt.scanTicks++;
      if (speed >= CUT_SPEED) attempt.atSpeedTicks++;
      attempt.lineWU = Math.round(tether.restLength);
      if (speed > attempt.peakWUPerS || attempt.peakLineWU == null) {
        attempt.peakWUPerS = Math.round(speed * 10) / 10;
        attempt.peakLineWU = attempt.lineWU;
      }
      input.tetherMode = null;
      const aim = throwAimTarget();
      if (aim) {
        input.aimWorld = { x: aim.pos.x, z: aim.pos.z };
        input.aimIntentActive = true;
        state.player.targetId = aim.id;
      }
      // Hold forward and a turn, as the pilot does. The Rope controls set length.
      // Only the ship's drive can build the swing. Pick a side once per catch so
      // a glancing impact or a slack line cannot repeatedly reverse the helm.
      const pair = readCadencePair(player, payload, tether.restLength || 0);
      const vt = pair?.valid ? pair.tangentialSpeed : 0;
      if (swingStart == null) swingTurn = vt < 0 ? -1 : 1;
      const taut = pair?.valid && pair.tangency >= 0.85 && Math.abs(vt) >= 25
        && ['capture', 'loaded', 'overload'].includes(tether.phase);
      const place = swingSpot();
      const gap = place ? dist(place, player.pos) : 0;
      winding = gap < (winding ? 380 : 110);
      const close = bystanderNear(tether.restLength + 60);
      if (close) {
        // Somebody is flying into the circle. Stop turning and tow the load straight away from them.
        winding = false;
        const away = dist(close.pos, player.pos) || 1;
        steerTo({ x: player.pos.x + (player.pos.x - close.pos.x) / away * 500,
          z: player.pos.z + (player.pos.z - close.pos.z) / away * 500 }, { arrivalRadius: 60 });
      } else if (!winding) {
        steerTo(place, { arrivalRadius: 60 });
      } else {
        clearAutopilot();
        input.moveZ = 1;
        input.turnIntent = swingTurn;
      }
      // Let go of the winch at swinging distance. Holding reel-in takes the
      // raider right up to the bow, where the short arc limits launch speed.
      const wind = HAUL.swingLength - tether.restLength;
      if (Math.abs(wind) > 2) masslineCmd({ lineControl: true, lineLength: Math.sign(wind) });
      if (swingStart == null) swingStart = t;
      const scan = firstHitScan(payload, state.entityList, playerId, isHostileToPlayer);
      // Letting go sends the pilot off too. Keep swinging while somebody is in that lane.
      const drift = driftPoint();
      // For its first second and a half a thrown hull is a club: it goes through what it meets and a
      // rock costs it a fifth of what it has left (ploughFlight.js). Hold out for a longer flight.
      // Hold out for a fast, square hit too: a raider shrugs off a slow or a grazing one.
      const square = scan && speed >= 200 && scan.c.clearance >= (payload.radius + scan.e.radius) * 0.55;
      const spent = scan && (scan.e.type === 'ship' || (scan.c.impactTime > PLOUGH_FLIGHT_TICKS * DT + 0.1
        && (square || t - swingStart > 12)));
      if (scan && !throwEndangers(payload) && (spent || t - swingStart > 20) && !crowded(player.pos, HAUL.swingLength + 30) && !(drift && passBystander(drift, drift, 400, 1))) {
        expectedVictimId = scan.e.id;
        attempt.cut = { atS: t, target: scan.e.id, type: scan.e.type, etaS: scan.c.impactTime,
          speedWUPerS: Math.round(speed * 10) / 10, turn: swingTurn };
        flyMin = null;
        state.player.targetId = scan.e.id;
        input.aimWorld = { x: scan.e.pos.x, z: scan.e.pos.z };
        input.aimIntentActive = true;
        log('  CUT', t.toFixed(2), expectedVictimId, scan.e.type, scan.c.impactTime.toFixed(2));
        masslineCmd({ cut: true });
        phase = 'post_throw'; phaseStart = t;
      } else if (phase === 'swing' && (taut || t - swingStart > 12)) {
        phase = 'release'; phaseStart = t;
      } else if (phase === 'release' && t - phaseStart > 30) {
        if (++throwTries > 4) { phase = 'fail_release'; break; }
        swingStart = null; phase = 'swing'; phaseStart = t;
      }
    } else if (phase === 'post_throw') {
      // Watch the throw land, but keep flying: a ship coasting through a harbour hits somebody.
      const drift = driftPoint();
      if (drift) steerTo(drift, { arrivalRadius: 60 });
      // Track the flyby: min distance from the freed hull to its named victim, so a miss
      // reports how it missed instead of just "no kill".
      const flyP = state.entities.get(payloadId);
      const flyV = expectedVictimId != null ? state.entities.get(expectedVictimId) : null;
      if (flyP && flyP.pos && flyV && flyV.pos) {
        const d = dist(flyP.pos, flyV.pos);
        if (flyMin == null || d < flyMin.d) flyMin = { d, t: state.simTime };
      }
      if (releasedAt == null) {
        // a break is a release too — the payload leaves the line with whatever
        // the swing gave it, and the kill window should follow it ballistically.
        const rel = events.slice().reverse().find(e => (e.ev === 'tether:released' || e.ev === 'tether:broken')
          && e.t >= phaseStart && e.p && e.p.targetId === payloadId);
        if (rel) {
          releasedAt = rel.t;
          attempt.release = { atS: rel.t, event: rel.ev };
        }
      }
      const payload = state.entities.get(payloadId);
      // A ricochet can kill a different ship from the release prediction.
      // Require both the actual pair's impact and the kill's Massline cause.
      const kill = events.find(({ ev, p, t: at }) => {
        // Breaking up a wreck on the way is not the throw beating a ship.
        if (ev !== 'entity:killed' || !p || p.type !== 'ship' || releasedAt == null || at < releasedAt || at > releasedAt + 12) return false;
        if (p.id === payloadId) return lostInSwing(p);
        if (p.killerId !== playerId && p.killerId !== payloadId) return false;
        if (p.provenance?.weaponId !== 'massline') return false;
        if (Math.abs(struckAt.get(p.id) - at) < DT / 2) return true;
        return events.some(hit => hit.ev === 'tether:whipImpact' && hit.p?.targetId === payloadId
          && hit.p.slung && hit.p.sourceId === playerId && hit.p.victimId === p.id && hit.t >= releasedAt
          && Math.abs(hit.t - at) < DT / 2);
      });
      if (kill) {
        beat('throw_kill', { victim: kill.p.id, expected: expectedVictimId, killerId: kill.p.killerId, payload: payloadId });
        killPos = kill.p.pos || (payload ? { ...payload.pos } : null);
        phase = 'collect'; phaseStart = t;
      } else if (releasedAt != null && (t - releasedAt > 14
        // It hit and lived, or it has flown past the mark. Go and get it while it is still close.
        || (payload && payload.alive !== false && t > 2.5 + (attempt.contact?.atS ?? attempt.cut?.atS + attempt.cut?.etaS)))) {
        log('release produced no kill');
        const liveP = state.entities.get(payloadId);
        log(`  payload fate: ${liveP ? `alive pos=(${liveP.pos.x.toFixed(0)},${liveP.pos.z.toFixed(0)}) v=${Math.hypot(liveP.vel?.x || 0, liveP.vel?.z || 0).toFixed(0)}` : 'gone'} expected=${expectedVictimId} flyMin=${flyMin ? `${flyMin.d.toFixed(0)}@${flyMin.t.toFixed(1)}` : 'n/a'}`);
        for (const e of events.filter(e2 => e2.t >= releasedAt - 0.5 && e2.t <= releasedAt + 12 && (e2.ev === 'entity:killed' || e2.ev === 'physics:impact' || e2.ev === 'combat:damage')))
          log(`    evt ${e.t.toFixed(2)} ${e.ev} ${JSON.stringify(e.p).slice(0, 180)}`);
        // survived the meeting — re-latch the same payload if it's still alive
        const live = state.entities.get(payloadId);
        if (live && live.alive !== false) { expectedVictimId = null; releasedAt = null; phase = 'latch'; phaseStart = t; }
        else { phase = 'fail_no_kill'; break; }
      } else if (t - phaseStart > 20) {
        const tether = state.player.tether;
        swingStart = null; releasedAt = null;
        if (tether && tether.active && tether.targetId === payloadId) { phase = 'swing'; phaseStart = t; }
        else { phase = 'latch'; phaseStart = t; }
      }
    } else if (phase === 'collect' || phase === 'collect2') {
      // The first haul is banked. Don't spend another 90 seconds sweeping
      // empty space while the responding patrol flies out of reach.
      if (beats.some(b => b.name === 'collect') && state.player.credits >= FIRST_HAUL_PRICE) {
        input.fireGroup = 0;
        phase = beats.some(b => b.name === 'patrol_in_frame') ? 'fly_dock' : 'survive_patrol';
        phaseStart = t;
        continue;
      }
      // banked-but-returned: the collect beat can land inside defend; on resume this
      // phase re-enters with a fresh timer — promote instead of letting the timer
      // report fail_collect on an already-earned beat.
      if (phase === 'collect' && beats.some(b => b.name === 'collect')) {
        phase = 'collect2'; phaseStart = t; continue;
      }
      // hoover every collectible in reach — salvage wrecks, credit chips. salvage
      // bodies are dead entities, so the alive check doesn't apply to them.
      // Two filters a real pilot applies without thinking:
      //  - VALUE: a bare markerId/empty payload husk carries nothing — never chase it.
      //  - OWNERSHIP: a jettisoned/manifest pod whose owner isn't us is cargo theft;
      //    lawSecurity reports payload_theft on collection, and the wanted heat buys
      //    a clearance fine at dock plus a warrant hunter on our tail.
      // Honest limit: the magnet homes every pickup within ~800 u regardless of the
      // steering filter, so a hot pod in the kill site's spray can still be scooped
      // in passing — that is the design's authored theft option, not a driver bug.
      const podOwner = (e) => {
        const d = e.data || {};
        const v = d.ownerId ?? e.ownerId ?? (d.ownership && d.ownership.ownerId)
          ?? (d.cargoIdentity && d.cargoIdentity.ownerId);
        return v == null || v === '' ? null : String(v);
      };
      const isTheft = (e) => {
        const d = e.data || {};
        // freight custody pods don't carry payloadType — the annotation object does.
        // Pods spilled off a lawful carrier stay the carrier's property (theft);
        // pods a raider stole and died holding are the law's free loot — the theft
        // report explicitly skips hostile_raider respills.
        const fcp = d.freightCustodyPod;
        if (fcp) return fcp.custodySourceKind !== 'hostile_raider';
        const pt = d.payloadType;
        if (pt !== 'jettisoned_cargo' && pt !== 'civilian_manifest') return false;
        const owner = podOwner(e);
        return owner != null && owner !== String(playerId);
      };
      const hasValue = (e) => {
        const d = e.data;
        return (d.amount || 0) > 0
          // a drained pool keeps its keys at zero — only a positive qty is value
          // (matches mining.salvagePoolHasCargo; a dry husk would otherwise park
          // the sweep for the whole phase budget)
          || (d.salvagePool && Object.values(d.salvagePool).some(v => Number(v) > 0))
          || !!d.freightCustodyPod
          || !!d.lootShard;
      };
      // progress signal for the dwell embargo: the collectible mass a target still
      // holds. Anything the collector can consume decreases this; a flat reading at
      // contact means the target cannot be collected (hold full, forbidden class…).
      const valueMass = (e) => {
        const d = e.data || {};
        let v = Number(d.amount || 0);
        if (d.salvagePool) for (const q of Object.values(d.salvagePool)) v += Number(q) || 0;
        if (d.freightCustodyPod) v += 1;
        if (d.lootShard) v += 1;
        return v;
      };
      const pickups = (state.entityList || []).filter(e => e && e.id !== playerId
        && (e.type === 'payload' || e.type === 'loot' || e.type === 'pickup' || e.type === 'debris' || e.type === 'wreck')
        // wrecks are dead hulks by design — for payloads/pickups/loot/debris a dead
        // husk is uncollectable (magnet and _collectPayload both early-return on
        // !alive), so targeting one parks the sweep on a corpse forever
        && (e.type === 'wreck' || e.alive !== false)
        && e.data && hasValue(e) && !isTheft(e)
        && !uncollectable.has(e.id)
        && dist(e.pos, player.pos) < 3000);
      // Kite-sweep: under fire a pilot doesn't park on a pod — it keeps moving on the
      // escape bearing toward the station/law and hoovers what lies along that line.
      // Nearest-first when the pocket is quiet; station-ward bias while pressed.
      const pressed = (state.entityList || []).filter(e => e && e.alive !== false && e.id !== playerId
        && e.type === 'ship' && e.pos && dist(e.pos, player.pos) < 900 && isHostileToPlayer(e));
      pressed.sort((a, b) => dist(a.pos, player.pos) - dist(b.pos, player.pos));
      const station = helios();
      const covered = beats.some(b => b.name === 'patrol_in_frame');
      if (pressed.length && station && !covered) {
        const sx = station.pos.x - player.pos.x, sz = station.pos.z - player.pos.z;
        const sl = Math.hypot(sx, sz) || 1;
        const score = (e) => {
          const ex = e.pos.x - player.pos.x, ez = e.pos.z - player.pos.z;
          const along = (ex * sx + ez * sz) / (sl * (Math.hypot(ex, ez) || 1));
          return dist(e.pos, player.pos) - along * 600;
        };
        pickups.sort((a, b) => score(a) - score(b));
      } else {
        pickups.sort((a, b) => dist(a.pos, player.pos) - dist(b.pos, player.pos));
      }
      collectTargetId = pickups.length ? pickups[0].id : null;
      // Point-blank or dying means stop sweeping and run for the law outright;
      // anything short of that, the magnet can keep working while we move.
      // With the patrol in frame a bail returns to survive_patrol — it holds under
      // cover until the pocket clears, then grants the one covered sweep; only once
      // that sweep is spent does a bail go straight to the dock run.
      const bailTo = (beats.some(b => b.name === 'patrol_in_frame') && sweepCovered)
        ? 'fly_dock' : 'survive_patrol';
      if (phase === 'collect2' && pressed.length
        && (dist(pressed[0].pos, player.pos) < 280 || (player.hull || 0) < 60)) {
        input.fireGroup = 0;
        phase = bailTo; phaseStart = t; continue;
      }
      const tgt = collectTargetId != null ? state.entities.get(collectTargetId) : null;
      if (tgt && tgt.pos) {
        const d = steerTo(tgt, { arrivalRadius: 40 });
        // the beam only works parked on the target — with a hostile inside 600 u
        // standing still is how the hull dies; chips still bank on the flyby.
        const clear = !pressed.length || dist(pressed[0].pos, player.pos) > 600;
        // Dwell embargo: engaged on the target (contact range or beam arc) with the
        // collectible mass unmoved — the collector is refusing it (hold full,
        // forbidden class, dry remnant) and will keep refusing. Strike the target
        // and let the sweep pick the next one.
        const engaged = d < 80 || (d < 220 && clear);
        const vMass = valueMass(tgt);
        if (tgt.id !== dwellId || !engaged || vMass < dwellValue) {
          dwellId = tgt.id; dwellSince = t; dwellValue = vMass;
        } else if (t - dwellSince > 8) {
          uncollectable.set(tgt.id, true);
          const cg0 = state.player.cargo || {};
          log(`  ${phase}: ${tgt.id}:${tgt.type} yielded nothing in ${(t - dwellSince).toFixed(0)}s at contact — embargoed (pool=${JSON.stringify(tgt.data && tgt.data.salvagePool || {})} vol=${(cg0.usedVolume || 0).toFixed(1)}/${cg0.capVolume})`);
          dwellId = null;
          continue;
        }
        if (d < 220 && clear) {
          input.aimAngle = Math.atan2(tgt.pos.z - player.pos.z, tgt.pos.x - player.pos.x);
          input.fireGroup = 2;
        } else {
          input.fireGroup = 0;
        }
        if (i % 60 === 0) {
          const valued = pickups.map(e => `${e.id}:${e.type} amt=${e.data && e.data.amount || 0} d=${dist(e.pos, player.pos).toFixed(0)}${e.data && e.data.pickupEmbargoUntil ? ` emb=${(e.data.pickupEmbargoUntil - t).toFixed(1)}` : ''}${e.data && e.data.pickupAcceptanceRetryAt ? ` rty=${(e.data.pickupAcceptanceRetryAt - t).toFixed(1)}` : ''}${e.data && e.data.anchored ? ' anch' : ''}${e.data && e.data.tetherPayload ? ' twp' : ''} pod=${e.data && e.data.freightCustodyPod ? 'y' : 'n'} al=${e.alive} pool=${e.data && e.data.salvagePool ? JSON.stringify(e.data.salvagePool) : '{}'}`);
          const md = state.miningRuntime && state.miningRuntime.diagnostics;
          const idx = state.entityIndex;
          const cg = state.player.cargo || {};
          log(`  ${phase} dbg t=${t.toFixed(1)} tgt=${tgt.id}:${tgt.type} d=${d.toFixed(0)} n=${pickups.length} cargo=${JSON.stringify(cg.items)} vol=${(cg.usedVolume||0).toFixed(1)}/${cg.capVolume} credits=${state.player.credits} idx=${idx ? `r=${!!idx.ready} pk=${idx.pickups ? idx.pickups.length : '-'} pl=${idx.payloads ? idx.payloads.length : '-'}` : 'none'} diag=${md ? `scans=${md.pickupScans} cand=${md.pickupCandidates} mag=${md.pickupsMagnetized} col=${md.pickupsCollected}` : '-'}`);
          if (tgt && tgt.data) log(`    tgt.data keys=${JSON.stringify(Object.keys(tgt.data))} latch=${isMasslineLatchedPickup(state, player, tgt) || 'n/a'}`);
          for (const v of valued.slice(0, 10)) log(`    ${v}`);
        }
      } else {
        // nothing left in reach — move on
        input.fireGroup = 0;
        if (phase === 'collect2') { phase = bailTo; phaseStart = t; continue; }
        if (killPos) steerTo(killPos, { arrivalRadius: 10 });
      }
      if (t - phaseStart > (phase === 'collect2' ? 90 : 60)) {
        if (phase === 'collect2') { input.fireGroup = 0; phase = bailTo; phaseStart = t; continue; }
        const near = (state.entityList || []).filter(e => e && e.alive !== false && e.id !== playerId && dist(e.pos, killPos || player.pos) < 2000)
          .map(e => `${e.id}:${e.type}@${dist(e.pos, killPos || player.pos).toFixed(0)}`);
        log('nothing collectible arrived; near kill:', JSON.stringify(near.slice(0, 40)));
        phase = 'fail_collect'; break;
      }
    } else if (phase === 'survive_patrol') {
      // the raid already opened hostile_fire incidents inside the Helios protection volume —
      // responders are en route or fighting. Run toward their cover and shoot back at
      // whatever is chasing; the Hitch loses every joust above a Wasp.
      const responders = lawResponders(state);
      // the observation block above logs the beat. Once the law is visibly holding the
      // pocket, a survivor doesn't dock empty — but it doesn't sweep into gunfire
      // either: hold under the responders' cover until the hostiles are cleared (or
      // the wait runs out), then take ONE covered sweep through the aftermath —
      // chips on the flyby, wrecks beamed while the guns are quiet — and dock.
      // sweepCovered makes the reprieve one-shot.
      const patrolBeat = beats.find(b => b.name === 'patrol_in_frame');
      if (patrolBeat) {
        input.fire = false; input.fireGroup = 0;
        if (state.player.credits >= FIRST_HAUL_PRICE) { phase = 'fly_dock'; phaseStart = t; continue; }
        const remaining = (state.entityList || []).filter(e => e && e.alive !== false && e.id !== playerId
          && e.type === 'ship' && e.pos && dist(e.pos, player.pos) < 1500 && isHostileToPlayer(e));
        if (remaining.length === 0 && !sweepCovered) {
          sweepCovered = true; phase = 'collect2'; phaseStart = t; continue;
        }
        if (sweepCovered || t - patrolBeat.t > 150) { phase = 'fly_dock'; phaseStart = t; continue; }
        // hostiles still on the field — hold with the law and let their guns finish it
      }
      responders.sort((a, b) => dist(a.pos, player.pos) - dist(b.pos, player.pos));
      const cover = responders[0] || helios();
      const threats = (state.entityList || []).filter(e => e && e.alive !== false && e.id !== playerId
        && e.type === 'ship' && e.pos && dist(e.pos, player.pos) < 450 && isHostileToPlayer(e));
      threats.sort((a, b) => dist(a.pos, player.pos) - dist(b.pos, player.pos));
      if (cover && patrolBeat && threats.length) {
        // kite the cover, don't park on it: anchor on the far side of the nearest
        // responder from the closest threat so pursuit carries the hostile through
        // the law's firing line — a stationary hull next to the law still eats the
        // hits aimed at it.
        const dx = cover.pos.x - threats[0].pos.x, dz = cover.pos.z - threats[0].pos.z;
        const l = Math.hypot(dx, dz) || 1;
        steerTo({ pos: { x: cover.pos.x + (dx / l) * 380, z: cover.pos.z + (dz / l) * 380 } }, { arrivalRadius: 90 });
      } else if (cover) {
        // Parking 120 units out leaves the responder outside the frame.
        // Approach the same patrol under the regular safe stand-off rule.
        steerTo(cover, { arrivalRadius: cover.type === 'station' ? 60 : 30 });
      }
      if (threats.length) aimAndFire(threats[0], 450);
      if (i % 90 === 0) log(`  survive dbg t=${t.toFixed(1)} resp=${responders.length} near=${threats.length ? threats[0].id : '-'} hull=${player.hull}`);
      // Under a failing hull the wait is a death sentence, so give it up early.
      if (t - phaseStart > ((player.hull || 0) < 60 ? 25 : 120)) {
        if (!patrolBeat) { log('no patrol in frame'); phase = 'fail_patrol'; break; }
        phase = 'fly_dock'; phaseStart = t; continue;
      }
    } else if (phase === 'defend') {
      // something is shooting us while we loiter — put responder guns between us and the
      // pursuer and return fire; only a failing hull turns it into a real run for the dock
      const threats = (state.entityList || []).filter(e => e && e.alive !== false && e.id !== playerId
        && e.type === 'ship' && e.pos && dist(e.pos, player.pos) < 900 && isHostileToPlayer(e));
      const hitUs = events.some(e => e.ev === 'combat:damage' && e.t > state.simTime - 12 && e.p && e.p.targetId === playerId);
      if (!threats.length && !hitUs) {
        phase = resumePhase || 'survive_patrol'; phaseStart = t; input.fire = false; continue;
      }
      threats.sort((a, b) => dist(a.pos, player.pos) - dist(b.pos, player.pos));
      let cover = null;
      if ((player.hull || 0) >= 60) {
        for (const e of lawResponders(state)) {
          if (!cover || dist(e.pos, player.pos) < dist(cover.pos, player.pos)) cover = e;
        }
      }
      if (!cover) cover = helios();
      if (cover) steerTo(cover, { arrivalRadius: cover.type === 'station' ? 60 : 120 });
      const tgt = threats[0];
      if (tgt && dist(tgt.pos, player.pos) < 450) aimAndFire(tgt, 450);
      if (i % 90 === 0) log(`  defend dbg t=${t.toFixed(1)} tgt=${tgt ? `${tgt.id}:${tgt.data?.defId}` : 'unseen'} left=${threats.length}`);
      // a dying Hitch stops trading and runs for the law — outnumbered above a Wasp,
      // jousting the survivors is how the hull reaches zero. Once the collect beat is
      // banked the sweep is optional income: exiting back to it just re-arms the
      // self-preservation check into another joust cycle, so run for the law instead.
      // Before the beat lands, resume the interrupted collection — it is the only
      // path that lets patrol_in_frame (and so the ordered beat chain) still fire.
      const collectDone = beats.some(b => b.name === 'collect');
      const fleeTo = collectDone ? 'survive_patrol' : (resumePhase || 'survive_patrol');
      if ((player.hull || 0) < 60 && t - phaseStart > 5) { input.fire = false; phase = fleeTo; phaseStart = t; continue; }
      if (t - phaseStart > 60) { phase = fleeTo; phaseStart = t; }
    } else if (phase === 'fly_dock') {
      const station = helios();
      if (!station) { phase = 'fail_station'; break; }
      const inR = events.slice().reverse().find(e => e.ev === 'dock:range');
      if (inR && inR.p && inR.p.inRange && inR.p.stationId === STATION) {
        clearAutopilot();
        const deny = resolveDockDeny(state, STATION);
        if (deny) { log('dock denied:', JSON.stringify(deny)); phase = 'fail_dockdeny'; break; }
        state.ui.docked = true; state.ui.dockedStationId = STATION;
        bus.emit('dock:attempt', { stationId: STATION });
        bus.emit('dock:docked', { stationId: STATION });
        docked = true;
        beat('dock', {});
        phase = 'docked'; phaseStart = t;
        continue;
      }
      // The dock run is the exposed leg: raiders that outlasted the patrol window chase
      // the whole way, and a silent straight line through their firing solution is how
      // the Hitch reached 0 hull inside six seconds. Shoot back on the way in — fire
      // inputs don't interrupt the autopilot (boost/brake/manual axes would).
      const dockThreats = (state.entityList || []).filter(e => e && e.alive !== false && e.id !== playerId
        && e.type === 'ship' && e.pos && dist(e.pos, player.pos) < 600 && isHostileToPlayer(e));
      dockThreats.sort((a, b) => dist(a.pos, player.pos) - dist(b.pos, player.pos));
      if (dockThreats.length) aimAndFire(dockThreats[0], 450);
      steerTo(station, { arrivalRadius: 12 });
      if (i % 60 === 0) log(`  dock dbg t=${t.toFixed(1)} stn=${dist(station.pos, player.pos).toFixed(0)} ap=${state.nav?.autopilot?.status} near=${dockThreats.length ? dockThreats[0].id : '-'} hull=${player.hull}`);
      if (t - phaseStart > 180) { log('never reached dock range'); phase = 'fail_dock'; break; }
    } else if (phase === 'docked') {
      // sell the sweep, then take the first-haul offer — Helios sells the S drive to the
      // hull in front of it with no Drive Tuning stop (stationShopOffer in ships.js)
      if (!bought) {
        const econ = runtime.getSystem('economy');
        const cargoItems = (state.player.cargo && state.player.cargo.items) || {};
        for (const [cid, qty] of Object.entries(cargoItems)) {
          try {
            const r = econ.execute && econ.execute(STATION, cid, 'sell', qty);
            log('sell', cid, qty, JSON.stringify(r));
          } catch (e) { log('sell err', cid, e.message); }
        }
        log('docked: credits', state.player.credits, 'cargo', JSON.stringify(cargoItems));
        for (const e of events) if (/^economy:|bounty|custody|reward|^law:|^heat:|theft|stolen/.test(e.ev)) log(`    ${e.t.toFixed(1)} ${e.ev} ${JSON.stringify(e.p).slice(0, e.ev === 'heat:changed' || /^law:/.test(e.ev) ? 900 : 220)}`);
        const slots = buildSlotList(SHIPS.find(s => s.id === 'ship_kestrel'));
        const utilIdx = slots.findIndex(s => s.type === 'utility');
        bus.emit('ui:buyModule', { defId: SWING_DRIVE, fitSlotIndex: utilIdx });
        const owned = state.player.ownedShips[state.player.activeShipIndex || 0];
        const purchased = events.slice().reverse().find(e => e.ev === 'module:purchased' && e.p && e.p.defId === SWING_DRIVE);
        const fitted = !!(owned && Array.isArray(owned.fittings) && owned.fittings.includes(SWING_DRIVE));
        log('fittings', JSON.stringify(owned && owned.fittings), 'credits', state.player.credits, 'purchased', !!purchased, 'fitted', fitted);
        bought = true;
        // undock
        state.ui.docked = false; state.ui.dockedStationId = null;
        bus.emit('dock:undocked', { stationId: STATION });
        if (!(purchased && fitted)) { phase = 'fail_buy'; break; }
        beat('buy_fit', { defId: SWING_DRIVE, credits: state.player.credits });
        phase = 'undocked_verify'; phaseStart = t;
      }
    } else if (phase === 'undocked_verify') {
      if (t - phaseStart > 2) {
        const e = state.entities.get(playerId);
        const d = e && e.data && e.data.derived;
        log('derived.swingDrive =', d && d.swingDrive);
        if (d && d.swingDrive === true) { beat('undock_fitted', {}); phase = 'done'; }
        else { phase = 'fail_fit'; break; }
      }
    }

    await runtime.runTicks(1, DT);
    if (player.alive === false) {
      phase = 'fail_dead';
      log(`PLAYER DIED t=${state.simTime.toFixed(1)} hull=${player.hull} shield=${player.shield}`);
      break;
    }
    if (i % 3600 === 0) log(`..t=${state.simTime.toFixed(0)} phase=${phase} pos=(${player.pos.x.toFixed(0)},${player.pos.z.toFixed(0)})`);
  }

  // Release module-singleton systems (capitalBoss et al) so a second run in the same
  // process can init cleanly. Every exit flows through the single return below.
  if (runtime && typeof runtime.dispose === 'function') runtime.dispose();

  // ordered-beat verdict — the required beats must appear as an in-order subsequence
  const names = beats.map(b => b.name);
  let needed = 0;
  for (const n of names) if (n === BEAT_ORDER[needed]) needed++;
  const ordered = needed === BEAT_ORDER.length && phase === 'done';
  return { beats, ordered, phase, events, throws, credits: state.player.credits, docked, bought, playerId, shipIds };
}

if (import.meta.url === `file:///${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/'))) {
  const verbose = process.argv.includes('--verbose') || process.argv.includes('-v');
  const result = await runOpeningSliceA6({ verbose: true });
  console.log('\n=== beats ===');
  for (const b of result.beats) console.log(`${b.t.toFixed(1)}s  ${b.name}`, JSON.stringify(b));
  console.log('final phase:', result.phase, 'ordered:', result.ordered, 'credits:', result.credits);
  process.exit(result.ordered ? 0 : 1);
}
