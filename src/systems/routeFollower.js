// Route follower — the reader `state.nav.autoTravel` never had (ledger RC-5, ADR D6).
//
// WHAT THIS IS: a SEQUENCER. It owns `state.nav.route`, decomposes it into legs, and delegates every
// actual control authority to a controller that already exists and is already green:
//   • terminal approach within a sector  -> the LOCAL AUTOPILOT (`state.nav.autopilot`, flown by
//     flightV3.resolveAutopilotInput / flight.js). It has public dock receipts: five successes, one
//     on a clean checkout, 96 s to station_helios at 154 WU closest approach. It is not replaced.
//   • transit                            -> the travel drive, through the adapter seam at the bottom
//     of this file. Packet W1-A owns that system; this file never imports it.
//   • sector transitions                 -> the existing gate handoff, observed via `sector:enter`.
//
// WHAT THIS IS NOT — and the reason ADR D6 is binding: there is NO STEERING MATH in this file. No
// pursuit solver, no PID, no guidance vector, no thrust command. Search this file for `Math.atan2`,
// `throttle` or `turn` and you will find none. Every number here is a DISTANCE COMPARISON used to
// decide *which controller owns the ship right now*. If a future edit adds a control law here, that
// edit is in the wrong file — it belongs in the propulsion kernel or the autopilot.
//
// ─── The two facts that shaped this design ────────────────────────────────────────────────────────
//
// 1. `nav.autoTravel` is the PLOT gate, NOT the engage signal. `world._onSetCourse` sets it true the
//    moment a route is plotted (`world.js:2096`), and `test/m2-map-cutover.test.mjs:351` pins that.
//    Product direction requires plot and engage to be SEPARATE actions, so autoTravel cannot mean
//    "go". It is a necessary precondition; `executor.engaged` is the sufficient one. Plotting a route
//    leaves `nav.executor` absent entirely, so update() early-returns and the ship does not move.
//
// 2. We must NOT arm legs through `ui:setCourse`. The pos-branch of `world._onSetCourse`
//    (`world.js:2071-2072`) NULLS `nav.route` and clears `nav.autoTravel` — arming a leg through it
//    would delete the very itinerary we are following, on the first leg, every time. So this system
//    writes `state.nav.autopilot` directly and emits `nav:waypoint` + `nav:autopilot` itself,
//    mirroring the payload shapes read from `_onSetCourse`. world.js stays untouched.
//
// ─── Delegation is EDGE-TRIGGERED, never level-triggered ──────────────────────────────────────────
//
// The autopilot is armed EXACTLY ONCE per leg, on the transition into that leg (`armedLegIndex`).
// This is load-bearing. flightV3's `stopAutopilot` sets `autopilot.active = false` when the player
// touches the stick ('manual') or the target evaporates ('lost-target'); it does not know this system
// exists. A level-triggered follower that re-armed every tick would re-arm on the tick after the
// player grabbed the controls, and the two would fight for the ship forever. Instead we OBSERVE
// `nav:autopilot`: 'arrived' advances the leg, 'manual'/'lost-target' funnels into the single
// interrupt() transition. Echoes of our own arm ('armed') are ignored.
//
// ─── Auto-brake: decide WHEN, delegate the STOP ───────────────────────────────────────────────────
//
// ADR D5 says the route follower auto-brakes (unlike a manual burn, where overshoot must stay
// possible) and flip-and-burns when `estimateBrakingSolution` reports it as `bestMode`. The local
// autopilot ALREADY flies a full terminal stop — `terminalBrake` / `counterVelocityInput` /
// `shouldBrake` at `flightV3.js:604-635`. Injecting brake input on top of that would be double
// control of one ship. So the auto-brake responsibility discharged here is the SEQUENCING half:
// consume `estimateBrakingSolution().bestMode` (already computed — never re-derived) to choose the
// HANDOFF RANGE, release the travel drive, and hand the ship to the autopilot while the stop is still
// achievable. `bestMode === 'flipBurn'` yields the longer flip-inclusive handoff distance, so the
// flip-and-burn has room to happen; the autopilot then flies it.
//
// Determinism: no Math.random, no Date.now. This system is absent from `scripts/sf-sim.mjs`'s curated
// systems array, so it cannot move the 47a golden (verified empirically with check:sim:compare).

import { finite, finiteXZ } from '../core/math.js';
import { buildAtlasIndex, gateNodeId } from '../core/atlasIndex.js';
import { gateAuditFor, gateTransitClosed } from '../data/worldPressure.js';
import { flightRouteZone } from '../data/sectorZones.js';
import { estimateBrakingSolution } from '../core/flight/flightTelemetry.js';
import { resolvePropulsionProfile } from '../core/flight/propulsionCatalog.js';

export const ROUTE_EXECUTOR_SCHEMA = 'route_executor_v1';

/** The six executor states. `arrived` and `interrupted` are both terminal-for-now and both RESUMABLE:
 *  neither clears the itinerary, so a route is never orphaned. */
export const ROUTE_EXECUTOR_STATUS = Object.freeze({
  IDLE: 'idle',
  ACQUIRING: 'acquiring',
  TRANSITING: 'transiting',
  APPROACHING: 'approaching',
  ARRIVED: 'arrived',
  INTERRUPTED: 'interrupted',
});

/** Multiplier on the braking solution's stopping distance when choosing the transit->approach
 *  handoff. Above 1 so the autopilot inherits the ship with margin in hand rather than already
 *  behind the stop; the autopilot's own terminal logic then owns the actual deceleration. */
const HANDOFF_MARGIN = 1.35;

/** Floor on the handoff range. At low speed the braking solution is tiny, and handing off 20 WU from
 *  a gate would leave the follower "transiting" for a leg it has effectively already flown. */
const HANDOFF_MIN_WU = 900;

/** Arrival radius handed to the autopilot for a gate leg. Gates are large and the handoff only needs
 *  to put the ship in the transition volume, not park it on a hardpoint. Clamped by world's own
 *  12..500 band so it stays a legal autopilot payload. */
const GATE_ARRIVAL_RADIUS = 260;

/** Arrival radius for the final destination anchor — tighter, because this is where the player
 *  actually wants to be, not a doorway they are passing through. */
const DESTINATION_ARRIVAL_RADIUS = 180;

function sameXZ(a, b) {
  return finiteXZ(a) && finiteXZ(b) && a.x === b.x && a.z === b.z;
}

function playerEntity(state) {
  return state && state.entities && state.playerId ? state.entities.get(state.playerId) || null : null;
}

