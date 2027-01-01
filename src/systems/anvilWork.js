import { takeAnvilSpillReturnQuote, bindAnvilSpillReturnQuote, bindAnvilSpillRendezvousQuote, startAnvilSpillRendezvous, advanceAnvilSpillRendezvous, cancelAnvilSpillRendezvous } from '../world/anvilSpillRecovery.js';
import { writePickupRemainder } from '../core/pickupAcceptance.js';
import { createCombatCatalog, ensureCombatant } from '../combat/runtime.js';
import { hasOrchardWorkDamage, orchardDamageUnavailable, orchardSavedDriveOffline } from '../combat/orchardWorkDamage.js';
let orchardCombatCatalog;
import { orchardWorkerWeather } from '../world/anvilOrchardWorkWeather.js';
import { validateOrchardTowQuote, ORCHARD_TOW_HOLDER } from '../world/anvilOrchardTowAssist.js';
// Stormshift's first normal shift, mixed into the existing traffic owner. The itinerary and
// cargoManifest are existing world-record fields. No private inventory or offscreen production.
// Mule gameplay stats remain canonical; original worker roles select their authored bodies.
// The receiver's fixed cradle uses the same physicsBody/revision seam as the collector.
import { ensurePhysicsBodySpec, substanceFor } from '../core/physicsAuthority.js';
import { occupantGenerationOf } from '../core/entity.js';
import { STORMSHIFT_COLLECTOR_COLLISION } from '../data/stormshiftCollectorCollision.js';
import { STORMSHIFT_RECEIVER_COLLISION } from '../data/stormshiftReceiverCollision.js';
import { PLANET_SITE } from '../data/planets.js';
import { makeShipEntitySpec } from './shipSpec.js';
import { physicalObstacleRadius, queryNearbyPhysicalObstacles } from '../core/physicalObstacleQuery.js';
import { stableRecordId, RECORD_KIND } from '../world/worldRecords.js';
import { entityNeedsPhysics } from '../world/activityAdmission.js';
import { entityIndexReady } from '../core/entityIndexRead.js';
import { indexedWorldRecordEntity, indexedShipLikeScan } from '../world/livingWorldViews.js';
import { resolvePropulsionProfile } from '../core/flight/propulsionCatalog.js';
import { resolveCollisionProxyManifest, resolveCorridorAxisWorld, proxyScaleFor, proxyOuterRadiusWu, hullEnvelopeWu } from '../data/collisionProxyManifests.js';
import { finite } from '../core/math.js';
// Match Flight V3's authored docking orbit, without importing its runtime owner
// into contact-hail data (which would cycle back through scanner). Parity is tested.
const BUYER_ORBIT_RADIUS_MULT = 1.3;

export const ANVIL_WORK = Object.freeze({ kind: 'anvil_work', capacity: 12, receiverCapacity: 48,
  serviceEntryHull: 0.5, serviceReleaseHull: 0.75, radius: 980, berthRadius: 2800, speed: 70, transferRange: 72, transferSpeed: 8, buyerId: 'station_tethys' });
const KIND = ANVIL_WORK.kind;
const live = (state, e) => !!e && e.alive !== false && e.hull > 0 && state.entities.get(e.id) === e;
const itinerary = (e) => e?.data?.itinerary;
const used = (e) => Math.max(0, finite(e?.data?.cargoManifest?.totalQty));
const finitePose = e => [e?.pos?.x, e?.pos?.z, e?.vel?.x, e?.vel?.z].every(Number.isFinite);
function workerDriveReady(state, e) {
  const combat = state.combat?.entities?.[String(e.id)];
  const drive = combat?.subsystems?.subsystem_drive;
  return !orchardDamageUnavailable(state, e) && (combat || !orchardSavedDriveOffline(state, e)) && combat?.capabilities?.drive !== false && drive?.effectiveDisabled !== true && drive?.destroyed !== true;
}


export function anvilWorkerRecordId(state, role = 'collector') {
  return stableRecordId(state.meta?.seed || 1, PLANET_SITE.sectorId, RECORD_KIND.CONVOY, `anvil:shift:${role}`);
}
function validManifest(m, capacity) {
  if (!m || !Number.isSafeInteger(m.totalQty) || m.totalQty < 0 || m.totalQty > capacity
    || !Array.isArray(m.lines)) return false;
  let total = 0;
  for (const line of m.lines) {
    if (!line || typeof line !== 'object' || Array.isArray(line)
      || line.commodityId !== PLANET_SITE.harvest.commodityShallow
      || !Number.isSafeInteger(line.qty) || line.qty <= 0) return false;
    total += line.qty;
  }
  return total === m.totalQty;
}
function actor(owner, role) {
  const id = anvilWorkerRecordId(owner.state, role);
  // indexedWorldRecordEntity already falls back to the same population (entities map, then
  // entityList) with the identical predicate, so a second find here only duplicated the walk.
  const e = indexedWorldRecordEntity(owner.state, id);
  if (!live(owner.state, e) || e.data?.worldRecordId !== id || itinerary(e)?.kind !== KIND || itinerary(e)?.role !== role) return null;
  // Reject superseded objects and ambiguous same-record incarnations, rather than harvesting
  // into whichever duplicate happened to win the entity index.
  if (secondLiveWorldRecordCarrier(owner.state, id, e)) return null;
  return e;
}

// The work route requires the two original physical ships, not abstract transit.
// Reuse a uniquely shelved original from an earlier visit; never replace a record.
function restoreShelvedWorker(owner, role) {
  const state = owner.state, id = anvilWorkerRecordId(state, role);
  const rec = state.world?.records?.byId?.[id];
  if (state.mode !== 'flight' || state.world?.currentSectorId !== PLANET_SITE.sectorId
    || !rec || rec.recordId !== id || rec.kind !== RECORD_KIND.CONVOY || rec.alive === false
    || !(rec.hull > 0) || rec.playerOwned === true || rec.playerCreated === true
    || rec.itinerary?.kind !== KIND || rec.itinerary?.role !== role) return null;
  return owner._registry?.get?.('world')?.promoteFarActorByIdentity?.(
    { kind: 'worldRecord', worldRecordId: id }, { type: 'ship', sectorId: PLANET_SITE.sectorId }) || null;
}

function setWorkLiveness(owner, entity, role) {
  if (!entity?.data) return;
  const route = itinerary(entity);
  const phases = role === 'collector'
    ? ['outbound', 'collect', 'clear_band', 'return', 'berthed']
    : ['receiving', 'delivery', 'return_berth'];
  const needed = owner.state.mode === 'flight' && owner.state.world?.currentSectorId === PLANET_SITE.sectorId
    && actor(owner, role) === entity && !entity.data.jobId && entity.data.playerOwned !== true
    && entity.data.playerCreated !== true && phases.includes(route?.phase) && workerDriveReady(owner.state, entity);
  if (needed) {
    if (entity.data.transitCritical !== true) {
      entity.data.transitCritical = true;
      entity.data.anvilWorkSetTransit = true;
    }
    entity.data.anvilWorkLiveness = true;
  } else if (!needed && entity.data.anvilWorkLiveness === true) {
    if (entity.data.anvilWorkSetTransit === true) delete entity.data.transitCritical;
    delete entity.data.anvilWorkLiveness;
    delete entity.data.anvilWorkSetTransit;
  }
}

// Read-only projection for the existing Hail/target surface, using the same actor
// identity and corridor decision as work. It grants no movement or cargo authority.
export function anvilCollectorWorkStatus(state, entity, { detail = false } = {}) {
  if (state?.mode !== 'flight' || state.world?.currentSectorId !== PLANET_SITE.sectorId
    || entity?.data?.worldRecordId !== anvilWorkerRecordId(state, 'collector')
    || actor({ state }, 'collector') !== entity || entity?.data?.jobId) return null;
  if (orchardDamageUnavailable(state, entity)) return 'STORMSHIFT · DAMAGE RECORD UNAVAILABLE · WORK HOLD';
  const route = itinerary(entity), center = route?.center;
  if (!center || ![center.x, center.z].every(Number.isFinite)) return null;
  if (route.serviceRequired === true || (entity.hull > 0 && entity.hull < entity.hullMax * ANVIL_WORK.serviceEntryHull)) {
    const receiver = actor({ state }, 'receiver');
    const retained = !receiver && retainedReceiver({ state });
    const away = (receiver && (!receiverAtHome(receiver) || receiver.data.jobId))
      || (retained && retained.itinerary.phase !== 'receiving');
    const held = route.phase === 'service_hold' || route.phase === 'berthed';
    const driveReady = workerDriveReady(state, entity);
    const hullPercent = Math.floor(100 * Math.max(0, Math.min(1, entity.hull / entity.hullMax)));
    const targetPercent = driveReady ? ANVIL_WORK.serviceReleaseHull * 100 : 100;
    const action = held
      ? `REPAIR HOLD · HULL ${hullPercent}% / ${targetPercent}%${driveReady ? '' : ' · DRIVE DISABLED'} · KEEP LINE TAUT`
      : 'INJURED · RETURNING FOR REPAIR';
    const status = `STORMSHIFT ${action}${!receiver && !retained ? ' · TENDER UNAVAILABLE' : away ? ' · TENDER AWAY' : ''}`;
    // Action names, not hardware keys: bindings remain the input owner's authority.
    // Only the full Hail reply teaches the sequence; target/work labels stay compact.
    return detail && held ? `${status}. Aim at this collector and attach Massline. Brake to keep the line taut. If slack, hold Massline + Reel In gently. Release the hold to keep the line; tap Massline separately to cut.` : status;
  }
  if (route.phase === 'berthed') {
    const receiver = actor({ state }, 'receiver');
    const retained = !receiver && retainedReceiver({ state });
    if ((receiver && (!receiverAtHome(receiver) || receiver.data.jobId))
      || (retained && retained.itinerary.phase !== 'receiving'))
      return 'STORMSHIFT HOLD · RECEIVING TENDER AWAY';
  }
  if (route.phase === 'outbound') {
    const weather = orchardWorkerWeather(state, entity, { x: center.x + ANVIL_WORK.radius, z: center.z });
    if (weather?.crossing && !weather.exposed) {
      return weather.phase === 'forecast' ? 'STORMSHIFT HOLD · LOCAL GUST FORECAST'
        : 'STORMSHIFT HOLD · LOCAL GUST';
    }
    return 'STORMSHIFT · OUTBOUND TO SHALLOW HARVEST';
  }
  if (route.phase === 'clear_band') {
    const weather = orchardWorkerWeather(state, entity, entity.pos);
    if (weather?.exposed) return weather.phase === 'forecast'
      ? 'STORMSHIFT · CLEARING FORECAST GUST CORRIDOR' : 'STORMSHIFT · CLEARING GUST CORRIDOR';
    return 'STORMSHIFT · CLEARING BAND';
  }
  return ({ collect: 'STORMSHIFT · COLLECTING SHALLOW GAS',
    return: 'STORMSHIFT · RETURNING TO RECEIVING TENDER',
    berthed: 'STORMSHIFT · AT RECEIVING BERTH' })[route.phase] || null;
}

