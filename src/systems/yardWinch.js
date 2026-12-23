import { Masks } from '../core/entity.js';
import { queuePhysicsImpulse } from '../core/physicsAuthority.js';
import { haulLivingMass, mayScrapWreck } from '../combat/haulState.js';
import { hash32 } from '../core/rng.js';
import { COMMODITY_BY_ID } from '../data/commodities.js';
import { SITE_MACHINE_BY_ID } from '../data/sites.js';
import { bulkHaulPayoutForChunk } from './mining.js';
import { storeTotal } from './siteLogistics.js';

const winch = SITE_MACHINE_BY_ID.get('sm_winch').winch;

function findHook(state, machineId, siteId) {
  return state.entityList.find(e => e.alive !== false && e.data?.yardWinch?.machineId === machineId
    && (siteId == null || e.data.yardWinch.siteId === siteId));
}

function reelEvent(host, hook, on) {
  const { siteId, machineId } = hook.data.yardWinch;
  host.bus.emit('yard:winchReel', {
    siteId, machineId, on, position: { x: hook.pos.x, z: hook.pos.z },
  });
}

function pointHook(hook, body) {
  const target = hook.data.yardWinch;
  target.reelTargetId = body?.id ?? null;
  target.reelX = body?.pos.x ?? 0;
  target.reelZ = body?.pos.z ?? 0;
}

function releaseLoads(host, rig) {
  const ids = host._yardReels.get(rig.key);
  if (!ids.length && !rig.landing) return;
  for (const body of [...rig.bodies.values(), ...(rig.landing?.queue || [])]) delete body.data.yardReel;
  rig.landing = null;
  rig.bodies.clear();
  ids.length = 0;
  pointHook(rig.hook, null);
  reelEvent(host, rig.hook, false);
}

export function resetYardWinches(host) {
  if (host._hookCue) hookCue(host, null);
  if (host._yardHooks) {
    for (const rig of host._yardHooks.values()) releaseLoads(host, rig);
  }
  host._yardHooks = new Map();
  host._yardReels = new Map();
  host._yardWinchTick = null;
}

export function winchStatus(host, site, powerRatio, status) {
  if (powerRatio <= 0) {
    status.state = 'no-power';
    status.limit = 'power';
  } else if (host._yardHooks.get(site.id)?.bodies.size || host._yardHooks.get(site.id)?.landing) {
    status.state = 'running';
  }
}

export function ensureWinchHook(host, site, machine) {
  const state = host.state;
  if (!site || !machine || state.world?.currentSectorId !== site.sectorId) return null;
  const rock = state.entities.get(site.asteroidId);
  if (!rock?.pos || rock.alive === false) return null;
  const bearing = Number.isFinite(machine.exteriorBearingRad)
    ? machine.exteriorBearingRad : (hash32(site.id, machine.id) % 628) / 100;
  const distance = rock.radius + winch.hookOffsetWu;
  const x = rock.pos.x + Math.cos(bearing) * distance;
  const z = rock.pos.z + Math.sin(bearing) * distance;
  let hook = findHook(state, machine.id, site.id);
  if (hook) {
    hook.pos.x = x;
    hook.pos.z = z;
    hook.rot = bearing;
  } else {
    hook = host.ctx.helpers.spawnEntity?.({
      type: 'beacon', team: 0, factionId: 'faction_player',
      pos: { x, z }, vel: { x: 0, z: 0 }, rot: bearing,
      radius: 10, mass: 1400, hull: 1e9, hullMax: 1e9, collides: true,
      collisionMask: Masks.SHIP | Masks.ASTEROID | Masks.PROJECTILE,
      physicsBody: {
        schemaVersion: 1, radius: 10, mass: 1400, inertiaY: 56000,
        dynamic: false, ccd: false, material: 'debris', impactDamageScale: 0, revision: 0,
      },
      data: {
        yardWinch: { siteId: site.id, machineId: machine.id, reelTargetId: null, reelX: 0, reelZ: 0 },
        siteId: site.id, sectorId: site.sectorId, homeSectorId: site.sectorId, name: 'Winch',
      },
    });
  }
  if (!hook) return null;
  const old = host._yardHooks.get(site.id);
  if (old?.hook === hook) return hook;
  if (old) {
    releaseLoads(host, old);
    host._yardReels.delete(old.key);
  }
  // Machine numbers restart on each rock. Disambiguate a second m2 in the same sector.
  const key = host._yardReels.has(machine.id) ? `${site.id}:${machine.id}` : machine.id;
  host._yardReels.set(key, []);
  // Retain the actual occupants until release: ids recycle, including on immediate removal.
  host._yardHooks.set(site.id, { hook, key, bodies: new Map() });
  pointHook(hook, null);
  return hook;
}