/**
 * Resolve one route leg to a canonical GLOBAL target position through the atlas.
 *
 * The atlas (`src/core/atlasIndex.js`) is the one module that composes authored sector-local anchors
 * into `global_v1`, which is the frame `nav.autopilot.target` is read in. This system is its first
 * production consumer — that is deliberate, and the conversion is NOT duplicated here.
 *
 * Preference order:
 *   1. the gate node in `from` that points at `to` — the physical object the ship actually flies to;
 *   2. the destination SECTOR node — used when the leg is a corridor (continuous free-flight
 *      geography, no gate authored) or when a gate carries no authored anchor.
 * A leg that resolves to neither has no flyable endpoint and is reported as unresolved; the caller
 * turns that into an `interrupted` executor rather than steering at a fabricated (0,0).
 */
function resolveLegTarget(atlas, fromSectorId, toSectorId, isFinal) {
  const gate = atlas.getNode(gateNodeId(fromSectorId, toSectorId));
  const sector = atlas.getNode(toSectorId);
  if (gate && gate.hasPosition) {
    // The atlas's generic gate name contains the record ID. On the helm use
    // the destination the pilot saw in the chart. Keep any named gate intact.
    const named = gate.name && gate.name !== `Gate to ${toSectorId}`;
    return {
      targetNodeId: gate.id,
      targetKind: 'gate',
      target: { x: gate.globalPos.x, z: gate.globalPos.z },
      arrivalRadius: isFinal ? DESTINATION_ARRIVAL_RADIUS : GATE_ARRIVAL_RADIUS,
      label: named ? gate.name : sector?.name ? `Gate to ${sector.name}` : 'Jump gate',
    };
  }
  if (sector && sector.hasPosition) {
    return {
      targetNodeId: sector.id,
      targetKind: 'sector',
      target: { x: sector.globalPos.x, z: sector.globalPos.z },
      arrivalRadius: isFinal ? DESTINATION_ARRIVAL_RADIUS : GATE_ARRIVAL_RADIUS,
      label: sector.name || toSectorId,
    };
  }
  return null;
}

/**
 * Decompose `nav.route` into ordered executor legs. Route legs are already sector-to-sector pairs
 * produced by world's Dijkstra (`world.js:2157-2168`), so leg ORDER is inherited, never recomputed —
 * re-planning here would be a second route planner competing with the shipped one.
 */
function playerDriveOut(state) {
  const player = state && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId)
    : null;
  const book = state && state.combat && state.combat.entities;
  if (!book || !player || player.id == null) return false;
  const runtime = book[String(player.id)];
  const drive = runtime && runtime.subsystems && runtime.subsystems.subsystem_drive;
  return !!(drive && drive.effectiveDisabled === true);
}

function weldedGateLeg(legs, state) {
  if (!Array.isArray(legs)) return null;
  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i];
    if (!leg || leg.via === 'drive') continue;
    if (gateTransitClosed(state, leg.fromSectorId, leg.toSectorId)) return leg;
  }
  return null;
}

function decomposeRoute(route, atlas) {
  const source = route && Array.isArray(route.legs) ? route.legs : [];
  const legs = [];
  for (let i = 0; i < source.length; i++) {
    const leg = source[i];
    if (!leg || typeof leg.from !== 'string' || typeof leg.to !== 'string') continue;
    const isFinal = i === source.length - 1;
    const resolved = finiteXZ(leg.target) ? {
      targetNodeId: null, targetKind: 'fix', target: leg.target,
      arrivalRadius: leg.arrivalRadius || DESTINATION_ARRIVAL_RADIUS, label: leg.label,
    } : resolveLegTarget(atlas, leg.from, leg.to, isFinal);
    if (resolved && leg.travelVia === 'drive' && !finiteXZ(leg.target)) {
      // A dark departure is flown beside the watched gate approach before the normal drive jump.
      const origin = atlas.getNode(leg.from)?.globalPos;
      const dx = resolved.target.x - (origin?.x || 0), dz = resolved.target.z - (origin?.z || 0);
      const length = Math.hypot(dx, dz) || 1;
      resolved.target = { x: resolved.target.x - dz / length * 700, z: resolved.target.z + dx / length * 700 };
      resolved.targetKind = 'dark-lane';
      resolved.label = `Dark lane · ${atlas.getNode(leg.to)?.name || resolved.label}`;
    }
    legs.push({
      index: legs.length,
      fromSectorId: leg.from,
      toSectorId: leg.to,
      final: isFinal,
      via: leg.travelVia || 'gate',
      resolved: !!resolved,
      targetNodeId: resolved ? resolved.targetNodeId : null,
      targetKind: resolved ? resolved.targetKind : null,
      target: resolved ? resolved.target : null,
      arrivalRadius: resolved ? resolved.arrivalRadius : GATE_ARRIVAL_RADIUS,
      label: resolved ? resolved.label : `${leg.from} → ${leg.to}`,
    });
  }
  return legs;
}

/**
 * Do the executor's stored legs still describe the plotted route? The executor snapshots
 * `nav.route.legs` at engage time and flies THAT copy, but `nav.route` is replotted underneath
 * it — the chart's "Set Course", `world:requestRoute`, a mission retarget through
 * `ui:setCourse`, or a hop consumed by the unengaged-arrival path all replace the legs array.
 * This is the same identity `restoredRouteIssue` enforces across a save boundary, applied to
 * live mutation: every leg names the same from/to pair in the same order, or the stored
 * itinerary is the abandoned course and must not be flown.
 */
function legsMatchRoute(routeLegs, executorLegs) {
  if (!Array.isArray(routeLegs) || !Array.isArray(executorLegs)) return false;
  if (routeLegs.length !== executorLegs.length) return false;
  for (let i = 0; i < routeLegs.length; i++) {
    const planned = routeLegs[i];
    const stored = executorLegs[i];
    if (!planned || !stored
        || planned.from !== stored.fromSectorId
        || planned.to !== stored.toSectorId
        || (planned.travelVia || 'gate') !== (stored.via || 'gate')
        || (finiteXZ(planned.target) && !sameXZ(planned.target, stored.target))) return false;
  }
  return true;
}

function makeExecutor(legs, destinationSectorId) {
  return {
    schema: ROUTE_EXECUTOR_SCHEMA,
    status: ROUTE_EXECUTOR_STATUS.ACQUIRING,
    engaged: true,
    legIndex: 0,
    legs,
    destinationSectorId,
    // Edge-trigger bookkeeping: which leg the autopilot is currently armed for. null = not armed.
    armedLegIndex: null,
    interruptReason: null,
    brakeMode: null,
    handoffWU: null,
    handoffRequestedLegIndex: null,
  };
}