export function anvilReceiverWorkStatus(state, entity) {
  if (state?.mode !== 'flight' || state.world?.currentSectorId !== PLANET_SITE.sectorId
    || entity?.data?.worldRecordId !== anvilWorkerRecordId(state, 'receiver')
    || actor({ state }, 'receiver') !== entity || entity.data.jobId) return null;
  if (orchardDamageUnavailable(state, entity)) return 'STORMSHIFT · DAMAGE RECORD UNAVAILABLE · WORK HOLD';
  if (!workerDriveReady(state, entity)) {
    const hullPercent = Math.floor(100 * Math.max(0, Math.min(1, entity.hull / entity.hullMax)));
    return `STORMSHIFT · DRIVE OFFLINE · ${used(entity)} GAS HELD · HULL ${hullPercent}% / 100% · REPAIR LINE TAUT`;
  }
  if (itinerary(entity)?.phase === 'return_berth' && itinerary(entity).interruption === 'empty_load')
    return 'STORMSHIFT · EMPTY HOLD · RETURNING TO COLLECTOR BERTH';
  return ({ receiving: 'STORMSHIFT · RECEIVING SHALLOW GAS',
    delivery: 'STORMSHIFT · GAS ABOARD · TETHYS TRADE HUB',
    return_berth: 'STORMSHIFT · RETURNING TO COLLECTOR BERTH' })[itinerary(entity)?.phase] || null;
}
function homeBerth(route) {
  const c = route?.center;
  return c && Number.isFinite(c.x) && Number.isFinite(c.z)
    ? { x: c.x + ANVIL_WORK.berthRadius, z: c.z } : null;
}
function receiverAtHome(receiver) {
  const home = homeBerth(itinerary(receiver));
  return !!home && itinerary(receiver).phase === 'receiving'
    && Math.hypot(receiver.pos.x - home.x, receiver.pos.z - home.z) <= ANVIL_WORK.transferRange;
}
// The inner service point keeps the next inward departure away from the tender.
// Outer-side arrivals first clear a lateral lane; never cut a chord through its hull.
export function anvilServicePoint(receiver) {
  const center = itinerary(receiver)?.center;
  if (!center || !finitePose(receiver)) return null;
  const dx = receiver.pos.x - center.x, dz = receiver.pos.z - center.z;
  const length = Math.hypot(dx, dz);
  if (!(length > 0)) return null;
  return { x: receiver.pos.x - dx / length * 60, z: receiver.pos.z - dz / length * 60 };
}
function serviceReady(e, receiver) {
  const point = anvilServicePoint(receiver);
  return !!point && finitePose(e)
    && Math.hypot(e.pos.x - point.x, e.pos.z - point.z) <= 12
    && Math.hypot(e.vel.x - receiver.vel.x, e.vel.z - receiver.vel.z) <= ANVIL_WORK.transferSpeed;
}
function steerService(owner, e, receiver) {
  const point = anvilServicePoint(receiver);
  if (!point || !finitePose(e)) { hold(e); return; }
  const ux = (receiver.pos.x - point.x) / 60, uz = (receiver.pos.z - point.z) / 60;
  const dx = e.pos.x - receiver.pos.x, dz = e.pos.z - receiver.pos.z;
  const outward = dx * ux + dz * uz, side = -dx * uz + dz * ux;
  let target = point;
  if (outward > -48) {
    const lateral = (side < 0 ? -1 : 1) * 160;
    // Preserve the current radial coordinate while clearing sideways, including
    // partially inward old saves. Forcing it outward would cross the tender.
    const radial = Math.abs(side) < 120 ? outward : -60;
    target = { x: receiver.pos.x + ux * radial - uz * lateral,
      z: receiver.pos.z + uz * radial + ux * lateral };
  }
  steer(owner, e, target, 12, 20);
}
// Use the buyer's existing authored exterior corridor mouth, not a centre-radius
// approach that crosses its station billboard. A physically settled ingress uses
// the existing orbit radius before the clear chord to that authored mouth.
export function anvilBuyerApproach(receiver, station) {
  const center = itinerary(receiver)?.center;
  const proxy = resolveCollisionProxyManifest(station);
  if (!center || !station?.pos || !proxy?.docking) return null;
  const axis = resolveCorridorAxisWorld(station, proxy);
  const radius = proxy.docking.corridor.mouthRadius * proxyScaleFor(station, proxy);
  const target = { x: station.pos.x + axis.x * radius, z: station.pos.z + axis.z * radius };
  return Math.hypot(target.x - center.x, target.z - center.z) > PLANET_SITE.bands.influence ? target : null;
}
export function anvilBuyerIngress(receiver, station) {
  const proxy = resolveCollisionProxyManifest(station);
  if (!proxy?.docking) return null;
  const axis = resolveCorridorAxisWorld(station, proxy), center = itinerary(receiver)?.center;
  if (!center) return null;
  let nx = -axis.z, nz = axis.x;
  if (nx * (station.pos.x - center.x) + nz * (station.pos.z - center.z) < 0) { nx = -nx; nz = -nz; }
  const radius = proxy.docking.corridor.mouthRadius * proxyScaleFor(station, proxy) * BUYER_ORBIT_RADIUS_MULT;
  return { x: station.pos.x + nx * radius, z: station.pos.z + nz * radius };
}
function inBuyerForecourt(receiver, station) {
  const route = itinerary(receiver);
  // Only a reached service chord (or an old accepted-return record without that
  // marker) can require reversing it. Proximity alone is not route authority.
  if (route?.buyerIngressReached !== true
    && !(route?.buyerIngressReached == null && route?.deliveredQty > 0)) return false;
  const ingress = station && anvilBuyerIngress(receiver, station);
  // The existing corridor orbit plus the accepted mouth handoff's32 WU envelope.
  // This migrates only nearby old return saves; a far tender never flies back here.
  return !!ingress && Math.hypot(receiver.pos.x - station.pos.x, receiver.pos.z - station.pos.z)
    <= Math.hypot(ingress.x - station.pos.x, ingress.z - station.pos.z) + 32;
}
// Knocked tender returns through the cluttered yard on a short grid path, avoiding fixed solids and parked hulls.
const YARD_CELL_WU = 4;
function yardCourse(owner, e, target) {
  const state = owner.state, key = `${e.id}:${target.x.toFixed(1)}:${target.z.toFixed(1)}`;
  let plan = owner._anvilYardPlan;
  if (plan && plan.key === key && state.tick - plan.tick < 90 && plan.index < plan.points.length) return plan;
  const cell = Math.max(YARD_CELL_WU, Math.hypot(target.x - e.pos.x, target.z - e.pos.z) / 48), margin = 32;
  const minX = Math.floor((Math.min(e.pos.x, target.x) - margin) / cell) * cell;
  const minZ = Math.floor((Math.min(e.pos.z, target.z) - margin) / cell) * cell;
  const cols = Math.ceil((Math.max(e.pos.x, target.x) + margin - minX) / cell) + 1;
  const rows = Math.ceil((Math.max(e.pos.z, target.z) + margin - minZ) / cell) + 1;
  const mid = { x: (e.pos.x + target.x) / 2, z: (e.pos.z + target.z) / 2 };
  const look = Math.hypot(target.x - e.pos.x, target.z - e.pos.z) / 2 + margin + 100;
  const solids = [];
  for (const body of queryNearbyPhysicalObstacles(state, mid, look, [])) {
    if (!body?.pos || body === e || body.type === 'drone' || physicalObstacleRadius(body) == null) continue;
    const moving = Math.hypot(body.vel?.x || 0, body.vel?.z || 0);
    if (body.type !== 'ship' && moving >= 1) continue;
    solids.push({ x: body.pos.x, z: body.pos.z, r: (e.radius || 0) + hullEnvelopeWu(body) + 1 });
  }
  const at = (c, r) => r * cols + c, cx = c => minX + c * cell, cz = r => minZ + r * cell;
  const col = x => Math.max(0, Math.min(cols - 1, Math.round((x - minX) / cell)));
  const row = z => Math.max(0, Math.min(rows - 1, Math.round((z - minZ) / cell)));
  const sc = col(e.pos.x), sr = row(e.pos.z), gc = col(target.x), gr = row(target.z);
  const blocked = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = cx(c), z = cz(r);
    for (const s of solids) if (Math.hypot(s.x - x, s.z - z) < s.r) { blocked[at(c, r)] = 1; break; }
  }
  blocked[at(sc, sr)] = 0; blocked[at(gc, gr)] = 0;
  const start = at(sc, sr), goal = at(gc, gr), g = new Float64Array(cols * rows).fill(Infinity);
  const from = new Int32Array(cols * rows).fill(-1), closed = new Uint8Array(cols * rows);
  const open = [start]; g[start] = 0;
  const h = i => Math.hypot((i % cols) - gc, Math.floor(i / cols) - gr);
  let found = false;
  while (open.length) {
    let best = 0;
    for (let i = 1; i < open.length; i++) if (g[open[i]] + h(open[i]) < g[open[best]] + h(open[best])) best = i;
    const cur = open.splice(best, 1)[0];
    if (closed[cur]) continue;
    closed[cur] = 1;
    if (cur === goal) { found = true; break; }
    const c = cur % cols, r = Math.floor(cur / cols);
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (!dc && !dr) continue;
      const nc = c + dc, nr = r + dr;
      if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
      const ni = at(nc, nr);
      if (blocked[ni] || closed[ni]) continue;
      if (dc && dr && (blocked[at(c + dc, r)] || blocked[at(c, r + dr)])) continue;
      const step = dc && dr ? Math.SQRT2 : 1, ng = g[cur] + step;
      if (ng >= g[ni]) continue;
      g[ni] = ng; from[ni] = cur; open.push(ni);
    }
  }
  const points = [];
  if (found) for (let i = goal; i !== start && i !== -1; i = from[i]) points.push({ x: cx(i % cols), z: cz(Math.floor(i / cols)) });
  points.reverse();
  if (!points.length || Math.hypot(points.at(-1).x - target.x, points.at(-1).z - target.z) > 0.1) points.push({ x: target.x, z: target.z });
  else points[points.length - 1] = { x: target.x, z: target.z };
  plan = owner._anvilYardPlan = { key, tick: state.tick, points, index: 0 };
  return plan;
}