export function removeWinchHook(host, machineId, siteId) {
  const hook = findHook(host.state, machineId, siteId);
  const owner = siteId ?? hook?.data.yardWinch.siteId;
  const rig = host._yardHooks.get(owner);
  if (rig?.hook.data.yardWinch.machineId === machineId) {
    releaseLoads(host, rig);
    host._yardReels.delete(rig.key);
    host._yardHooks.delete(owner);
  }
  if (!hook) return false;
  const remove = host.ctx.helpers.removeEntity;
  if (remove) return !!remove(hook.id, { immediate: true });
  hook.alive = false;
  return true;
}

function attached(state, bodyId) {
  const links = state.combat?.attachments?.byId;
  for (const id in links) {
    if (!Object.hasOwn(links, id)) continue;
    const link = links[id];
    if (link?.state === 'active' && (link.targetId === bodyId || link.ownerId === bodyId)) return true;
  }
  return false;
}

function haulable(body) {
  const d = body.data;
  // A ship on the pilot's haul, held or thrown, is still his.
  if (body._haul) return false;
  if (body.type === 'asteroid') return d?.isChunk;
  // Authored site hosts and the player's recovery hull aren't ordinary battle dead.
  return body.type === 'wreck' && d?.persistenceOwner === 'aftermathWrecks' && mayScrapWreck(body)
    && (d.markerId || d.provenance?.markerId);
}

function nearestLoad(host, state, hook, bodies) {
  let best = null;
  let bestSq = winch.catchWu ** 2;
  for (const body of state.entityList) {
    if (body.alive === false || !haulable(body) || body.data.yardReel || bodies.has(body.id)) continue;
    const dx = body.pos.x - hook.pos.x, dz = body.pos.z - hook.pos.z;
    const sq = dx * dx + dz * dz;
    if (sq > bestSq || (sq === bestSq && best && body.id >= best.id)) continue;
    if (body.vel.x ** 2 + body.vel.z ** 2 > winch.maxCatchSpeed ** 2 || attached(state, body.id)) continue;
    if (body.type === 'wreck' && markerFor(host, body)?.victimMission) continue;
    if (state.entities.get(body.id) !== body) continue;
    best = body;
    bestSq = sq;
  }
  return best;
}

/** The body is on this hook's cable. A persistent bulk core must not serialize a live cable into its next visit. */
function onCable(body, hook) {
  const { siteId, machineId } = hook.data.yardWinch;
  Object.defineProperty(body.data, 'yardReel', { value: { siteId, machineId }, configurable: true });
}

/** Is this claim's Winch there, powered, and not shut down by a raid? */
function winchRuns(state, machine, rt) {
  return !!machine && !(Number(machine.raidDownUntil) > (state.simTime || 0))
    && rt.compRatio[rt.powerCompByMachine[machine.id]] > 0;
}

function markerFor(host, body) {
  const id = body.data?.markerId || body.data?.provenance?.markerId;
  return id && host._registry?.get('aftermathWrecks')?._markerById?.(id);
}

const scrap = mass => Math.min(winch.wreckScrapMax, Math.max(1, Math.round(mass * winch.wreckScrapPerMass)));
const roomFor = (rt, lane) => lane == null || !rt.stores[lane]
  ? Infinity : Math.max(0, Math.floor(rt.capacity[lane] - storeTotal(rt.stores[lane])));

function nearestHook(host, state, core, reach) {
  let best = null, bestAt = reach;
  for (const [id, rig] of host._yardHooks) {
    const site = state.sites.byId[id], { hook } = rig;
    if (rig.landing || !site?.anchored || site.yardRaid || site.sectorId !== state.world.currentSectorId
        || hook.alive === false || state.entities.get(hook.id) !== hook) continue;
    const at = Math.hypot(core.pos.x - hook.pos.x, core.pos.z - hook.pos.z);
    if (at > bestAt || !winchRuns(state, site.machines.find(m => m.defId === 'sm_winch'), host._runtime(site))) continue;
    best = rig;
    bestAt = at;
  }
  return best;
}

export function hookForLanding(host, state, core) {
  if (Math.hypot(core.vel.x, core.vel.z) > winch.maxCatchSpeed) return null;
  return nearestHook(host, state, core, winch.catchWu);
}

function hookCue(host, text) {
  if (host._hookCue === text) return;
  host._hookCue = text;
  host.bus.emit('alert', text
    ? { key: 'yard-hook', sev: 'info', text, ttl: Infinity }
    : { key: 'yard-hook', action: 'clear' });
}

