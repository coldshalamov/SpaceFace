import { SF_DEV } from '../../core/devMode.js';
import { queuePhysicsImpulse, queuePhysicsTorqueImpulse } from '../../core/physicsAuthority.js';
import { stampHaulWreck } from '../../combat/haulState.js';
import { getCombatKernel } from '../../combat/kernel.js';
import { orderRun } from '../../ai/breakOff.js';
import { marketRowsFor } from '../../economy/marketModel.js';
import { addSalvage } from '../../systems/cargo.js';
import { makeEnemySpawnSpec } from '../../systems/enemySpawnSpec.js';
import { buildSlotList, fits, makeShipEntitySpec } from '../../systems/ships.js';
import { SHIP_BY_ID } from '../../data/ships.js';
import { TRAFFIC_ROLES } from '../../data/trafficPresentationReads.js';
import { MODULE_BY_ID } from '../../data/modules.js';
import { SWARM_SHOVE_CARD_ID } from '../../data/swarmRanks.js';
import { globalToSectorLocalForSector } from '../../data/sectorCoordinates.js';
import { insertDressingRow } from '../../world/dressingTable.js';
import { passageBarSpec, passageLoad } from '../../world/flightPassageLayout.js';

import { BERTH, PARTS, distance, offset, find, port } from './lean.js';
export { hourLean } from './lean.js';

const HOME = 'sector_helios_prime';
// A split hold with two exits. Use the vault's surveyed colliders, keeping
// the loose intake a saleable hull instead of a mission-pinned resource.
function intake(owner, station) {
  const { state } = owner;
  const pos = offset(station.pos, 1200, 0);
  const local = globalToSectorLocalForSector(pos, HOME);
  const site = {
    id: 'hour_intake', name: 'Berth 9', sectorId: HOME, center: [local.x, local.z], rot: 0, cos: 1, sin: 0,
    load: ['cage', 0, 0, 42, 'Blocked intake'], walls: true,
    bars: [['rib', -151, -49, 250, 0], ['rib', -151, 49, 250, 0]],
  };
  if (!state.world.dressing?.rows.some(row => row.data?.vaultId === site.id)) {
    for (let i = 0; i < site.bars.length; i++) insertDressingRow(state, passageBarSpec(site, i));
  }
  const cargo = passageLoad(site);
  const body = find(state, 'load') || wreck(owner, 'load', cargo.name, pos, cargo.physicalBody.mass, cargo.radius);
  markLoad(state, body);
  for (const role of ['courier', 'shuttle']) {
    if (find(state, role)) continue;
    const def = TRAFFIC_ROLES[role];
    const spec = makeShipEntitySpec(def.ship, {
      team: def.team, factionId: 'faction_free', rot: Math.PI / 2,
      pos: offset(pos, 8, role === 'courier' ? -76 : -152),
      ai: { archetype: def.archetype, passive: true, spawnContext: 'convoy_civilian' },
    });
    Object.assign(spec.data, { hourRole: role, waiting: true });
    owner.helpers.spawnEntity(spec);
  }
}

function crossLane(owner, pilot, dt) {
  const { state, bus } = owner;
  const berth = port(state);
  if (!berth) return;
  const crossing = offset(berth.pos, 1200, 0);
  const load = find(state, 'load');
  const clear = load ? distance(load.pos, crossing) : Infinity;
  for (const role of ['courier', 'shuttle']) {
    const hull = find(state, role);
    if (!hull || hull.pos.z > crossing.z + 500) continue;
    const fast = role === 'courier';
    if (hull.data.waiting) {
      if (!hull.data.hoot && distance(pilot.pos, crossing) < (fast ? 350 : 180)) {
        hull.data.hoot = true;
        bus.emit('audio:cue', { id: 'sfx_hauler_foghorn', position: hull.pos, rate: fast ? 1.3 : 0.9 });
      }
      if (clear <= (fast ? 24 : 145) || (!fast && distance(pilot.pos, crossing) < 115)) continue;
      hull.data.waiting = false;
    }
    const drive = hull.mass * dt * 2;
    queuePhysicsImpulse(hull, { x: -drive * hull.vel.x, y: 0, z: drive * ((fast ? 64 : 34) - hull.vel.z) },
      { tick: state.tick, kind: 'traffic' });
  }
}