function steerOutsideBand(owner, e, target, reach = 24, speed = ANVIL_WORK.speed, radius = ANVIL_WORK.berthRadius, terminalSpeed = speed) {
  const center = itinerary(e).center;
  const angle = Math.atan2(e.pos.z - center.z, e.pos.x - center.x);
  const targetAngle = Math.atan2(target.z - center.z, target.x - center.x);
  const delta = Math.atan2(Math.sin(targetAngle - angle), Math.cos(targetAngle - angle));
  // Follow a broad outer arc whenever a direct route would cross the occupied bands.
  // Both directions use ordinary Flight V3 and the same planetary fields as the player.
  if (Math.abs(delta) > 0.35) {
    const next = angle + Math.sign(delta) * 0.22;
    steer(owner, e, { x: center.x + Math.cos(next) * radius,
      z: center.z + Math.sin(next) * radius }, 0, speed);
    return false;
  }
  const plan = yardCourse(owner, e, target);
  const last = plan.index === plan.points.length - 1, wp = plan.points[plan.index];
  if (!last && Math.hypot(e.pos.x - wp.x, e.pos.z - wp.z) <= 6) plan.index++;
  const next = plan.points[plan.index], final = plan.index === plan.points.length - 1;
  return steer(owner, e, next, final ? reach : 2, terminalSpeed, true) && final;
}

function retainedReceiver(owner) {
  const state = owner.state, id = anvilWorkerRecordId(state, 'receiver');
  // Residency may shelf a healthy tender while the collector is still local. Its retained
  // record preserves cargo and availability only; custody still requires the live actor.
  const resident = indexedWorldRecordEntity(state, id);
  if (resident && resident.alive !== false && state.entities.get(resident.id) === resident) return null;
  const rec = state.world?.records?.byId?.[id];
  if (!rec || rec.recordId !== id || rec.kind !== RECORD_KIND.CONVOY
    || rec.sectorId !== PLANET_SITE.sectorId || rec.shipDefId !== 'ship_mule'
    || rec.alive !== true || !(rec.hull > 0) || rec.jobId
    || rec.itinerary?.kind !== KIND || rec.itinerary.role !== 'receiver'
    || !Number.isFinite(rec.pos?.x) || !Number.isFinite(rec.pos?.z)
    || !validManifest(rec.cargoManifest, ANVIL_WORK.receiverCapacity)) return null;
  return rec;
}

/**
 * True when another LIVE entity besides `except` carries the same worldRecordId — the
 * ambiguity verdict actor() rejects on. The entity index's `byWorldRecordIdCount`
 * (coreSystem append/remove bookkeeping) answers "no second carrier" in O(1): every
 * stamp site registers, so count <= 1 proves uniqueness the same way mining's
 * claim-jump resolution reads it. Count > 1 still walks the full list — the walk is
 * live-only and a soft-dead carrier (alive=false before index removal) keeps its
 * count slot, so the old verdict must stay exact exactly when the count is stale.
 * No ready index/count map: the walk is the authority, as before.
 */
export function secondLiveWorldRecordCarrier(state, worldRecordId, exceptEntity) {
  if (worldRecordId == null) return false;
  const list = state && state.entityList;
  if (!Array.isArray(list)) return false;
  const index = state.entityIndex;
  const counted = entityIndexReady(state)
    && index.byWorldRecordIdCount instanceof Map
    ? (index.byWorldRecordIdCount.get(worldRecordId) || 0)
    : null;
  if (counted != null && counted <= 1) return false;
  for (let i = 0; i < list.length; i++) {
    const other = list[i];
    if (other === exceptEntity || other?.alive === false) continue;
    if (other?.data?.worldRecordId === worldRecordId) return true;
  }
  return false;
}
function bindCollectorCollision(e) {
  if (e.physicsBody?.collisionProxyManifest?.id === STORMSHIFT_COLLECTOR_COLLISION.id) return;
  const body = ensurePhysicsBodySpec(e);
  e.physicsBody = { ...body, collisionProxyManifest: STORMSHIFT_COLLECTOR_COLLISION,
    revision: Math.max(0, finite(e.physicsBody?.revision)) + 1 };
}
function bindReceiverCollision(e) {
  if (e.physicsBody?.collisionProxyManifest?.id === STORMSHIFT_RECEIVER_COLLISION.id) return;
  const body = ensurePhysicsBodySpec(e);
  e.physicsBody = { ...body, collisionProxyManifest: STORMSHIFT_RECEIVER_COLLISION,
    revision: Math.max(0, finite(e.physicsBody?.revision)) + 1 };
}
function persist(owner, e) { owner._registry?.get?.('world')?.upsertWorldRecord?.(e); }
function recFor(owner, e) { return owner.state.traffic?.freighters?.find(r => r.id === e.id) || null; }
function bindWorkerIdentity(owner, e, role) {
  if (!e || actor(owner, role) !== e) return;
  setWorkLiveness(owner, e, role);
  // World residency keeps the stable actor and itinerary, but its compact data need
  // not retain presentation names or the newly adopted traffic row's stable key.
  // Rebind this original authored identity before existing violence/spill readers run.
  const name = role === 'collector' ? 'Stormshift Collector' : 'Stormshift Receiving Tender';
  e.data.name = name; e.data.named = true; e.data.trafficLabel = name;
  if (role === 'receiver') {
    e.data.trafficRole = 'stormshift_receiver';
    e.data.role = 'stormshift_receiver';
    bindReceiverCollision(e);
  }
  const rec = recFor(owner, e);
  if (rec) {
    rec.worldRecordId = e.data.worldRecordId;
    if (role === 'receiver') rec.role = 'stormshift_receiver';
  }
}
function hold(e) {
  e.data.intent = { moveX: 0, moveZ: 0, boost: false, fire: false, fireGroup: null,
    aimAngle: finite(e.rot), brake: true };
}
// Civilian work owns its intent instead of the combat maneuver planner. Yield to a
// physically converging ship, regardless of faction/target, using current motion.
// This is a bounded braking decision, not collision immunity or a route planner.
function trafficHullEnvelope(e) {
  const proxy = resolveCollisionProxyManifest(e);
  return Math.max(hullEnvelopeWu(e), proxy ? proxyOuterRadiusWu(proxy, e) : 0);
}
// A radial exit near the receiving bearing must finish before the tender, not
// at its occupied 2800-WU center. The existing service approach takes over from
// this inner forecourt; far-side exits still use the ordinary outer return arc.
export function anvilBandExitTarget(worker, state = null, native = null) {
  const route = itinerary(worker), center = route?.center, home = homeBerth(route);
  if (!home || !finitePose(worker)) return null;
  const angle = Math.atan2(worker.pos.z - center.z, worker.pos.x - center.x);
  const homeAngle = Math.atan2(home.z - center.z, home.x - center.x);
  const delta = Math.atan2(Math.sin(angle - homeAngle), Math.cos(angle - homeAngle));
  const radius = ANVIL_WORK.berthRadius - (Math.abs(delta) <= 0.35 ? 160 : 0);
  const target = { x: center.x + Math.cos(angle) * radius, z: center.z + Math.sin(angle) * radius };
  if (state) {
    const dx = target.x - worker.pos.x, dz = target.z - worker.pos.z;
    const length2 = dx * dx + dz * dz;
    for (const obstacle of anvilFixedClearances(state, worker, native)) {
      const x = center.x + obstacle.x, z = center.z + obstacle.z;
      const awayX = worker.pos.x - x, awayZ = worker.pos.z - z;
      // Tracking room may overlap at the start of an otherwise clear weather
      // escape. Keep that radial bearing only when both the whole straight
      // segment and current motion separate from the solid, with hull margin.
      if (Math.hypot(awayX, awayZ) >= obstacle.hullClearance
        && awayX * dx + awayZ * dz >= 0
        && awayX * worker.vel.x + awayZ * worker.vel.z >= 0) continue;
      const t = length2 > 0 ? Math.max(0, Math.min(1,
        ((x - worker.pos.x) * dx + (z - worker.pos.z) * dz) / length2)) : 0;
      if (Math.hypot(worker.pos.x + t * dx - x, worker.pos.z + t * dz - z) >= obstacle.clearance) continue;
      // Stay on this side of the landmark and travel clockwise until a radial
      // exit is clear. Do not push the exit target beyond a solid and fly through it.
      const currentRadius = Math.max(ANVIL_WORK.radius,
        Math.hypot(worker.pos.x - center.x, worker.pos.z - center.z));
      return anvilArcTarget(state, worker, angle - 0.22, currentRadius, native);
    }
  }
  return target;
}