/**
 * The public executor summary. Emitted on `nav:routeExecutor` at every transition so UI, HUD and the
 * acceptance harness read one shape instead of each reaching into the subtree.
 */
export function summarizeExecutor(executor) {
  if (!executor) {
    return { status: ROUTE_EXECUTOR_STATUS.IDLE, engaged: false, legIndex: 0, legCount: 0 };
  }
  const legs = Array.isArray(executor.legs) ? executor.legs : [];
  const leg = legs[executor.legIndex] || null;
  return {
    schema: ROUTE_EXECUTOR_SCHEMA,
    status: executor.status,
    engaged: executor.engaged === true,
    legIndex: executor.legIndex,
    legCount: legs.length,
    destinationSectorId: executor.destinationSectorId || null,
    legFrom: leg ? leg.fromSectorId : null,
    legTo: leg ? leg.toSectorId : null,
    legLabel: leg ? leg.label : null,
    interruptReason: executor.interruptReason || null,
    brakeMode: executor.brakeMode || null,
    resumable: !!legs.length && executor.status !== ROUTE_EXECUTOR_STATUS.ARRIVED,
  };
}

/**
 * Validate only the durable identity of a restored itinerary. Persisted target coordinates stay
 * authoritative so an old save is not silently retargeted when authored positions move, but the
 * sectors, leg chain and named target must still exist in the current atlas. A structurally valid
 * stale save is otherwise able to arm the autopilot toward an arbitrary cached point.
 */
function restoredRouteIssue(nav, atlas, currentSectorId) {
  const route = nav && nav.route;
  if (!route) return null;
  const routeLegs = Array.isArray(route.legs) ? route.legs : [];
  if (!routeLegs.length) return { reason: 'malformed-route', detail: 'empty itinerary' };

  for (let i = 0; i < routeLegs.length; i++) {
    const leg = routeLegs[i];
    const from = leg && leg.from;
    const to = leg && leg.to;
    const fromNode = typeof from === 'string' ? atlas.getNode(from) : null;
    const toNode = typeof to === 'string' ? atlas.getNode(to) : null;
    if (!fromNode || fromNode.kind !== 'sector') {
      return { reason: 'unknown-sector', detail: from || `leg ${i + 1} origin` };
    }
    if (!toNode || toNode.kind !== 'sector') {
      return { reason: 'unknown-sector', detail: to || `leg ${i + 1} destination` };
    }
    if (i > 0 && routeLegs[i - 1].to !== from) {
      return { reason: 'discontinuous-route', detail: `leg ${i} → ${i + 1}` };
    }
    if (!resolveLegTarget(atlas, from, to, i === routeLegs.length - 1)) {
      return { reason: 'unresolved-leg', detail: `${from} → ${to}` };
    }
  }

  const executor = nav.executor;
  if (!executor) {
    if (currentSectorId && routeLegs[0].from !== currentSectorId) {
      return { reason: 'origin-mismatch', detail: currentSectorId };
    }
    return null;
  }

  const executorLegs = Array.isArray(executor.legs) ? executor.legs : [];
  if (executor.schema !== ROUTE_EXECUTOR_SCHEMA || executorLegs.length !== routeLegs.length) {
    return { reason: 'executor-mismatch', detail: 'schema or leg count' };
  }
  if (!Object.values(ROUTE_EXECUTOR_STATUS).includes(executor.status)) {
    return { reason: 'executor-mismatch', detail: 'unknown status' };
  }
  if (!Number.isInteger(executor.legIndex)
      || executor.legIndex < 0
      || executor.legIndex >= executorLegs.length) {
    return { reason: 'executor-mismatch', detail: 'invalid leg index' };
  }
  if (executor.destinationSectorId !== routeLegs[routeLegs.length - 1].to) {
    return { reason: 'executor-mismatch', detail: 'destination changed' };
  }

  for (let i = 0; i < executorLegs.length; i++) {
    const stored = executorLegs[i];
    const planned = routeLegs[i];
    if (!stored
        || stored.fromSectorId !== planned.from
        || stored.toSectorId !== planned.to
        || stored.index !== i
        || stored.resolved !== true
        || !finiteXZ(stored.target)) {
      return { reason: 'executor-mismatch', detail: `leg ${i + 1}` };
    }
    if (stored.targetNodeId && !atlas.getNode(stored.targetNodeId)) {
      return { reason: 'unknown-target', detail: stored.targetNodeId };
    }
  }

  const expectedSectorId = executor.status === ROUTE_EXECUTOR_STATUS.ARRIVED
    ? routeLegs[routeLegs.length - 1].to
    : routeLegs[executor.legIndex].from;
  if (currentSectorId && currentSectorId !== expectedSectorId) {
    return { reason: 'origin-mismatch', detail: currentSectorId };
  }
  return null;
}

/**
 * A dossier focus is not a plotted itinerary. True only when that focus names the sector
 * already at the end of nav.route, or a station the atlas places in that sector.
 * Never writes nav.route and never reads the entity ref.
 */
export function considerEntityRoute(nav, payload, atlas) {
  const route = payload && payload.route;
  const focus = route && typeof route.focus === 'string' ? route.focus : '';
  const colon = focus.indexOf(':');
  if (colon <= 0) return false;
  const kind = focus.slice(0, colon);
  const id = focus.slice(colon + 1);
  if (!id || !atlas || typeof atlas.getNode !== 'function') return false;

  let sectorId = '';
  if (kind === 'sector') {
    const node = atlas.getNode(id);
    if (!node || node.kind !== 'sector') return false;
    sectorId = id;
  } else if (kind === 'station') {
    const node = atlas.getNode(id);
    if (!node || node.kind !== 'station' || typeof node.sectorId !== 'string' || !node.sectorId) return false;
    sectorId = node.sectorId;
  } else {
    return false;
  }

  const legs = nav && nav.route && Array.isArray(nav.route.legs) ? nav.route.legs : null;
  if (!legs || !legs.length) return false;
  const last = legs[legs.length - 1];
  return !!(last && last.to === sectorId);
}