// The existing onboarding section owns this alternative route. v1 and v2 are
// ordinary campaigns, including a v2 rail loaded over a running hour.
export function migrateHour(row) {
  if (!SF_DEV || row?.version !== 3 || !row.hour) return null;
  const h = row.hour;
  if (!['lean', 'meal', 'tin', 'berth', 'job', 'tow', 'raid', 'feed', 'return', 'wall', 'beyond'].includes(h.beat)) return null;
  return { pulls: 0, stroke: 0, ...h, shoves: h.shoves ?? 0, delay: h.delay ?? null };
}

function wreck(owner, role, name, pos, mass, radius, part = 'armor_slab') {
  return owner.helpers.spawnEntity({
    type: 'wreck', team: 0, pos, vel: { x: 0, z: 0 }, radius, mass, hull: 360, hullMax: 360,
    physicsBody: { schemaVersion: 1, dynamic: true, shape: 'ball', radius, mass,
      inertiaY: mass * radius ** 2 / 2, revision: 0 },
    data: { hourRole: role, homeSectorId: HOME, name, scanLabel: name, parentType: 'ship',
      fractureVisual: { partId: 'place_aftermath_aft_' + part },
      wreckClass: 'battlefield', salvagePool: {}, debrisCache: { resolved: true } },
  });
}

function markLoad(state, body) {
  if (body) stampHaulWreck(state, body, { mass: body.mass, victimId: body.id });
}

export function startHour(owner) {
  const { state, registry } = owner;
  registry.get('missions')?._withdrawContract47aColdStartForCrucible();
  registry.get('economy').chargeCredits(state.player.credits, 'impound');
  state.fuel.current = Math.min(state.fuel.current, 8);
  const start = state.entities.get(state.playerId).pos;
  registry.get('pointerBond')?._crack(start);
  state.onboarding = { active: false, finished: true, hour: {
    beat: 'lean', mood: 'hungry', meals: 0, eaten: 0, shoves: 0, delay: null,
    first: offset(start, 1768, -1768), pulls: 0, stroke: 0,
  } };
  stage(owner);
}

// Entity IDs change on Continue. Keep positions and the live line in the
// ordinary entity and combat sections. Only the haul stamp is process-local.
function stage(owner) {
  const { state } = owner;
  const h = state.onboarding.hour;
  if (state.world.currentSectorId !== HOME) return;
  if (['lean', 'meal'].includes(h.beat)) {
    if (!find(state, 'engine')) wreck(owner, 'engine', 'M. Venn', h.first, 54, 16, 'engine_section');
    if (!find(state, 'casing')) wreck(owner, 'casing', 'Seized casing', offset(h.first, -18, 18), 24, 8);
    if (!find(state, 'cab')) wreck(owner, 'cab', 'Stripped hauler', offset(h.first, 25, -25), 82, 18, 'cockpit_section');
  }
  if (h.beat === 'tin' && !find(state, 'tin')) wreck(owner, 'tin', 'Cash tin', h.first, 2, 4);
  const station = port(state);
  if (!station) return;
  if (['job', 'tow', 'raid', 'feed', 'return'].includes(h.beat)) {
    intake(owner, station);
  }
  if (h.beat === 'wall') {
    for (const [i, id] of PARTS.entries()) {
      const { x, z, dx, dz } = h.rack;
      const along = (i - 1) * 55;
      const seat = { x: x - dz * along, z: z + dx * along };
      if (!find(state, 'plate' + i)) wreck(owner, 'plate' + i, 'Wreck wall', offset(seat, dx * 28, dz * 28), 210, 17);
      if (!find(state, id)) wreck(owner, id, MODULE_BY_ID.get(id).name, seat, 4, 8,
        ['armor_slab', 'weapon_spar', 'engine_section'][i]);
    }
  }
  if (h.beat === 'beyond') markLoad(state, find(state, 'next'));
}