// Follow the shallow lane clockwise, detouring outward around fixed authored solids.
// Off-band travel earns no gas: planetRuntime remains the sole eligibility/heat owner.
// The envelope includes turning/tracking room, not collision immunity. Max blending
// handles overlapping obstacles without adding their heights or reversing direction.
// Shared fixed-solid envelope for both the shallow collection lane and outer
// return lane. A station does not stop being an obstacle after cargo is collected.
function* anvilFixedClearances(state, worker, native) {
  const center = itinerary(worker)?.center;
  const speed = Math.max(ANVIL_WORK.speed, Math.hypot(worker.vel.x, worker.vel.z));
  const reverse = Math.max(1, finite(resolvePropulsionProfile(worker, state).reverseAccel));
  const tracking = speed * 0.75 + speed * speed / (2 * reverse);
  const ownRadius = trafficHullEnvelope(worker);
  for (const other of state.entityList || []) {
    if (other === worker || other.alive === false || other.collides === false
      || !Number.isFinite(other.pos?.x) || !Number.isFinite(other.pos?.z)) continue;
    const substance = substanceFor(other);
    if (substance.dynamic || substance.sensor || other.physicsBody?.material === 'massline_sensor') continue;
    const proxy = resolveCollisionProxyManifest(other);
    const outer = proxy ? proxyOuterRadiusWu(proxy, other) : hullEnvelopeWu(other);
    if (!(outer > 0)) continue;
    const rec = native?.records?.get(other.id);
    const admitted = rec?.entity === other && rec.body
      && typeof rec.body.isDynamic === 'function' && typeof rec.body.translation === 'function'
      && rec.body.isEnabled?.() !== false && rec.body.isValid?.() !== false;
    // The admitted native owner wins over stale render/entity pose. Cold fixed
    // landmarks retain the same authored proxy before native residency wakes them.
    if (admitted && rec.body.isDynamic()) continue;
    const nativePose = admitted ? rec.body.translation() : null;
    const useNativePose = Number.isFinite(nativePose?.x) && Number.isFinite(nativePose?.z);
    const p = useNativePose ? nativePose : other.pos;
    const origin = useNativePose ? native.getFrameOrigin?.() || native._frameOrigin : null;
    const x = p.x + finite(origin?.x) - center.x;
    const z = p.z + finite(origin?.z) - center.z;
    yield { x, z, hullClearance: outer + ownRadius + 12, clearance: outer + ownRadius + tracking };
  }
}

export function anvilArcTarget(state, worker, angle, laneRadius, native = null) {
  const center = itinerary(worker)?.center;
  if (!finitePose(worker) || !Number.isFinite(center?.x) || !Number.isFinite(center?.z)
    || !Number.isFinite(angle) || !Number.isFinite(laneRadius) || !(laneRadius > 0)) return null;
  const currentRadius = Math.hypot(worker.pos.x - center.x, worker.pos.z - center.z);
  const obstacles = [...anvilFixedClearances(state, worker, native)];
  const currentAngle = Math.atan2(worker.pos.z - center.z, worker.pos.x - center.x);
  const advance = Math.atan2(Math.sin(angle - currentAngle), Math.cos(angle - currentAngle));
  // Keep the same direction, but shorten the angular lookahead when an already
  // detoured worker's chord would cut a nearby solid. No feasible local chord:
  // let the caller brake, retaining its actor and cargo, rather than force passage.
  for (const fraction of [1, 0.5, 0.25, 0.125, 0]) {
    const nextAngle = currentAngle + advance * fraction;
    let radius = laneRadius;
    // An outward detour can enter a second landmark's radial band. Close that
    // bounded set before steering. Each pass can add only one of these envelopes.
    for (let pass = 0; pass < obstacles.length; pass++) {
      const previous = radius;
      for (const { x, z, clearance } of obstacles) {
        const distance = Math.hypot(x, z);
        if (distance < Math.min(laneRadius, currentRadius) - clearance
          || distance > Math.max(radius, currentRadius) + clearance) continue;
        const width = Math.min(Math.PI, 0.55 + Math.asin(Math.min(1, clearance / Math.max(1, distance))));
        const delta = Math.abs(Math.atan2(Math.sin(nextAngle - Math.atan2(z, x)), Math.cos(nextAngle - Math.atan2(z, x))));
        if (delta >= width) continue;
        const rise = Math.max(0, distance + clearance - laneRadius);
        radius = Math.max(radius, laneRadius + rise * Math.cos(delta / width * Math.PI / 2) ** 2);
      }
      if (radius === previous) break;
    }
    const target = { x: center.x + Math.cos(nextAngle) * radius, z: center.z + Math.sin(nextAngle) * radius };
    const dx = target.x - worker.pos.x, dz = target.z - worker.pos.z, length2 = dx * dx + dz * dz;
    const blocked = obstacles.some(({ x, z, hullClearance }) => {
      const ox = center.x + x - worker.pos.x, oz = center.z + z - worker.pos.z;
      const t = length2 > 0 ? Math.max(0, Math.min(1, (ox * dx + oz * dz) / length2)) : 0;
      return Math.hypot(t * dx - ox, t * dz - oz) < hullClearance;
    });
    if (!blocked) return target;
  }
  return null;
}

// The empty tender's way back to its berth. Nereid's gate stands on the 2800 orbit it follows, so it goes round
// that outside, as the loaded collector does. No open way: null, and it waits.
export function anvilTenderReturnTarget(state, tender, native = null) {
  const center = itinerary(tender)?.center, home = homeBerth(itinerary(tender));
  if (!home || !finitePose(tender)) return null;
  const angle = Math.atan2(tender.pos.z - center.z, tender.pos.x - center.x);
  return Math.abs(angle) <= 0.35 ? home
    : anvilArcTarget(state, tender, angle - Math.sign(angle) * 0.22, ANVIL_WORK.berthRadius, native);
}

export function anvilCollectionTarget(state, worker, native = null) {
  const center = itinerary(worker)?.center;
  if (!finitePose(worker) || !Number.isFinite(center?.x) || !Number.isFinite(center?.z)) return null;
  const angle = Math.atan2(worker.pos.z - center.z, worker.pos.x - center.x) - 0.22;
  // Preserve the already-qualified shallow work circuit. Return-only chord
  // shortening must not reinterpret a constructed collection start inside a rim.
  let radius = ANVIL_WORK.radius;
  for (const { x, z, clearance } of anvilFixedClearances(state, worker, native)) {
    const distance = Math.hypot(x, z);
    if (Math.abs(distance - ANVIL_WORK.radius) > clearance) continue;
    const width = Math.min(Math.PI, 0.55 + Math.asin(Math.min(1, clearance / Math.max(1, distance))));
    const delta = Math.abs(Math.atan2(Math.sin(angle - Math.atan2(z, x)), Math.cos(angle - Math.atan2(z, x))));
    if (delta >= width) continue;
    const rise = Math.max(0, distance + clearance - ANVIL_WORK.radius);
    radius = Math.max(radius, ANVIL_WORK.radius + rise * Math.cos(delta / width * Math.PI / 2) ** 2);
  }
  // The planet pulls it under the lane, so aim as far above the lane as it has sunk below.
  radius += Math.max(0, radius - Math.hypot(worker.pos.x - center.x, worker.pos.z - center.z));
  return { x: center.x + Math.cos(angle) * radius, z: center.z + Math.sin(angle) * radius };
}