export const routeFollower = {
  name: 'routeFollower',

  init(ctx) {
    this.state = ctx.state;
    this.bus = ctx.bus;
    // Built once. The atlas is a pure derived read model over authored data (ADR D2) — it does not
    // tick and it does not change at runtime, so rebuilding it per engage would be pure waste.
    this._atlas = ctx.atlas || buildAtlasIndex();
    // Guard against re-entrancy: we emit `nav:autopilot` when arming a leg, and we also SUBSCRIBE to
    // `nav:autopilot`. Without this the arm would immediately observe itself.
    this._emittingAutopilot = false;

    const bus = this.bus;
    if (!bus || typeof bus.on !== 'function') return;

    // ENGAGE is a distinct explicit act, separate from plotting (product direction, ADR D6).
    bus.on('nav:engageRoute', (p) => this.engage(p || {}));
    // The dossier verb already emits ui:entityRoute. Engage only when that focus is the
    // destination on the plotted route. Do not plot, and do not emit ui:setCourse.
    bus.on('ui:entityRoute', (payload) => {
      if (!considerEntityRoute(this.state && this.state.nav, payload, this._atlas)) return;
      bus.emit('nav:engageRoute', {});
    });
    bus.on('nav:abortRoute', (p) => this.interrupt((p && p.reason) || 'manual', p || {}));

    // Observe the delegated controller rather than polling it — see the edge-trigger note above.
    bus.on('nav:autopilot', (p) => this._onAutopilot(p));

    // A gate request can be rejected immediately or its accepted charge can later abort. While the
    // gate handoff latch is live, that receipt belongs to this executor and must become an explicit
    // resumable interruption instead of leaving the route claiming it is still in transit.
    bus.on('jump:chargeAbort', (p) => this._onJumpChargeAbort(p || {}));
    // Staying in Ashfall resolves the deferred departure before any jump is charged.
    bus.on('endgame:chosen', (p) => this._onEndingChosen(p || {}));

    // Gate handoff: crossing into the leg's destination sector completes that leg, whether the
    // transition came from a gate jump or continuous M2a geography.
    bus.on('sector:enter', (p) => this._onSectorEnter(p || {}));

    // Combat interrupts travel. Weapon hits arrive as combat:damage; the older hit and
    // route-damage receipts stay covered too.
    bus.on('combat:hit', (p) => this._onCombatHit(p));
    bus.on('combat:routeDamage', (p) => this._onCombatHit(p));
    bus.on('combat:damage', (p) => this._onHullStrike(p));

    // A restored save revalidates durable route identity before UI or the autopilot can consume it.
    bus.on('save:loaded', () => this._onSaveLoaded());
  },

  /**
   * Engage (or RESUME) the plotted route. Idempotent while already engaged.
   *
   * Resume semantics are why interruption never orphans an itinerary: an `interrupted` executor keeps
   * its legs and its legIndex, so engaging again picks up the same trip at the same leg instead of
   * re-planning from scratch and losing the player's progress.
   */
  engage(payload = {}) {
    const state = this.state;
    const nav = state && state.nav;
    if (!nav) return null;

    const route = nav.route;
    if (!route || !Array.isArray(route.legs) || !route.legs.length) {
      this._emit('nav:routeExecutorDenied', { reason: 'no-route' });
      this._emit('toast', { text: 'Plot a route first', kind: 'warn', ttl: 1.6 });
      return null;
    }

    const existing = nav.executor;
    const welded = weldedGateLeg(decomposeRoute(route, this._atlas), state);
    if (welded) {
      const audit = gateAuditFor(state, welded.fromSectorId, welded.toSectorId);
      const name = audit && audit.gateName ? audit.gateName : 'That gate';
      this._emit('nav:routeExecutorDenied', { reason: 'gate-closed', toSectorId: welded.toSectorId });
      this._emit('toast', { text: `${name} is welded shut — the route can't take it`, kind: 'warn', ttl: 2.2 });
      return null;
    }
    if (playerDriveOut(state)) {
      if (existing && existing.engaged === true) this.interrupt('drive-out');
      this._emit('nav:routeExecutorDenied', { reason: 'drive-out' });
      this._emit('toast', { text: 'Drive out — the route can\'t hold', kind: 'warn', ttl: 1.6 });
      return null;
    }

    const resumable = existing
      && Array.isArray(existing.legs)
      && existing.legs.length
      && existing.status !== ROUTE_EXECUTOR_STATUS.ARRIVED
      && payload.restart !== true
      // Resume only picks up THIS plot. A replot (map chart, world:requestRoute, a mission
      // retarget via ui:setCourse) or a hop consumed while unengaged leaves the stored legs
      // describing an itinerary the player has already abandoned — resuming it would fly the
      // old destination while map/HUD shows the new route. Diverged legs decompose fresh.
      && legsMatchRoute(route.legs, existing.legs);

    if (resumable) {
      existing.engaged = true;
      existing.interruptReason = null;
      existing.armedLegIndex = null; // force a fresh arm for the leg we are resuming on
      existing.handoffRequestedLegIndex = null; // ...and let it ask for its gate handoff again
      existing.status = ROUTE_EXECUTOR_STATUS.ACQUIRING;
      this._publish('resumed');
      return existing;
    }

    const legs = decomposeRoute(route, this._atlas);
    if (!legs.length) {
      this._emit('nav:routeExecutorDenied', { reason: 'undecomposable-route' });
      this._emit('toast', { text: 'That route has no flyable leg', kind: 'warn', ttl: 1.6 });
      return null;
    }
    const destination = legs[legs.length - 1].toSectorId;
    nav.executor = makeExecutor(legs, destination);
    this._publish('engaged');
    return nav.executor;
  },

  /**
   * The ONE interruption transition. Manual abort, combat, and a lost leg all funnel here so there is
   * exactly one code path that can stop the follower, and exactly one place that guarantees the
   * itinerary survives. Disarms the autopilot we armed; leaves `nav.route` and the legs intact.
   */
  interrupt(reason = 'manual', payload = {}) {
    const nav = this.state && this.state.nav;
    const executor = nav && nav.executor;
    if (!executor) return null;
    if (executor.status === ROUTE_EXECUTOR_STATUS.ARRIVED) return executor;
    if (executor.engaged !== true && executor.status === ROUTE_EXECUTOR_STATUS.INTERRUPTED) {
      return executor;
    }
    executor.engaged = false;
    executor.status = ROUTE_EXECUTOR_STATUS.INTERRUPTED;
    executor.interruptReason = String(reason || 'manual');
    executor.armedLegIndex = null;
    executor.handoffRequestedLegIndex = null;
    executor.brakeMode = null;
    executor.handoffWU = null;
    this._releaseTravelDrive('interrupted');
    this._disarmAutopilot(executor.interruptReason);
    this._publish('interrupted', { reason: executor.interruptReason, detail: payload.detail || null });
    return executor;
  },

  /**
   * The tick.
   *
   * STRICT NO-OP CONTRACT: the first four guards below return before touching anything at all — no
   * lazy subtree creation, no field writes, no events. That is provable by inspection, and it is why
   * `update()` never calls the executor constructor: only `engage()` may create `nav.executor`.
   */
  update(dt, state) {
    const nav = state && state.nav;
    if (!nav) return;
    if (nav.autoTravel !== true) return;                       // gate 1: no travel intent
    const route = nav.route;
    if (!route || !Array.isArray(route.legs) || !route.legs.length) return;  // gate 2: no route
    const executor = nav.executor;
    if (!executor) return;                                     // gate 3: plotted but never engaged
    if (executor.engaged !== true) return;                     // gate 4: engage is a separate act
    if (playerDriveOut(state)) {
      this.interrupt('drive-out');
      this._emit('toast', { text: 'Drive out — the route can\'t hold', kind: 'warn', ttl: 1.6 });
      return;
    }
    // ── everything past this line runs only for an explicitly engaged route ──

    const legs = Array.isArray(executor.legs) ? executor.legs : [];

    // A replot replaces `nav.route` underneath an engaged executor — without this check the
    // ship keeps sequencing the abandoned itinerary (the gate-handoff latch below would hide
    // the divergence for the entire charge window, and a `world:requestRoute` replot never
    // disarms the autopilot at all). Interrupting is resumable: the next engage decomposes the
    // live route, matching the plot-vs-engage separation — flying a route nobody engaged is
    // not this system's call to make. Checked before leg resolution so a stale executor
    // walking off the end of its old itinerary cannot `_complete()` the NEW plot.
    if (!legsMatchRoute(route.legs, legs)) {
      this.interrupt('route-changed');
      return;
    }

    const leg = legs[executor.legIndex];
    if (!leg) {
      this._complete();
      return;
    }
    if (!leg.resolved || !finiteXZ(leg.target)) {
      // A leg with no flyable endpoint is a LOST LEG, not a reason to steer at a fabricated origin.
      this.interrupt('lost-leg', { detail: leg.toSectorId });
      return;
    }

    // Reaching a sector gate retires the local autopilot before world begins its charge. From that
    // point until `sector:enter`, the inactive controller is expected: the jump state machine owns
    // the ship's transition. Do not misclassify that handoff window as a silently lost autopilot,
    // and do not re-request the travel drive while the world is already taking the leg across.
    if (executor.handoffRequestedLegIndex === executor.legIndex) return;

    // Arm the delegated controller exactly once per leg (edge-triggered — see the header).
    if (executor.armedLegIndex !== executor.legIndex) {
      this._armLeg(executor, leg);
    } else if (!nav.autopilot || nav.autopilot.active !== true) {
      // We armed this leg, and the controller we handed the ship to is no longer flying it — but no
      // `nav:autopilot` stop ever reached us. That happens whenever the autopilot is deactivated
      // outside the event seam: a foreign system disarming it, a restored save, a dropped event.
      //
      // The one thing we must NOT do here is re-arm. Re-arming on a controller that just went
      // inactive is precisely the fight-for-the-ship failure mode the edge trigger exists to
      // prevent: if the player is the reason it went inactive, a re-arm hands the ship straight back
      // to the autopilot, every tick, forever. So a silently lost controller is an INTERRUPTION —
      // resumable like every other one — rather than a stall in transit or a tug of war.
      this.interrupt('autopilot-lost');
      return;
    }

    const player = playerEntity(state);
    if (!player || !finiteXZ(player.pos)) return;

    const dx = leg.target.x - finite(player.pos.x);
    const dz = leg.target.z - finite(player.pos.z);
    const dist = Math.sqrt(dx * dx + dz * dz);

    // Consume the ALREADY-COMPUTED braking solution to choose the handoff range. `bestMode` decides
    // whether the flip-inclusive distance or the direct distance is the one with authority; neither
    // number is re-derived here.
    const handoff = this._handoffRange(state, player, leg);
    executor.handoffWU = handoff.rangeWU;

    if (dist > handoff.rangeWU) {
      this._setStatus(executor, ROUTE_EXECUTOR_STATUS.TRANSITING);
      this._requestTravelDrive(leg, dist);
      return;
    }

    // Terminal handoff: release the travel drive and let the local autopilot fly the stop, flipping
    // and burning if that is what the solution says is fastest.
    if (executor.status !== ROUTE_EXECUTOR_STATUS.APPROACHING) {
      executor.brakeMode = handoff.bestMode;
      this._releaseTravelDrive('approach');
      this._setStatus(executor, ROUTE_EXECUTOR_STATUS.APPROACHING);
      this._emit('nav:routeBrake', {
        legIndex: executor.legIndex,
        bestMode: handoff.bestMode,
        rangeWU: handoff.rangeWU,
        distanceWU: dist,
      });
    }
  },

  // ───────────────────────────────────────────────────────────────────────────────────────────────
  // delegation
  // ───────────────────────────────────────────────────────────────────────────────────────────────

  /**
   * Arm the LOCAL AUTOPILOT for one leg by writing `state.nav.autopilot` in the exact shape
   * `world._onSetCourse` writes (`world.js:2073-2090`) and emitting the same two events.
   *
   * We deliberately do NOT emit `ui:setCourse`: its pos-branch nulls `nav.route` and clears
   * `nav.autoTravel`, which would delete the itinerary we are mid-way through following.
   */
  _armLeg(executor, leg) {
    const nav = this.state && this.state.nav;
    if (!nav) return;
    const pos = { x: leg.target.x, z: leg.target.z };
    const label = leg.label || `${leg.fromSectorId} → ${leg.toSectorId}`;

    nav.waypoint = {
      kind: 'route',
      label,
      reason: `Route leg ${executor.legIndex + 1}/${executor.legs.length}`,
      pos,
      // The leg owns the transition into its destination sector — stamping it lets the
      // sector-enter retire report a truthful 'arrived' instead of 'lost-target' on the
      // burn the leg itself earned.
      targetSectorId: leg.toSectorId,
    };
    nav.autopilot = {
      active: true,
      target: pos,
      targetEntityId: null,
      label,
      arrivalRadius: leg.arrivalRadius,
      status: 'armed',
    };
    executor.armedLegIndex = executor.legIndex;
    this._setStatus(executor, ROUTE_EXECUTOR_STATUS.ACQUIRING);

    this._emit('nav:waypoint', nav.waypoint);
    this._emittingAutopilot = true;
    try {
      this._emit('nav:autopilot', nav.autopilot);
    } finally {
      this._emittingAutopilot = false;
    }
  },

  _disarmAutopilot(reason) {
    const nav = this.state && this.state.nav;
    const autopilot = nav && nav.autopilot;
    if (!nav) return;

    // The route follower owns only route-kind guidance. Retire that guidance even when flightV3 has
    // already set active=false (manual/lost-target arrives here through nav:autopilot), otherwise
    // the HUD keeps drawing a braking cue toward the abandoned leg. A local/manual waypoint is not
    // ours and is deliberately left intact.
    const routeWaypoint = nav.waypoint && nav.waypoint.kind === 'route' ? nav.waypoint : null;
    const executor = nav.executor;
    const leg = executor && Array.isArray(executor.legs) ? executor.legs[executor.legIndex] : null;
    const routeTarget = !!(autopilot && (
      sameXZ(autopilot.target, routeWaypoint && routeWaypoint.pos)
      || sameXZ(autopilot.target, leg && leg.target)
    ));
    const wasActive = !!(autopilot && autopilot.active === true);
    if (!wasActive && !routeWaypoint && !routeTarget) return;

    if (autopilot) {
      autopilot.active = false;
      autopilot.status = reason || 'idle';
      if (routeTarget) {
        autopilot.target = null;
        autopilot.targetEntityId = null;
        autopilot.stable = null;
        autopilot.label = '';
        autopilot.initialDistance = null;
      }
    }
    if (routeWaypoint) {
      // A named entrance remains the pilot's local mark, exactly as if
      // they had chosen Fly to entrance after the jump. Never retain an
      // abandoned leg or a transient gate as a local fix.
      const last = nav.route?.legs?.at(-1);
      const site = reason === 'arrived' && executor?.status === ROUTE_EXECUTOR_STATUS.ARRIVED
        && last?.to === this.state.world?.currentSectorId && sameXZ(last?.target, routeWaypoint.pos)
        && flightRouteZone(last);
      nav.waypoint = site ? { kind:'zone', label:site.name, reason:site.name, pos:routeWaypoint.pos } : null;
      this._emit('nav:waypoint', nav.waypoint);
    }
    if (autopilot && (wasActive || routeTarget)) {
      this._emittingAutopilot = true;
      try {
        this._emit('nav:autopilot', autopilot);
      } finally {
        this._emittingAutopilot = false;
      }
    }
  },

  /**
   * Travel-drive adapter seam (packet W1-A owns the system; this file must not import it).
   *
   * Expressed as bus intents plus a defensive read, so this follower composes with the travel drive
   * when it lands and is a harmless no-op until then. The follower never writes drive state itself —
   * that would be a second writer on an axis W1-A owns.
   */
  _requestTravelDrive(leg, distanceWU) {
    if (this._travelRequested) return;
    this._travelRequested = true;
    this._emit('travel:request', {
      reason: 'route-transit',
      legIndex: leg.index,
      toSectorId: leg.toSectorId,
      distanceWU,
    });
  },

  _releaseTravelDrive(reason) {
    if (!this._travelRequested) return;
    this._travelRequested = false;
    this._emit('travel:release', { reason });
  },

  /**
   * Choose the transit -> approach handoff range from the braking solution the flight telemetry
   * module already computes. `bestMode` selects which distance has authority; a flip-and-burn needs
   * the longer runway because the turn happens while coasting.
   */
  _handoffRange(state, player, leg) {
    let bestMode = 'direct';
    let stopDistance = 0;
    try {
      const profile = resolvePropulsionProfile(player, state);
      const solution = estimateBrakingSolution(
        { pos: player.pos, vel: player.vel, rot: player.rot, angVel: player.angVel },
        profile,
      );
      bestMode = solution.bestMode || 'direct';
      const candidate = bestMode === 'flipBurn' ? solution.flipBurnDistance : solution.directDistance;
      stopDistance = Number.isFinite(candidate) ? candidate : 0;
    } catch {
      // A profile we cannot resolve must not strand the follower in transit forever; fall back to the
      // floor, which hands off early. Early is safe: the autopilot cruises as well as it brakes.
      bestMode = 'direct';
      stopDistance = 0;
    }
    const rangeWU = Math.max(
      HANDOFF_MIN_WU,
      stopDistance * HANDOFF_MARGIN + finite(leg.arrivalRadius, GATE_ARRIVAL_RADIUS),
    );
    return { bestMode, rangeWU, stopDistance };
  },

  // ───────────────────────────────────────────────────────────────────────────────────────────────
  // observation
  // ───────────────────────────────────────────────────────────────────────────────────────────────

  _onAutopilot(payload) {
    if (this._emittingAutopilot) return;               // ignore the echo of our own arm
    const nav = this.state && this.state.nav;
    const executor = nav && nav.executor;
    if (!executor || executor.engaged !== true) return;
    const status = payload && payload.status;
    if (status === 'arrived') {
      // "Arrived" from the local autopilot means it reached the WAYPOINT it was armed with. For a
      // sector-changing leg that waypoint is the GATE (see resolveLegTarget), not the destination —
      // so treating it as leg completion declared the whole itinerary finished while the ship was
      // still sitting in the origin sector, with zero jump receipts. Measured: executor
      // status='arrived', executorClaimedArrived=true, ship in sector_helios_prime, jump receipts
      // {chargeStart:0, start:0, arrive:0, sectorEnter:0}. That is precisely the fake-success this
      // program exists to remove, and in its own centrepiece system.
      //
      // A sector-changing leg completes ONLY on a real `sector:enter` for its destination, which
      // `_onSectorEnter` already handles. Reaching the gate is the cue to perform the handoff.
      const legs = Array.isArray(executor.legs) ? executor.legs : [];
      const leg = legs[executor.legIndex];
      const currentSectorId = this.state && this.state.world && this.state.world.currentSectorId;
      const needsSectorChange = !!(leg && leg.toSectorId && leg.toSectorId !== currentSectorId);
      if (needsSectorChange) {
        this._requestGateHandoff(executor, leg);
        return;
      }
      this._advanceLeg('autopilot-arrived');
      return;
    }
    // The player took the stick, or the leg endpoint evaporated. flightV3's stopAutopilot does not
    // know this system exists, so this observation is the ONLY thing standing between us and a
    // re-arm fight for control of the ship.
    if (status === 'manual' || status === 'lost-target' || status === 'ship-lost') {
      this.interrupt(status);
    }
  },

  _onJumpChargeAbort(payload) {
    const nav = this.state && this.state.nav;
    const executor = nav && nav.executor;
    if (!executor || executor.engaged !== true || payload.unfiled === true) return;
    if (executor.handoffRequestedLegIndex !== executor.legIndex) return;
    const reason = String(payload.reason || 'rejected');
    this.interrupt(`gate-${reason}`, { detail: reason });
  },

  _onEndingChosen({ choice }) {
    const state = this.state;
    if (choice !== 'D' || state.jump?.state !== 'IDLE') return;
    const executor = state.nav?.executor;
    if (!executor?.engaged || executor.handoffRequestedLegIndex !== executor.legIndex) return;
    const leg = executor.legs?.[executor.legIndex];
    if (!leg || leg.fromSectorId !== state.world?.currentSectorId || leg.fromSectorId === leg.toSectorId) return;
    this.interrupt('stayed-at-ashfall');
  },

  _onSectorEnter({ sectorId, enterEpoch, noTeleport, continuous }) {
    const nav = this.state && this.state.nav;
    const executor = nav && nav.executor;
    if (!nav || !sectorId) return;

    // A queued-tail delivery (cap-overflow force-drain) carries the departed enter's epoch —
    // its sectorId-keyed mutations would retire live nav waypoints and slice legs for the
    // sector the player already left. Epochless synthetic payloads always run.
    if (enterEpoch != null && this.state.world
        && this.state.world.enterSerial != null && enterEpoch !== this.state.world.enterSerial) return;

    // A continuous corridor membership flip (noTeleport — free-flight Voronoi crossing) is
    // bookkeeping only: the ship keeps its global pose and every nav fix still names a real,
    // reachable place in the shared global_v1 frame. Only a teleporting enter — a gate jump,
    // a drive jump, a cross-sector recovery — can strand a course aimed back at the departed
    // region (review: the frame premise matters — nav coordinates are global, not local).
    // world.enterSector always stamps both flags on its emits (continuous implies noTeleport);
    // honoring either keeps a foreign continuous producer from retiring a still-valid course.
    if (noTeleport !== true && continuous !== true) this._retireArrivedGateWaypoint(sectorId);

    // The chart's adjacent-sector primary action is intentionally "Set Course & Jump": it starts
    // the public world jump before the player has engaged a route executor. `ui:setCourse` still
    // plots the one-hop route for truthful map/HUD guidance, so sector entry must consume that plot
    // even though there is no controller to advance it. Otherwise the completed gate remains behind
    // the player as OUT OF RANGE and the next Continue rejects it as a stale saved route.
    //
    // A longer unengaged plot advances one leg without arming any assist. Engaged itineraries keep
    // using the executor path below, which owns their waypoint, autopilot, and transition receipts.
    //
    // "Unengaged" must mean NOT FLYING, not merely "no executor object": a completed or interrupted
    // executor stays on nav.executor until the next engage/save cycle, and it owns nothing the ship
    // is doing. Letting its mere presence suppress this path strands a one-hop "Set Course & Jump"
    // plotted after a finished route — the jump lands, the plot survives, and the next Continue
    // reports it as a stale saved route. A non-flying executor's legs are checkpoint state; they
    // may be sliced here and re-validated against the live route on the next engage.
    if (!executor || executor.engaged !== true) {
      const route = nav.route;
      const legs = route && Array.isArray(route.legs) ? route.legs : [];
      const completed = legs[0];
      if (!completed || completed.to !== sectorId) return;
      const remaining = legs.slice(1);
      if (remaining.length) {
        nav.route = {
          ...route,
          legs: remaining,
          totalHops: remaining.length,
          totalFuel: remaining.reduce(
            (sum, leg) => sum + (Number.isFinite(leg && leg.fuel) ? leg.fuel : 0),
            0,
          ),
        };
        return;
      }
      this._disarmAutopilot('arrived');
      nav.route = null;
      nav.autoTravel = false;
      this._publish('arrived', { reason: 'sector-enter', destinationSectorId: sectorId });
      return;
    }

    const leg = (executor.legs || [])[executor.legIndex];
    if (!leg || leg.toSectorId !== sectorId) return;
    this._advanceLeg('gate-handoff');
  },

  _retireArrivedGateWaypoint(sectorId) {
    const nav = this.state && this.state.nav;
    if (!nav) return false;
    const waypoint = nav.waypoint;
    const autopilot = nav.autopilot;

    // Called only on teleporting enters. Nav fixes are global_v1 coordinates, so they always
    // name a real place — but after the ship teleports, an armed fix aimed back at the departed
    // region is no longer the player's intent: whether the ship arrived on the waypoint's own
    // gate or left some other way (a drive jump, a cross-sector recovery), the stale course
    // retires. The waypoint proves ownership of the arrival (targetSectorId); the autopilot is
    // released whenever it was still burning — missions can overwrite nav.waypoint mid-burn and
    // leave an unpaired autopilot aimed at the same departed region.
    const ownsArrival = !!(waypoint && waypoint.targetSectorId === sectorId);
    const ownsAutopilot = !!(waypoint && autopilot && sameXZ(autopilot.target, waypoint.pos));
    let retired = false;
    if (waypoint) {
      nav.waypoint = null;
      this._emit('nav:waypoint', null);
      retired = true;
    }
    if (autopilot && autopilot.active === true) {
      autopilot.active = false;
      autopilot.status = ownsArrival && ownsAutopilot ? 'arrived' : 'lost-target';
      autopilot.target = null;
      autopilot.targetEntityId = null;
      // The stamped bind retires with the id — a lingering stamp is inert only while every
      // reader gates on active, so drop it with the bind it proves (review).
      autopilot.stable = null;
      autopilot.label = '';
      autopilot.initialDistance = null;
      // stopAutopilot parity (flightV3): the brake latches and avoidance scratch are
      // latent-only while readers gate on active, but a stale set is a trap for a later
      // in-place re-arm — clear them the same way the flight owner does (review).
      autopilot.brakeSettled = false;
      autopilot.brakeHold = false;
      autopilot._avoidanceSide = 0;
      autopilot._avoidanceTargetEntityId = '';
      autopilot._avoidanceTargetX = null;
      autopilot._avoidanceTargetZ = null;
      if (this.state.input) {
        this.state.input.autopilot = false;
        if (this.state.input.actions) this.state.input.actions.brake = false;
      }
      this._emittingAutopilot = true;
      try {
        this._emit('nav:autopilot', autopilot);
      } finally {
        this._emittingAutopilot = false;
      }
      retired = true;
    }
    return retired;
  },

  _onCombatHit(payload) {
    const state = this.state;
    const nav = state && state.nav;
    const executor = nav && nav.executor;
    if (!executor || executor.engaged !== true) return;
    const playerId = state.playerId;
    if (playerId == null) return;
    const target = payload && (payload.targetId ?? payload.entityId ?? payload.id);
    if (target == null || String(target) !== String(playerId)) return;
    this.interrupt('combat');
    // A shield can absorb the whole hit: hullDamage stays 0, _onHullStrike never fires, and without
    // this line the route let go in silence — the pilot drifts dead in the lane with no idea why.
    this._emit('toast', { text: 'Under fire — the route let go · re-plot it on the chart (N)', kind: 'warn', ttl: 3.5 });
  },

  /** A hull breach lets go of an engaged route. A shield graze does not. */
  _onHullStrike(payload) {
    const hit = payload || {};
    if (!(Number(hit.hullDamage) > 0)) return;
    const state = this.state;
    if (!state || hit.targetId !== state.playerId) return;
    const executor = state.nav && state.nav.executor;
    if (!executor || executor.engaged !== true) return;
    this.interrupt('hull-strike');
    this._emit('toast', { text: 'Hull hit — the route let go · re-plot it on the chart (N)', kind: 'warn', ttl: 3.5 });
  },

  _onSaveLoaded() {
    const state = this.state;
    const nav = state && state.nav;
    const issue = restoredRouteIssue(
      nav,
      this._atlas,
      state && state.world && state.world.currentSectorId,
    );
    if (!issue) {
      this._publish();
      return;
    }

    const executor = nav && nav.executor;
    const currentLeg = executor && Array.isArray(executor.legs)
      ? executor.legs[executor.legIndex]
      : null;
    const routeWaypoint = !!(nav.waypoint && nav.waypoint.kind === 'route');
    const routeAutopilot = routeWaypoint || !!(
      nav.autopilot
      && nav.autopilot.active === true
      && currentLeg
      && sameXZ(nav.autopilot.target, currentLeg.target)
    );

    this._releaseTravelDrive('route-invalidated');
    if (routeAutopilot) this._disarmAutopilot('route-invalidated');
    if (nav.waypoint && nav.waypoint.kind === 'route') {
      nav.waypoint = null;
      this._emit('nav:waypoint', null);
    }
    nav.route = null;
    nav.autoTravel = false;
    nav.executor = null;

    this._emit('nav:routeInvalidated', {
      reason: issue.reason,
      detail: issue.detail,
      source: 'save:loaded',
    });
    this._emit('toast', {
      text: 'Saved route is no longer available. Plot a new course.',
      kind: 'warn',
      ttl: 5,
    });
    this._publish('invalidated', { reason: issue.reason, detail: issue.detail });
  },

  /** Leg complete: either advance to the next one (re-arming happens next tick, edge-triggered by the
   *  changed legIndex) or finish the itinerary. */
  _advanceLeg(reason) {
    const nav = this.state && this.state.nav;
    const executor = nav && nav.executor;
    if (!executor) return;
    const legs = Array.isArray(executor.legs) ? executor.legs : [];
    if (executor.legIndex >= legs.length - 1) {
      this._complete(reason);
      return;
    }
    executor.legIndex += 1;
    executor.armedLegIndex = null;
    executor.handoffRequestedLegIndex = null;
    executor.brakeMode = null;
    executor.handoffWU = null;
    this._setStatus(executor, ROUTE_EXECUTOR_STATUS.ACQUIRING);
    this._publish('leg-advanced', { reason });
  },

  /**
   * The gate handoff. The ship has flown to the gate; ask the world to make the transition through
   * the SAME public seam the chart's jump control uses (`world:requestJump` with `via:'gate'`), so
   * this is the shipped path rather than a second implementation — the follower still sequences and
   * delegates (ADR D6) and adds no traversal physics of its own.
   *
   * Edge-triggered per leg. `nav:autopilot` can report 'arrived' repeatedly while the ship loiters
   * in the arrival radius, and re-requesting a jump every one of those ticks would fight the jump
   * charge it just started. The latch clears on leg advance, on interrupt and on disengage, so a
   * resumed or replanned leg can always ask again.
   */
  _requestGateHandoff(executor, leg) {
    if (executor.handoffRequestedLegIndex === executor.legIndex) return;
    executor.handoffRequestedLegIndex = executor.legIndex;
    this._setStatus(executor, ROUTE_EXECUTOR_STATUS.TRANSITING);
    this._emit('world:requestJump', { targetSectorId: leg.toSectorId, via: leg.via || 'gate' });
    // The bus is synchronous. An immediate `jump:chargeAbort` may already have interrupted and
    // cleared the latch by the time requestJump returns; do not publish a contradictory pending
    // handoff after that terminal-for-now transition.
    if (executor.engaged === true
        && executor.handoffRequestedLegIndex === executor.legIndex) {
      this._publish('gate-handoff-requested', { toSectorId: leg.toSectorId });
    }
  },

  _complete(reason = 'arrived') {
    const nav = this.state && this.state.nav;
    const executor = nav && nav.executor;
    if (!executor) return;
    executor.engaged = false;
    executor.status = ROUTE_EXECUTOR_STATUS.ARRIVED;
    executor.armedLegIndex = null;
    executor.handoffRequestedLegIndex = null;
    executor.interruptReason = null;
    this._releaseTravelDrive('arrived');
    this._disarmAutopilot('arrived');
    nav.route = null;
    nav.autoTravel = false;
    this._publish('arrived', { reason });
  },

  _setStatus(executor, status) {
    if (executor.status === status) return;
    executor.status = status;
    this._publish(status);
  },

  _publish(transition = null, extra = null) {
    const nav = this.state && this.state.nav;
    const summary = summarizeExecutor(nav && nav.executor);
    this._emit('nav:routeExecutor', extra ? { ...summary, transition, ...extra } : { ...summary, transition });
  },

  _emit(event, payload) {
    const bus = this.bus;
    if (bus && typeof bus.emit === 'function') bus.emit(event, payload);
  },
};

export default routeFollower;