export function bindHour(owner) {
  const { bus, state, registry } = owner;
  const on = (event, fn) => owner._unsubs.push(bus.on(event, p => {
    const h = state.onboarding?.hour;
    if (h) fn(h, p);
  }));
  on('save:loaded', () => stage(owner));
  on('sector:enter', () => { if (!state.restoreInProgress) stage(owner); });
  on('dock:docked', (h, p) => {
    if (h.beat !== 'berth' || p.stationId !== BERTH) return;
    const bank = registry.get('economy');
    const previous = state.player.debt || 0;
    const fuel = marketRowsFor(state, BERTH).cmdty_fuel_cells;
    const bill = 180 + Math.round(fuel?.lastBuy || 97);
    const paid = Math.min(state.player.credits, bill);
    bank.chargeCredits(paid, 'service:berth');
    bank._fileDebt(bill - paid);
    if (state.fuel.current < state.fuel.max) bank.handleService({ type: 'refuel', amount: 8 });
    h.note = (state.player.debt || 0) - previous;
    h.beat = 'job';
    stage(owner);
  });
  on('entity:killed', (h, p) => {
    if (h.beat !== 'raid') return;
    const target = state.entities.get(p.id);
    if (!['raider', 'thief'].includes(target?.data?.hourRole)) return;
    if (!target?.pos && !p.pos) return;
    const survivor = find(state, target.data.hourRole === 'raider' ? 'thief' : 'raider');
    if (survivor) {
      getCombatKernel(owner).attachments.breakOwnedBy(survivor.id, 'retreat');
      orderRun(survivor, state, { x: 0, z: 1 }, { reason: 'partner_lost' });
    }
    h.core = offset(target?.pos || p.pos, 0, 0);
    h.beat = 'feed';
    h.eaten = 0;
  });
  on('haul:sold', (h, p) => {
    if (!p.hourLoad) return;
    if (h.note && state.player.debt) registry.get('economy').handleService({ type: 'settle', amount: h.note });
    const pilot = state.entities.get(state.playerId).pos;
    const origin = port(state)?.pos || pilot;
    const angle = Math.atan2(pilot.z - origin.z, pilot.x - origin.x);
    const dx = Math.cos(angle), dz = Math.sin(angle);
    h.rack = { ...offset(pilot, 95 * dx, 95 * dz), dx, dz };
    h.beat = 'wall';
    stage(owner);
  });
}

export function stepHour(owner, dt) {
  const { state, bus } = owner;
  const h = state.onboarding.hour;
  const pilot = state.entities.get(state.playerId);
  if (!pilot?.alive || state.world.currentSectorId !== HOME) return;
  const held = state.player.tether?.active ? state.entities.get(state.player.tether.targetId) : null;
  const role = held?.data?.hourRole;
  if (h.beat === 'tin') {
    const tin = find(state, 'tin');
    if (tin && (role === 'tin' || distance(pilot.pos, tin.pos) < 17)) {
      h.beat = 'berth';
      owner.helpers.removeEntity(tin.id);
      bus.emit('economy:grantCredits', { amount: 41, reason: 'cash_tin' });
    }
    return;
  }
  if (h.beat === 'wall' && PARTS.includes(role) && state.input.actions.reelDelta < 0) {
    const ships = owner.registry.get('ships'), hull = ships.ownedShip();
    const slots = buildSlotList(SHIP_BY_ID.get(hull.defId));
    const slot = slots.findIndex(s => fits(s, MODULE_BY_ID.get(role)));
    const issued = ships.issuePart({ defId: role, reason: 'wreck-wall', giver: 'Helios',
      fit: true, replaces: hull.fittings[slot] });
    if (!issued) return;
    h.part = role;
    h.beat = 'beyond';
    h.mood = 'curious';
    owner.registry.get('missions')?._installContract47aColdStart();
    for (const id of PARTS) {
      const body = find(state, id);
      if (body) owner.helpers.removeEntity(body.id);
    }
    const { x, z, dx, dz } = h.rack;
    const next = { x: x + 140 * dx, z: z + 140 * dz };
    markLoad(state, wreck(owner, 'next', 'Drifting drive', next, 22, 14, 'engine_section'));
    return;
  }
  if (['job', 'tow', 'raid', 'feed', 'return'].includes(h.beat)) crossLane(owner, pilot, dt);
  if (h.beat === 'job' && role === 'load') h.beat = 'tow';
  const station = h.beat === 'tow' && role === 'load' && port(state);
  if (station && distance(held.pos, station.pos) <= 600) {
    const gun = makeEnemySpawnSpec('wasp_swarmer', 1, offset(pilot.pos, -240, -55));
    Object.assign(gun.data.ai, { spawnContext: 'encounter', huntPlayer: true, forcePlayerTarget: true });
    gun.data.hourRole = 'raider';
    owner.helpers.spawnEntity(gun);
    const tug = makeEnemySpawnSpec('wasp_swarmer', 1, offset(held.pos, 42, 50));
    tug.data.hourRole = 'thief';
    const thief = owner.helpers.spawnEntity(tug);
    orderRun(thief, state, { x: 0.8, z: 0.6 }, { reason: 'steal_intake' });
    h.beat = 'raid';
    h.mood = 'watchful';
  }
  if (h.beat === 'raid') {
    const thief = find(state, 'thief'), load = find(state, 'load');
    if (!thief || !load) return;
    const ropes = getCombatKernel(owner).attachments;
    const line = ropes.findActiveForEntity(thief, a => a.targetId === load.id);
    if (line) {
      if (line.restLength > 32) ropes.reel(line.id, -18 * dt, 32);
    } else if (distance(thief.pos, load.pos) < 145) {
      ropes.create({ defId: 'tether_standard', controlMode: 'npc_tow', ownerId: thief.id, targetId: load.id });
    }
    return;
  }
  if (!['lean', 'meal', 'feed'].includes(h.beat)) return;
  const first = h.beat !== 'feed';
  const engine = first ? find(state, 'engine') : null;
  const target = first ? engine?.pos : h.core;
  if (!target || distance(pilot.pos, target) > (first ? 110 : 320)) return;
  if (first) h.beat = 'meal';
  h.mood = 'eating';
  h.eaten += dt;
  if (first) {
    if (!openCasing(owner, engine, pilot, role, dt)) return;
  } else if (h.eaten < 0.9) return;
  h.meals++;
  h.mood = first ? 'quiet' : 'hot';
  h.beat = first ? 'tin' : 'return';
  bus.emit('pilot:xpEarned', { xp: first ? 3 : 6, source: 'engine' });
  if (!first) owner.registry.get('runSession')._fitAdventureRank(SWARM_SHOVE_CARD_ID);
  if (first) {
    addSalvage(state, 'cmdty_ore_goldium', 1);
  }
}