export function anvilTrafficYield(state, worker) {
  if (!finitePose(worker)) return null;
  const ownRadius = trafficHullEnvelope(worker);
  const propulsion = resolvePropulsionProfile(worker, state);
  const horizon = Math.min(4, 0.75 + Math.hypot(worker.vel.x, worker.vel.z)
    / Math.max(1, finite(propulsion.reverseAccel)));
  let nearest = null;
  for (const other of indexedShipLikeScan(state)) {
    if (other === worker || other.type !== 'ship' || !live(state, other)
      || other.collides === false || !finitePose(other)) continue;
    if (!entityNeedsPhysics(other)) continue; // asleep off screen: no body to hit, and it held the lane for as long as it slept
    const dx = other.pos.x - worker.pos.x, dz = other.pos.z - worker.pos.z;
    const vx = other.vel.x - worker.vel.x, vz = other.vel.z - worker.vel.z;
    const closing = dx * vx + dz * vz, speed2 = vx * vx + vz * vz;
    if (closing >= 0 || speed2 < 0.01) continue; // separating/parallel ships do not hold the lane
    const t = -closing / speed2;
    const clearance = ownRadius + trafficHullEnvelope(other) + 12;
    const miss2 = (dx + vx * t) ** 2 + (dz + vz * t) ** 2;
    if (miss2 >= clearance * clearance) continue;
    // First envelope entry, not just closest approach: a long hull may arrive
    // during stopping while its center's closest approach is still further away.
    const entry = Math.max(0, t - Math.sqrt((clearance * clearance - miss2) / speed2));
    if (entry > horizon) continue;
    if (!nearest || entry < nearest.timeToEntry) nearest = { targetId: other.id,
      timeToEntry: entry, timeToClosest: t, clearance };
  }
  return nearest;
}
function counterFieldThrottle(owner, e, p) {
  const accel = owner._registry?.get?.('fields')?.readAcceptedFieldAcceleration?.(e,
    owner._anvilFieldAccel ||= { ax: 0, az: 0 });
  if (!accel) return 0;
  const rot = finite(e.rot);
  return Math.max(0, -accel.ax * Math.cos(rot) - accel.az * Math.sin(rot))
    / Math.max(1, finite(p.mainAccel));
}
// Uses Flight V3's civilian intent, never writes velocity/position. Arrive is speed-limited
// with the same braking-distance contract as the existing Helios ore-carrier approach.
function steer(owner, e, target, reach = 24, speed = ANVIL_WORK.speed, checkedBuyerDetour = false) {
  if (!checkedBuyerDetour && anvilTrafficYield(owner.state, e)) { hold(e); return false; }
  const dx = target.x - e.pos.x, dz = target.z - e.pos.z;
  const distance = Math.hypot(dx, dz), aim = Math.atan2(dz, dx);
  const p = resolvePropulsionProfile(e, owner.state);
  const accel = Math.max(1, p.reverseAccel || 0, (p.mainAccel || 0) * 0.72);
  const closing = Math.max(0, (finite(e.vel?.x) * dx + finite(e.vel?.z) * dz) / Math.max(1, distance));
  const desired = Math.min(speed, Math.max(0, distance - reach) * 0.4,
    Math.sqrt(2 * accel * Math.max(0, distance - reach)));
  const brake = distance <= reach || Math.cos(aim - finite(e.rot)) < 0.85
    || Math.hypot(finite(e.vel?.x), finite(e.vel?.z)) > desired + 3
    || closing * closing / (2 * accel) >= distance - reach;
  const governedSpeed = Math.max(1, p.combatSpeed || e.maxSpeed || 100);
  // A speed fraction also limits main-thruster force. Counter the last accepted opposing
  // field force, retaining the authored speed and brakes; fields owns upcoming admission.
  e.data.intent = { moveX: 0, moveZ: brake ? 0 : Math.min(1,
    Math.max((p.assist?.deadInput || 0.025) + 0.001, desired / governedSpeed)
      + counterFieldThrottle(owner, e, p)),
  boost: false, fire: false, fireGroup: null, aimAngle: aim, brake };
  return distance <= reach;
}

// Sweep the fitted-hull envelope against real native solids and their current
// velocities. Missing native admission or an unusually dense query fails closed.
function buyerChordClear(owner, e, from, to, seconds = null) {
  const native = owner._registry?.get?.('physics')?._sg02;
  const own = native?.records?.get(e.id), origin = native?._frameOrigin;
  if (!own || own.entity !== e || !origin || !native.RAPIER?.Ball) return false;
  const dx = to.x - from.x, dz = to.z - from.z, length = Math.hypot(dx, dz);
  if (!(length > 0) && seconds == null) return true;
  const duration = seconds ?? Math.max(0.1, length / 15), velocity = { x: dx / duration, y: 0, z: dz / duration };
  const point = { x: from.x - origin.x, y: 0, z: from.z - origin.z };
  const shape = new native.RAPIER.Ball(trafficHullEnvelope(e));
  let checked = 0;
  for (const rec of native.records.values()) {
    if (rec === own || !rec.body || rec.entity?.alive === false) continue;
    const at = rec.body.translation(), v = rec.body.isFixed() ? { x: 0, y: 0, z: 0 } : rec.body.linvel();
    const other = rec.entity, radius = Math.max(0, trafficHullEnvelope(other));
    if (Math.hypot(at.x - point.x, at.z - point.z) > length + radius + trafficHullEnvelope(e)
      + Math.hypot(v.x, v.z) * duration + 16) continue;
    for (const co of rec.colliders) {
      if (co.isSensor()) continue;
      if (++checked > 512) return false;
      if (co.castShape(v, shape, point, { x: 0, y: 0, z: 0, w: 1 }, velocity, 2, duration, true)) return false;
    }
  }
  return true;
}

// A slow ship on the narrow buyer chord can otherwise hold both pilots in a
// brake/creep loop. The waypoint is transient: a restored actor must re-solve
// against the new native world rather than trusting saved coordinates.
function steerBuyerChord(owner, e, target, reach, speed) {
  let plan = owner._anvilBuyerDetour;
  if (plan && (plan.entity !== e || plan.route !== itinerary(e)
    || plan.target.x !== target.x || plan.target.z !== target.z)) plan = owner._anvilBuyerDetour = null;
  if (plan && Math.hypot(e.pos.x - plan.point.x, e.pos.z - plan.point.z) <= 10) {
    if (plan.next) {
      if (!buyerChordClear(owner, e, e.pos, plan.next) || !buyerChordClear(owner, e, plan.next, target)) {
        owner._anvilBuyerDetour = null; hold(e); return false;
      }
      plan.point = plan.next; plan.next = null;
    } else {
      if (!buyerChordClear(owner, e, e.pos, target)) { hold(e); return false; }
      owner._anvilBuyerDetour = plan = null;
    }
  }
  if (!plan) {
    const conflict = anvilTrafficYield(owner.state, e);
    if (!conflict) return steer(owner, e, target, reach, speed);
    const now = Number.isFinite(owner.state?.tick) ? owner.state.tick : 0;
    const retry = owner._anvilBuyerRetry;
    if (retry?.entity === e && retry.route === itinerary(e) && now < retry.tick) { hold(e); return false; }
    const blocker = owner.state.entities?.get(conflict.targetId);
    if (!finitePose(blocker) || Math.hypot(blocker.vel.x, blocker.vel.z) > 3
      || Math.hypot(e.vel.x, e.vel.z) > 8) { hold(e); return false; }
    if (owner._registry?.get?.('physics')?._sg02?.records?.get(blocker.id)?.entity !== blocker) {
      hold(e); return false;
    }
    const dx = target.x - e.pos.x, dz = target.z - e.pos.z, distance = Math.hypot(dx, dz);
    if (!(distance > 0)) { hold(e); return false; }
    const ux = dx / distance, uz = dz / distance;
    candidates: for (const width of [55, 75, 110, 150]) for (const side of [-1, 1]) {
      const point = { x: e.pos.x - ux * 20 - uz * width * side,
        z: e.pos.z - uz * 20 + ux * width * side };
      const next = { x: blocker.pos.x + ux * 55 - uz * width * side,
        z: blocker.pos.z + uz * 55 + ux * width * side };
      if (!buyerChordClear(owner, e, e.pos, point) || !buyerChordClear(owner, e, point, next)
        || !buyerChordClear(owner, e, next, target)) continue;
      plan = owner._anvilBuyerDetour = { entity: e, route: itinerary(e), target: { ...target }, point, next };
      break candidates;
    }
    if (!plan) {
      owner._anvilBuyerRetry = { entity: e, route: itinerary(e), tick: now + 30 };
      hold(e); return false;
    }
  }
  // Recheck the actual next movement, including crossing ships, before every
  // command; a newly blocked chord brakes instead of bypassing collision.
  const coast = { x: e.pos.x + finite(e.vel?.x), z: e.pos.z + finite(e.vel?.z) };
  if (!buyerChordClear(owner, e, e.pos, plan.point) || !buyerChordClear(owner, e, e.pos, coast, 1)) {
    owner._anvilBuyerDetour = null; hold(e); return false;
  }
  steer(owner, e, plan.point, 10, Math.min(15, speed), true);
  return false;
}
function manifest(owner, e, qty, prior = null) {
  const next = owner._buildMinerManifest(e, itinerary(e).sequence, PLANET_SITE.harvest.commodityShallow, qty);
  next.lotId = prior?.lotId || `lot:${e.data.worldRecordId}:${itinerary(e).sequence}`;
  next.custody = { holderKind: 'traffic', holderId: e.data.worldRecordId, acquiredBy: 'planet:npcHarvest' };
  return next;
}