// Offer the choice while the haul is still on the Rope. Only changes cross the
// worker bridge, and the receipt uses the same capacity and rounding as the offer.
function guideHaul(host, state) {
  const haul = state.haul;
  const core = haul?.ships?.length && state.entities.get(haul.coreId);
  const rig = core && nearestHook(host, state, core, winch.catchWu * 2);
  if (!rig) return hookCue(host, null);
  if (Math.hypot(core.vel.x, core.vel.z) > winch.maxCatchSpeed) {
    return hookCue(host, `Slow to ${winch.maxCatchSpeed} to land the haul`);
  }
  const { hook } = rig;
  if (Math.hypot(core.pos.x - hook.pos.x, core.pos.z - hook.pos.z) > winch.catchWu) {
    return hookCue(host, 'Bring the haul closer to the hook');
  }
  const { siteId, machineId } = hook.data.yardWinch;
  const rt = host._runtime(state.sites.byId[siteId]);
  const room = roomFor(rt, rt.laneCompByMachine[machineId]);
  const marker = markerFor(host, core);
  const mass = mayScrapWreck(core, marker) && haulLivingMass(core, marker);
  let qty = mass ? scrap(mass) : 0;
  for (const ship of haul.ships) qty += scrap(ship.mass);
  hookCue(host, room < qty ? `Hook needs ${qty - room} more storage` : `Release Rope for ${qty} Scrap Metal`);
}

/** The hook takes a haul out of the air whole, and reels it in one ship after another. */
function catchHaul(host, state, tick) {
  const flying = state.haulFlying;
  const core = state.entities.get(flying.coreId);
  if (!core || core.alive === false || (core.occupantGeneration ?? null) !== flying.coreGen
      || flying.launchSpeed > winch.maxCatchSpeed) return;
  const rig = hookForLanding(host, state, core);
  if (!rig) return;
  const queue = host._registry.get('haul').landHaul().filter(body => {
    const marker = markerFor(host, body);
    return mayScrapWreck(body, marker) && (haulLivingMass(body, marker) > 0 || haulable(body));
  });
  if (!queue.length) return;
  for (const body of queue) onCable(body, rig.hook);
  rig.landing = { queue, total: queue.length, count: 0, qty: 0, nextTick: tick, until: tick + winch.landTicks };
  if (!host._yardReels.get(rig.key).length) reelEvent(host, rig.hook, true);
}

function pull(hook, body, mass, speed, tick) {
  const dx = hook.pos.x - body.pos.x, dz = hook.pos.z - body.pos.z, k = speed / (Math.hypot(dx, dz) || 1);
  queuePhysicsImpulse(body, {
    x: mass * (dx * k - body.vel.x) * 0.25, y: 0, z: mass * (dz * k - body.vel.z) * 0.25,
  }, { tick, kind: 'yard_winch', actorId: hook.id, tag: 'yard_winch' });
}

const massOf = body => body.physicsBody?.mass ?? body.mass ?? 20;
const inReach = (hook, body) => Math.hypot(hook.pos.x - body.pos.x, hook.pos.z - body.pos.z) <= body.radius + winch.takeWu;

function stepLanding(host, state, site, machine, rt, rig, tick) {
  const { hook, landing } = rig;
  let full = false;
  const { queue } = landing;
  // Keep the jaws clear for the leading wreck. The others brake one hull
  // width out instead of all fighting to occupy the same point.
  let kept = 0;
  for (const body of queue) {
    if (state.entities.get(body.id) !== body || body.alive === false || body._haul
        || !mayScrapWreck(body) || attached(state, body.id)) {
      delete body.data.yardReel;
      continue;
    }
    const distance = Math.hypot(hook.pos.x - body.pos.x, hook.pos.z - body.pos.z);
    const stop = winch.takeWu + body.radius + (kept ? 2 * queue[0].radius : 0);
    pull(hook, body, massOf(body), distance <= stop ? 0 : winch.landSpeed, tick);
    queue[kept++] = body;
  }
  queue.length = kept;
  const next = queue[0];
  if (next && tick >= landing.nextTick && inReach(hook, next)) {
    const qty = takeLoad(host, site, machine, rt, hook, next, haulLivingMass(next, markerFor(host, next)) || massOf(next), true);
    full = qty === 'blocked';
    if (qty > 0) {
      queue.shift();
      landing.count++;
      landing.qty += qty;
      landing.nextTick = tick + winch.landEveryTicks;
    }
  }
  pointHook(hook, landing.queue[0]);
  if (landing.queue.length && !full && tick < landing.until) return;
  for (const body of landing.queue) delete body.data.yardReel;
  rig.landing = null;
  const { count, qty } = landing;
  if (!rig.bodies.size) reelEvent(host, hook, false);
  if (!count && !full) return;
  const text = full ? (count ? `Hook took ${count}. Store’s full.` : 'Store’s full.')
    : `Hook took ${count === landing.total ? 'the lot' : count}. ${qty} Scrap Metal.`;
  host._ledger(site, full ? 'warn' : 'good', text);
  host.bus.emit('yard:haulLanded', { siteId: site.id, count, qty, x: hook.pos.x, z: hook.pos.z });
  host.bus.emit('alert', { key: 'yard-landed', sev: 'info', text, ttl: 4 });
}