function openCasing(owner, engine, pilot, role, dt) {
  const { state, bus } = owner;
  const h = state.onboarding.hour;
  const lid = find(state, 'casing');
  const winch = role === 'casing' && state.input.actions.reelDelta < 0;
  const evidence = { tick: state.tick, kind: 'salvage' };
  if (!winch) h.stroke = 0;
  else if (h.stroke >= 0) {
    h.stroke += dt;
    if (h.stroke >= 3.5) {
      h.stroke = -1;
      h.pulls++;
      h.kick = state.simTime;
      bus.emit('audio:cue', { id: h.pulls === 3 ? 'sfx_whip_snap' : 'sfx_tether_strain_creak', position: engine.pos });
    }
  }
  const spin = state.simTime - h.kick < 1 ? 1.3 : 0.16;
  queuePhysicsTorqueImpulse(engine, { x: 0, y: engine.physicsBody.inertiaY * (spin - engine.angVel) * dt, z: 0 }, evidence);
  if (h.pulls < 3 && h.eaten < 40) {
    if (lid) {
      const gap = 18 + h.pulls * 3 + h.eaten / 15;
      const force = (axis, sign) => lid.mass * dt * (20 * (engine.pos[axis] + sign * gap - lid.pos[axis]) - 8 * lid.vel[axis]);
      queuePhysicsImpulse(lid, { x: force('x', -1), y: 0, z: force('z', 1) }, evidence);
    }
    return false;
  }
  const a = Math.atan2(pilot.pos.z - engine.pos.z, pilot.pos.x - engine.pos.x) + 0.85;
  const tin = wreck(owner, 'tin', 'Cash tin', offset(engine.pos, 23 * Math.cos(a), 23 * Math.sin(a)), 2, 4);
  if (!tin) return false;
  queuePhysicsTorqueImpulse(tin, { x: 0, y: 38, z: 0 }, evidence);
  queuePhysicsImpulse(tin, { x: 28 * Math.cos(a), y: 0, z: 28 * Math.sin(a) }, evidence);
  if (lid) queuePhysicsImpulse(lid, { x: -240, y: 0, z: 160 }, evidence);
  return true;
}