export const anvilTrafficMethods = {
  _recordAnvilSpill(receiver, pod, source, qty) {
    if (actor(this, 'receiver') !== receiver || itinerary(receiver).anvilSpillReturn
      || !validManifest(source, ANVIL_WORK.receiverCapacity) || !Number.isSafeInteger(qty) || qty <= 0 || qty > 12
      || used(receiver) !== source.totalQty - qty || pod?.data?.amount !== qty
      || pod.data.ownerRecordId !== receiver.data.worldRecordId || pod.data.manifestId !== source.manifestId) return false;
    const receipt = { version: 1, id: `anvil-spill:${receiver.data.worldRecordId}:${source.manifestId}`,
      ownerRecordId: receiver.data.worldRecordId, manifestId: source.manifestId, initialQty: qty, returnedQty: 0 };
    itinerary(receiver).anvilSpillReturn = receipt;
    pod.data.anvilSpillReturn = { id: receipt.id, ownerRecordId: receipt.ownerRecordId, manifestId: receipt.manifestId };
    try { persist(this, receiver); } catch { /* original spill already debited and stamped */ }
    return true;
  },

  bindAnvilSpillReturnQuote(receiver, quote) {
    return actor(this,'receiver') === receiver && bindAnvilSpillReturnQuote(this.state,receiver,quote,this._registry?.get?.('physics'));
  },

  bindAnvilSpillRendezvousQuote(receiver, quote) {
    return actor(this,'receiver')===receiver && workerDriveReady(this.state,receiver)
      && bindAnvilSpillRendezvousQuote(this.state,receiver,quote,this._registry?.get?.('physics'));
  },
  requestAnvilSpillRendezvous(receiver, quote) {
    if(actor(this,'receiver')!==receiver || receiver.data.jobId || !workerDriveReady(this.state,receiver))return {ok:false};
    const result=startAnvilSpillRendezvous(this.state,receiver,quote,this._registry?.get?.('physics'));
    if(result.ok){hold(receiver);try{persist(this,receiver);}catch{/* live/save receipt retains finite budget */}}
    return result;
  },
  cancelAnvilSpillRendezvous(receiver) {
    return actor(this,'receiver')===receiver ? cancelAnvilSpillRendezvous(this.state,receiver) : {ok:false};
  },

  returnAnvilSpill(receiver, quote) {
    if (actor(this, 'receiver') !== receiver || orchardDamageUnavailable(this.state, receiver)) return { ok: false };
    const f = takeAnvilSpillReturnQuote(this.state, receiver, quote, this._registry?.get?.('physics'));
    if (!f) return { ok: false };
    const d = f.pod.data, rec = recFor(this, receiver);
    // No callback-capable or frozen data enters the synchronous custody block.
    const writable = (object, keys) => object && Object.getPrototypeOf(object) === Object.prototype
      && keys.every(key => { const v = Object.getOwnPropertyDescriptor(object,key); return v && 'value' in v && v.writable; });
    if (!writable(d,['amount','salvagePool']) || !writable(f.receipt,['returnedQty'])
      || Object.isFrozen(d.salvagePool) || !writable(d.salvagePool,[d.commodityId])
      || Object.isSealed(d.salvagePool) || !writable(receiver.data,['cargoManifest'])
      || (rec && !writable(rec,['manifest']))
      || (receiver.data.cargo && Object.hasOwn(receiver.data.cargo,d.commodityId)
        && !writable(receiver.data.cargo,[d.commodityId]))) return { ok: false };
    const priorTracked = rec?.manifest, priorPool = {...d.salvagePool}, priorQty = d.amount;
    const next = manifest(this, receiver, used(receiver) + f.amount, f.manifest);
    next.custody.acquiredBy = 'traffic:anvilSpillReturn';
    try {
      writePickupRemainder(d, priorQty-f.amount);
      if (d.amount !== priorQty-f.amount || this._setTrafficManifest(receiver,rec,next) !== true) throw new Error('return_refused');
    } catch {
      d.amount = priorQty; d.salvagePool = priorPool;
      receiver.data.cargoManifest = f.manifest;
      if (rec) rec.manifest = priorTracked;
      return {ok:false};
    }
    f.receipt.returnedQty += f.amount;
    // Preserve violence/spill flags. A return is neither a fresh harvest nor a
    // new permission to dump the same lot. The original delivery sequence stays.
    if (receiver.data.cargo && Object.hasOwn(receiver.data.cargo,d.commodityId))
      receiver.data.cargo[d.commodityId] = next.totalQty;
    try { persist(this,receiver); } catch { /* live capture retains committed custody */ }
    try { if (!d.amount) this.helpers?.removeEntity?.(f.pod.id,{immediate:true,reason:'anvil_spill_return'}); }
    catch { /* an empty physical remainder can never be accepted again */ }
    try { this.bus.emit('traffic:anvilSpillReturned',{receiverId:receiver.id,podId:f.pod.id,qty:f.amount,
      receiptId:f.receipt.id,remaining:priorQty-f.amount}); }
    catch { /* observers cannot undo committed custody */ }
    return {ok:true,qty:f.amount,remaining:priorQty-f.amount};
  },

  requestOrchardTowAssist(worker, quote) {
    if (actor(this,'receiver') !== worker || worker.data.jobId
      || this.state.npcJobs?.byId?.[`job:${worker.data.worldRecordId}`]) return { granted:false, reason:'crew_busy' };
    const physics=this._registry?.get?.('physics'), jobs=this._registry?.get?.('npcJobsRuntime');
    const pod=validateOrchardTowQuote(this.state,worker,quote,physics);
    if (!pod || !jobs?.assign || !jobs?.requestTowAssist) return { granted:false, reason:'orchard_quote_expired' };
    if (!(this.state.player?.credits >= quote.feeCr)) return { granted:false, reason:'insufficient_credits' };
    const pos={x:worker.pos.x,z:worker.pos.z};
    const jobId=jobs.assign(worker,{kind:'tender',sectorId:PLANET_SITE.sectorId,
      route:[{id:'orchard-berth',pos},{id:'orchard-service',pos:{...pos}}]});
    if(!jobId)return {granted:false,reason:'no_job'};
    const entry=this.state.npcJobs?.byId?.[jobId];
    entry.orchardAssist=true;entry.orchardWorkerRef=worker;entry.orchardWorkerLife=worker.occupantGeneration;
    const result=jobs.requestTowAssist(worker.id,pod.id,quote.destination,{holder:ORCHARD_TOW_HOLDER,
      claimId:`orchard-tow:${quote.lotId}:${quote.targetGeneration}`,feeCr:quote.feeCr,
      deliverW:quote.deliverW,orchardQuote:quote});
    if(!result?.granted)jobs.release(jobId);
    persist(this,worker);
    return result || {granted:false,reason:'crew_unavailable'};
  },

  ensureAnvilWorker(state, spawnEntity, center) {
    if (state !== this.state || state.world?.currentSectorId !== PLANET_SITE.sectorId) return null;
    this._ensureState();
    for (const role of ['collector', 'receiver']) {
      let e = actor(this, role);
      const recordId = anvilWorkerRecordId(state, role);
      if (!e && state.world?.records?.byId?.[recordId]) e = restoreShelvedWorker(this, role);
      if (!e) {
        // A stored body, including a dead one, belongs to world residency. Never replace it.
        if (state.world?.records?.byId?.[recordId]) continue;
        if (state.entityList?.some(row => row?.data?.worldRecordId === recordId)) continue;
        const pos = { x: center.x + ANVIL_WORK.berthRadius - (role === 'collector' ? 100 : 0), z: center.z };
        // Adopt the old witness if a live route already registered one before this owner loaded.
        e = role === 'collector' ? state.entityList?.find(row => live(state, row)
          && row.data?.anvilSlingWitness === true && !row.data.worldRecordId) : null;
        if (!e) {
          const spec = makeShipEntitySpec('ship_mule', { team: 2, factionId: 'faction_mts', pos,
            rot: role === 'collector' ? Math.PI : 0, ai: { passive: true, archetype: 'passive' } });
          spec.vel = { x: 0, z: 0 };
          e = spawnEntity(spec);
        }
        if (!e) continue;
        Object.assign(e.data, { worldRecordId: recordId, named: true,
          name: role === 'collector' ? 'Stormshift Collector' : 'Stormshift Receiving Tender',
          itinerary: { kind: KIND, role, phase: role === 'collector' ? 'outbound' : 'receiving',
            sequence: 0, center: { ...center }, deliveredQty: 0 }, durable: true });
        this._stampTrafficDurableIdentity(e, PLANET_SITE.sectorId, role === 'collector' ? 'stormshift_collector' : 'stormshift_receiver', { label: e.data.name }, 0);
        this._setTrafficManifest(e, null, manifest(this, e, 0));
        persist(this, e);
      }
      e.data.anvilSlingWitness = role === 'collector';
      if (role === 'collector') bindCollectorCollision(e);
      if (!recFor(this, e)) {
        state.traffic.freighters.push({ id: e.id, role: e.data.trafficRole, manifest: e.data.cargoManifest, dockSeq: 0 });
        this._active.push(e.id);
      }
      bindWorkerIdentity(this, e, role);
    }
    return actor(this, 'collector');
  },

  acceptAnvilHarvest(e, { siteId, commodityId, qty } = {}) {
    if (actor(this, 'collector') !== e || itinerary(e).phase !== 'collect'
      || siteId !== PLANET_SITE.id || commodityId !== PLANET_SITE.harvest.commodityShallow
      || !Number.isSafeInteger(qty) || qty <= 0
      || !validManifest(e?.data?.cargoManifest, ANVIL_WORK.capacity)) return 0;
    const amount = Math.min(qty, Math.max(0, ANVIL_WORK.capacity - used(e)));
    if (!amount) return 0;
    this._setTrafficManifest(e, recFor(this, e), manifest(this, e, used(e) + amount, used(e) > 0 ? e.data.cargoManifest : null));
    persist(this, e);
    return amount;
  },

  _transferAnvilLoad(e, receiver) {
    if (actor(this, 'collector') !== e || actor(this, 'receiver') !== receiver
      || orchardDamageUnavailable(this.state, e) || orchardDamageUnavailable(this.state, receiver)
      || itinerary(e).phase !== 'return' || e.data.jobId || receiver.data.jobId
      || !receiverAtHome(receiver) || !serviceReady(e, receiver)
      || !validManifest(e?.data?.cargoManifest, ANVIL_WORK.capacity)
      || !validManifest(receiver?.data?.cargoManifest, ANVIL_WORK.receiverCapacity)) return 0;
    const distance = Math.hypot(e.pos.x - receiver.pos.x, e.pos.z - receiver.pos.z);
    const relativeSpeed = Math.hypot(finite(e.vel?.x) - finite(receiver.vel?.x), finite(e.vel?.z) - finite(receiver.vel?.z));
    if (distance > ANVIL_WORK.transferRange || relativeSpeed > ANVIL_WORK.transferSpeed) return 0;
    const source = e.data.cargoManifest, target = receiver.data.cargoManifest;
    const amount = Math.min(used(e), Math.max(0, ANVIL_WORK.receiverCapacity - used(receiver)));
    if (!(amount > 0)) return 0;
    // Synchronous manifest writes commit custody before any event can re-enter this transfer.
    this._setTrafficManifest(e, recFor(this, e), manifest(this, e, used(e) - amount, source));
    const received = manifest(this, receiver, used(receiver) + amount, used(receiver) > 0 ? target : null);
    received.custody.acquiredBy = 'traffic:anvilTransfer';
    this._setTrafficManifest(receiver, recFor(this, receiver), received);
    itinerary(e).deliveredQty += amount;
    if (!used(e)) { itinerary(e).phase = 'berthed'; itinerary(e).sequence++; }
    persist(this, e); persist(this, receiver);
    this.bus.emit('traffic:anvilTransfer', { sourceId: e.id, receiverId: receiver.id,
      commodityId: PLANET_SITE.harvest.commodityShallow, qty: amount, lotId: source.lotId });
    return amount;
  },

  _deliverAnvilReceiver(receiver, station) {
    if (actor(this, 'receiver') !== receiver || receiver.data.jobId
      || orchardDamageUnavailable(this.state, receiver)
      || itinerary(receiver).phase !== 'delivery' || !live(this.state, station)
      || station.type !== 'station' || station.data?.stationId !== ANVIL_WORK.buyerId
      || !validManifest(receiver.data.cargoManifest, ANVIL_WORK.receiverCapacity)) return false;
    const target = anvilBuyerApproach(receiver, station);
    if (!target || !finitePose(receiver) || !finitePose(station)
      || Math.hypot(receiver.pos.x - target.x, receiver.pos.z - target.z) > 32
      || Math.hypot(finite(receiver.vel?.x) - finite(station.vel?.x),
        finite(receiver.vel?.z) - finite(station.vel?.z)) > ANVIL_WORK.transferSpeed) return false;
    const stationPos = { ...station.pos }, stationGeneration = occupantGenerationOf(station);
    const source = receiver.data.cargoManifest, qty = source.totalQty, route = itinerary(receiver);
    if (!(qty > 0) || !Number.isSafeInteger(route.sequence) || route.sequence < 0) return false;
    const economy = this._registry?.get?.('economy');
    if (typeof economy?.applyFreightDelivery !== 'function') return false;
    const receiptId = `anvil-delivery:${receiver.data.worldRecordId}:${route.sequence}`;
    const run = this.state.traffic, offered = JSON.stringify(source), generation = occupantGenerationOf(receiver);
    let committed = false;
    const payload = { receiptId, stationId: ANVIL_WORK.buyerId,
      commodityId: PLANET_SITE.harvest.commodityShallow, qty, source: 'anvil_work' };
    Object.defineProperty(payload, 'commitCustody', { value: result => {
      const currentApproach = anvilBuyerApproach(receiver, station);
      if (committed || this.state.traffic !== run || actor(this, 'receiver') !== receiver
        || occupantGenerationOf(receiver) !== generation || receiver.data.jobId
        || orchardDamageUnavailable(this.state, receiver)
        || itinerary(receiver) !== route || route.phase !== 'delivery'
        || receiver.data.cargoManifest !== source || JSON.stringify(source) !== offered
        || !finitePose(receiver) || !finitePose(station)
        || !live(this.state, station) || station.type !== 'station'
        || station.data?.stationId !== ANVIL_WORK.buyerId
        || !currentApproach || currentApproach.x !== target.x || currentApproach.z !== target.z
        || occupantGenerationOf(station) !== stationGeneration
        || station.pos.x !== stationPos.x || station.pos.z !== stationPos.z
        || this.state.world?.currentSectorId !== PLANET_SITE.sectorId
        || Math.hypot(receiver.pos.x - target.x, receiver.pos.z - target.z) > 32
        || Math.hypot(finite(receiver.vel?.x) - finite(station.vel?.x),
          finite(receiver.vel?.z) - finite(station.vel?.z)) > ANVIL_WORK.transferSpeed
        || !result?.ok || result.receiptId !== receiptId
        || result.stationId !== ANVIL_WORK.buyerId || result.commodityId !== payload.commodityId
        || result.qty !== qty || result.acceptedLines?.length !== 1
        || result.acceptedLines[0].commodityId !== payload.commodityId
        || result.acceptedLines[0].qty !== qty) return false;
      // Same traffic manifest owner as harvesting/transfer; no payout or replacement lot.
      const rec = recFor(this, receiver), previousTracked = rec?.manifest;
      const next = manifest(this, receiver, 0);
      try {
        if (this._setTrafficManifest(receiver, rec, next) !== true) throw new Error('manifest_refused');
      } catch {
        receiver.data.cargoManifest = source;
        if (rec) rec.manifest = previousTracked;
        return false;
      }
      route.sequence++; route.deliveredQty = Math.max(0, finite(route.deliveredQty)) + qty;
      route.destinationStationId = null; route.buyerExitRequired = true;
      route.phase = 'return_berth';
      committed = true;
      return true;
    } });
    try { economy.applyFreightDelivery(payload); } catch {
      // A failed custody callback leaves the hold intact. An observer throwing after
      // settlement cannot restore already accepted cargo or repeat its stock effect.
    }
    // Receipt/stock are committed before persistence can notify or fail. Save captures
    // the live manifest; a persistence failure must not resurrect accepted goods.
    if (committed) { try { persist(this, receiver); } catch { /* next capture retries */ } }
    return committed;
  },

  _stepAnvilReceiver(receiver) {
    if (actor(this, 'receiver') !== receiver || !receiver || receiver.data.jobId) { cancelAnvilSpillRendezvous(this.state); return; }
    if (!this.state.combat?.entities?.[receiver.id] && hasOrchardWorkDamage(this.state, receiver))
      ensureCombatant(this.state, receiver, orchardCombatCatalog ||= createCombatCatalog());
    const route = itinerary(receiver), home = homeBerth(route);
    if (!home || !finitePose(receiver) || !validManifest(receiver.data.cargoManifest, ANVIL_WORK.receiverCapacity)) { cancelAnvilSpillRendezvous(this.state,receiver); hold(receiver); return; }
    const station = this._sectorStations().find(e => live(this.state, e)
      && e.data?.stationId === ANVIL_WORK.buyerId);
    // Loss of real propulsion pauses movement, not ownership or intake. A settled
    // disabled tender can still accept cargo, or unload at the existing buyer;
    // neither operation requires thrust. Keep the exact route for genuine repair.
    // No hull threshold, invented intake subsystem, offscreen repair or replacement.
    if (!workerDriveReady(this.state, receiver)) {
      cancelAnvilSpillRendezvous(this.state,receiver);
      hold(receiver);
      if (!orchardDamageUnavailable(this.state, receiver) && route.phase === 'delivery' && station) this._deliverAnvilReceiver(receiver, station);
      return;
    }
    if (advanceAnvilSpillRendezvous(this.state,this._registry?.get?.('physics'))===receiver) { hold(receiver); return; }
    const approach = station && anvilBuyerApproach(receiver, station);
    const transitRadius = approach ? Math.max(ANVIL_WORK.berthRadius,
      Math.hypot(approach.x - route.center.x, approach.z - route.center.z) + 100) : ANVIL_WORK.berthRadius;
    if (route.phase === 'receiving') {
      // The first finished handoff is a real load, not a clock or fabricated convoy.
      if (!used(receiver) || !station) { steer(this, receiver, home, 8, 20); return; }
      route.phase = 'delivery'; route.destinationStationId = ANVIL_WORK.buyerId;
      route.buyerIngressReached = false; route.buyerExitRequired = false; route.interruption = null; persist(this, receiver);
    }
    if (route.phase === 'delivery' && route.destinationStationId !== ANVIL_WORK.buyerId) {
      route.destinationStationId = ANVIL_WORK.buyerId; persist(this, receiver);
    }
    if (route.phase === 'delivery' && !used(receiver)) {
      // Existing combat/panic jettison owns any lost cargo and its physical pod.
      // An empty trip earns no receipt, stock or delivered quantity. Retire its
      // generation once, then return under the same physical steering as a sale.
      route.sequence++; route.phase = 'return_berth';
      route.destinationStationId = null; route.interruption = 'empty_load';
      route.buyerExitRequired = inBuyerForecourt(receiver, station);
      persist(this, receiver);
    }
    if (route.phase === 'delivery') {
      const target = approach;
      if (!target) { hold(receiver); return; }
      if (!route.buyerIngressReached) {
        const ingress = anvilBuyerIngress(receiver, station);
        // Slow at the outer-arc handover, well before the authored forecourt: carrying
        // 55 WU/s into a tight ingress arrival swept west through the Parts Rack.
        // Settle at the outward side of the authored station orbit before its moving
        // mouth approach takes over. Carrying planet-arc tangential speed through
        // the forecourt cut its billboard; the orbit carrot also crossed its Parts Rack.
        // This settled ingress-to-mouth chord clears both real authored fixtures.
        if (steerOutsideBand(this, receiver, ingress, 8, 55, transitRadius, 20)
          && Math.hypot(receiver.vel.x, receiver.vel.z) <= ANVIL_WORK.transferSpeed) {
          route.buyerIngressReached = true; persist(this, receiver);
        }
        return;
      }
      steerBuyerChord(this, receiver, target, 20, 35);
      this._deliverAnvilReceiver(receiver, station);
      return;
    }
    if (route.phase === 'return_berth') {
      if (typeof route.buyerExitRequired !== 'boolean') {
        route.buyerExitRequired = inBuyerForecourt(receiver, station); persist(this, receiver);
      }
      if (route.buyerExitRequired) {
        const exit = station && anvilBuyerIngress(receiver, station);
        if (!exit) { hold(receiver); return; }
        // Reverse the clear service chord and physically settle outside the station
        // before joining the original district orbit. No station-body shortcut.
        if (steerBuyerChord(this, receiver, exit, 8, 20)
          && Math.hypot(receiver.vel.x, receiver.vel.z) <= ANVIL_WORK.transferSpeed) {
          route.buyerExitRequired = false; persist(this, receiver);
        }
        return;
      }
      // Station approach radius is not a safe planet-wide lane: its tracking sweep
      // clips Nereid's gate. Use the authored2800 work orbit after clearing forecourt.
      const target = anvilTenderReturnTarget(this.state, receiver, this._registry?.get?.('physics')?._sg02);
      if (!target) { hold(receiver); return; }
      const arriving = target.x === home.x && target.z === home.z;
      if (steer(this, receiver, target, arriving ? 20 : 0, arriving ? 55 : 35) && arriving
        && Math.hypot(finite(receiver.vel?.x), finite(receiver.vel?.z)) <= ANVIL_WORK.transferSpeed) {
        route.phase = 'receiving'; persist(this, receiver);
      }
      return;
    }
    hold(receiver);
  },

  _stepAnvilWork(dt, state) {
    advanceAnvilSpillRendezvous(state,this._registry?.get?.('physics'));
    if (!(dt > 0)) return;
    // Release only this shift's liveness on the sector edge; do no ongoing
    // Anvil census while another sector owns the player.
    if (state.world?.currentSectorId !== PLANET_SITE.sectorId) {
      if (this._anvilWorkLivenessActive) {
        for (const role of ['collector', 'receiver']) {
          const candidate = indexedWorldRecordEntity(state, anvilWorkerRecordId(state, role));
          if (candidate) setWorkLiveness(this, candidate, role);
        }
        this._anvilWorkLivenessActive = false;
      }
      return;
    }
    this._anvilWorkLivenessActive = true;
    // A captured, repurposed or disabled worker loses the work pin.
    for (const role of ['collector', 'receiver']) {
      const candidate = indexedWorldRecordEntity(state, anvilWorkerRecordId(state, role));
      if (candidate) setWorkLiveness(this, candidate, role);
    }
    let e = actor(this, 'collector'), receiver = actor(this, 'receiver');
    // A budget-refused promotion remains in the existing shelf. Retry at the
    // ordinary one-second work boundary without spawning a substitute.
    if (state.planet?.active && state.tick % 60 === 0) {
      if (!e) e = restoreShelvedWorker(this, 'collector');
      if (!receiver) receiver = restoreShelvedWorker(this, 'receiver');
    }
    bindWorkerIdentity(this, e, 'collector'); bindWorkerIdentity(this, receiver, 'receiver');
    this._stepAnvilReceiver(receiver);
    if (!e || e.data.jobId) return; // another existing movement owner wins
    if (orchardDamageUnavailable(state, e)) { hold(e); return; }
    if (!state.combat?.entities?.[e.id] && hasOrchardWorkDamage(state, e))
      ensureCombatant(state, e, orchardCombatCatalog ||= createCombatCatalog());
    e.data.anvilSlingWitness = true;
    bindCollectorCollision(e);
    if (state.planet?.active) {
      state.planet.witnessId = e.id;
      state.planet.witnessGeneration = occupantGenerationOf(e);
    }
    const route = itinerary(e), center = route.center;
    if (!center || !Number.isFinite(center.x) || !Number.isFinite(center.z)) { hold(e); return; }
    // Existing latch repair alone changes hull. This itinerary latch only controls
    // when the same injured worker may leave for another shift; it grants no healing.
    if ((e.hull < e.hullMax * ANVIL_WORK.serviceEntryHull || route.phase === 'service_hold') && route.serviceRequired !== true) {
      route.serviceRequired = true; persist(this, e);
    }
    if (route.serviceRequired === true && e.hull >= e.hullMax * ANVIL_WORK.serviceReleaseHull
      && workerDriveReady(state, e)) {
      route.serviceRequired = false;
      if (route.phase === 'service_hold') route.phase = 'berthed';
      persist(this, e);
    }
    if (route.serviceRequired === true && route.phase === 'berthed') {
      route.phase = 'service_hold'; persist(this, e);
    }
    if (route.serviceRequired === true && route.phase === 'outbound') {
      route.phase = 'clear_band'; persist(this, e);
    }
    const availableReceiver = receiver && receiverAtHome(receiver) && !receiver.data.jobId ? receiver : null;
    const retained = !receiver && retainedReceiver(this);
    const berth = availableReceiver || ((receiver || retained)
      ? { pos: homeBerth(route), cargoManifest: (receiver?.data || retained).cargoManifest } : null);
    if (!berth) { hold(e); return; } // retain finite cargo if berth was destroyed or removed
    if (route.phase === 'service_hold') {
      // The existing exterior lay-by stays clear of the receiving approach even
      // while the tender is absent. Arrive through ordinary thrust and brakes.
      const home = homeBerth(route);
      // From the inner service point, first clear laterally. A direct diagonal
      // to the outer lay-by would cross the original tender's envelope.
      const target = e.pos.z < home.z + 120 && e.pos.x < home.x + 60
        ? { x: Math.min(e.pos.x, home.x - 60), z: home.z + 160 }
        : { x: home.x + 180, z: home.z + 160 };
      steer(this, e, target, 20, 20);
      return;
    }
    const heat = state.planet?.ships?.[e.id]?.heat || 0;
    if (route.phase === 'berthed') {
      if (!availableReceiver) {
        // The departing tender has priority over the collector's lay-by move.
        // Starting both together at handoff range makes their conservative
        // envelopes overlap and both civilian yield controllers can stall.
        if (receiver && itinerary(receiver)?.phase === 'delivery' && finitePose(receiver)
          && Math.hypot(e.pos.x - receiver.pos.x, e.pos.z - receiver.pos.z) < 120) {
          hold(e); return;
        }
        // Clear the receiving approach while the same tender makes its buyer leg.
        // This exterior lay-by is reached with ordinary thrust, not a parking snap.
        const home = homeBerth(route);
        steer(this, e, { x: home.x + 180, z: home.z + 160 }, 20, 35);
        return;
      }
      const receivedQty = receiver ? used(receiver) : berth.cargoManifest.totalQty;
      if (receivedQty >= ANVIL_WORK.receiverCapacity || heat > 0.1) { hold(e); return; }
      if (!serviceReady(e, availableReceiver)) { steerService(this, e, availableReceiver); return; }
      route.phase = 'outbound';
    }
    if (route.phase === 'outbound') {
      const target = { x: center.x + ANVIL_WORK.radius, z: center.z };
      const weather = orchardWorkerWeather(state, e, target);
      if (weather?.exposed) {
        // Never wait inside the local gust. Clear the band through the existing
        // physical return route, retaining the same finite load and actor.
        route.phase = 'clear_band'; persist(this, e);
      } else if (weather?.crossing) {
        hold(e); return; // a safe worker waits for this corridor, not a global storm
      }
      if (route.phase === 'outbound' && steer(this, e, target, 25, 55)) {
        route.phase = 'collect'; persist(this, e);
      }
      if (route.phase === 'outbound' || route.phase === 'collect') return;
    }
    if (route.phase === 'collect') {
      // One actual target owns both weather lookahead and ordinary thrust steering.
      const target = anvilCollectionTarget(state, e, this._registry?.get?.('physics')?._sg02);
      if (!target) { hold(e); return; }
      if (orchardWorkerWeather(state, e, target) || used(e) >= ANVIL_WORK.capacity
        || heat >= 0.58 || e.hull < e.hullMax * 0.5) {
        route.phase = 'clear_band'; persist(this, e);
      } else {
        steer(this, e, target, 0);
        return;
      }
    }
    if (route.phase === 'clear_band') {
      const target = anvilBandExitTarget(e, state, this._registry?.get?.('physics')?._sg02);
      if (!target) { hold(e); return; }
      const radialExit = anvilBandExitTarget(e);
      if (steer(this, e, target, 40) && radialExit
        && Math.hypot(e.pos.x - radialExit.x, e.pos.z - radialExit.z) <= 40) {
        route.phase = 'return'; persist(this, e);
      }
      return;
    }
    if (route.phase === 'return') {
      // Follow the outer arc until the receiver's radial approach is safe. A direct chord
      // across the opposite limb would cut through the planet rather than return a load.
      const angle = Math.atan2(e.pos.z - center.z, e.pos.x - center.x);
      const targetAngle = Math.atan2(berth.pos.z - center.z, berth.pos.x - center.x);
      const delta = Math.atan2(Math.sin(targetAngle - angle), Math.cos(targetAngle - angle));
      if (Math.abs(delta) > 0.35) {
        const next = angle + Math.sign(delta) * 0.22;
        const target = anvilArcTarget(state, e, next, ANVIL_WORK.berthRadius,
          this._registry?.get?.('physics')?._sg02);
        if (target) steer(this, e, target, 0); else hold(e);
      } else {
        if (availableReceiver) steerService(this, e, availableReceiver);
        else steer(this, e, berth.pos, ANVIL_WORK.transferRange * 0.65, 40);
        if (!availableReceiver) return; // no chase or remote custody while the tender is away
        this._transferAnvilLoad(e, receiver);
        // An empty return still has to physically arrive. Otherwise a heat-aborted
        // collection pass can restart from hundreds of units away from the tender.
        const distance = Math.hypot(e.pos.x - receiver.pos.x, e.pos.z - receiver.pos.z);
        const relativeSpeed = Math.hypot(finite(e.vel?.x) - finite(receiver.vel?.x),
          finite(e.vel?.z) - finite(receiver.vel?.z));
        if (!used(e) && route.phase === 'return'
          && serviceReady(e, receiver)
          && distance <= ANVIL_WORK.transferRange && relativeSpeed <= ANVIL_WORK.transferSpeed) {
          route.phase = 'berthed'; persist(this, e);
        }
      }
    }
  },
};