function takeLoad(host, site, machine, rt, hook, body, mass, landed = false) {
  let goodId, qty;
  if (body.type === 'asteroid') {
    const pay = bulkHaulPayoutForChunk(body);
    goodId = pay.commodityId;
    qty = Math.max(1, Math.round(pay.massU));
  } else {
    goodId = 'cmdty_scrap_metal';
    qty = scrap(mass);
  }
  // Loads are indivisible: refuse the delivery while the lane cannot hold the
  // whole load, so nothing is retired — and no excess destroyed — for a partial fit.
  const lane = rt.laneCompByMachine[machine.id];
  const store = lane != null ? rt.stores[lane] : null;
  const room = roomFor(rt, lane);
  if (room < qty) return 'blocked';
  const markerId = body.data.markerId || body.data.provenance?.markerId;
  if (body.type !== 'asteroid' && markerId) {
    // The aftermath owner verifies the live wreck before retiring its durable marker.
    host.bus.emit('salvage:completed', {
      wreckId: body.id, markerId,
      loot: {}, pos: { x: body.pos.x, z: body.pos.z },
      radius: Number.isFinite(body.radius) ? body.radius : 0, source: 'yard:winch',
    });
  }
  if (host.ctx.helpers.removeEntity(body.id, { immediate: true }) === false) return false;
  const dest = store || site.exportBuffer;
  const put = Math.min(qty, room);
  if (put > 0) dest[goodId] = (dest[goodId] || 0) + put;
  host._emitProductionReceipt(site, machine, { outputId: goodId, qty: put, recipeId: null });
  if (!landed) host._ledger(site, 'good', `Hook took ${put} ${COMMODITY_BY_ID.get(goodId)?.name || goodId}.`);
  host.bus.emit('yard:winchTook', {
    siteId: site.id, machineId: machine.id, goodId, qty: put, position: { x: hook.pos.x, z: hook.pos.z },
    bearing: hook.rot, loadId: body.id,
  });
  return put;
}

function stepHook(host, state, site, machine, rt, rig, tick) {
  const { hook, key, bodies } = rig;
  const ids = host._yardReels.get(key);
  if (rig.landing) stepLanding(host, state, site, machine, rt, rig, tick);
  if (!rig.landing && tick % winch.scanEveryTicks === 0 && ids.length < winch.maxReels) {
    const body = nearestLoad(host, state, hook, bodies);
    if (body) {
      onCable(body, hook);
      bodies.set(body.id, body);
      ids.push(body.id);
      if (ids.length === 1) reelEvent(host, hook, true);
    }
  }
  if (!ids.length) return;
  let kept = 0;
  for (const id of ids) {
    const body = bodies.get(id);
    if (state.entities.get(id) === body && body.alive !== false && haulable(body) && !attached(state, id)) {
      const mass = massOf(body);
      if (!inReach(hook, body)) {
        pull(hook, body, mass, winch.reelSpeed, tick);
        ids[kept++] = id;
        continue;
      }
      // A load the lane cannot yet hold stays rigged and intact until it fits.
      if (takeLoad(host, site, machine, rt, hook, body, mass) === 'blocked') {
        ids[kept++] = id;
        continue;
      }
    }
    delete body.data.yardReel;
    bodies.delete(id);
  }
  ids.length = kept;
  if (!rig.landing) pointHook(hook, bodies.get(ids[0]));
  if (!kept && !rig.landing) reelEvent(host, hook, false);
}

export function stepYardWinches(host, state, dt) {
  if (!host._yardHooks?.size) {
    if (host._hookCue) hookCue(host, null);
    return;
  }
  if (!(dt > 0) || state.timeScale === 0 || host._worldRestoreActive) return;
  const tick = state.tick | 0;
  if (host._yardWinchTick === tick) return;
  host._yardWinchTick = tick;
  if (state.haul?.coreId != null || host._hookCue) guideHaul(host, state);
  if (state.haulFlying) catchHaul(host, state, tick);
  for (const id of state.sites.order) {
    const rig = host._yardHooks.get(id);
    if (!rig) continue;
    const site = state.sites.byId[id];
    const hook = rig.hook;
    if (!site?.anchored || site.sectorId !== state.world.currentSectorId
      || hook.alive === false || state.entities.get(hook.id) !== hook) {
      releaseLoads(host, rig);
      continue;
    }
    const machine = site.machines.find(m => m.defId === 'sm_winch');
    const rt = host._runtime(site);
    // A raided Winch is off like an unpowered one: drop the load and haul nothing
    // until the shutdown runs out (asteroidSites only gates the production loop).
    if (!winchRuns(state, machine, rt)) {
      releaseLoads(host, rig);
      continue;
    }
    stepHook(host, state, site, machine, rt, rig, tick);
  }
}
