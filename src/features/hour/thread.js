import { SF_DEV } from '../../core/devMode.js';
import { stampHaulWreck } from '../../combat/haulState.js';
import { marketRowsFor } from '../../economy/marketModel.js';
import { addSalvage } from '../../systems/cargo.js';
import { makeEnemySpawnSpec } from '../../systems/enemySpawnSpec.js';

const HOME = 'sector_helios_prime';
const BERTH = 'station_helios';
const PARTS = ['mod_hull_patch_kit_s', 'mod_shield_liner_s', 'mod_veil_step'];
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const offset = (p, x, z) => ({ x: p.x + x, z: p.z + z });
const find = (state, role) => state.entityList.find(e => e.alive && e.data?.hourRole === role);
const port = state => state.entityList.find(e => e.alive && e.data?.stationId === BERTH && e.type === 'station');

// The existing onboarding section owns this alternative route. v1 and v2 are
// ordinary campaigns, including a v2 rail loaded over a running hour.
export function migrateHour(row) {
  if (!SF_DEV || row?.version !== 3 || !row.hour) return null;
  const h = row.hour;
  if (!['lean', 'meal', 'berth', 'job', 'tow', 'raid', 'feed', 'return', 'wall', 'beyond'].includes(h.beat)) return null;
  return { ...h, shoves: h.shoves ?? 0, delay: h.delay ?? null };
}

function wreck(owner, role, name, pos, mass, radius) {
  return owner.helpers.spawnEntity({
    type: 'wreck', team: 0, pos, vel: { x: 0, z: 0 }, radius, mass, hull: 360, hullMax: 360,
    physicsBody: { schemaVersion: 1, dynamic: true, shape: 'ball', radius, mass,
      inertiaY: mass * radius ** 2 / 2, revision: 0 },
    data: { hourRole: role, homeSectorId: HOME, name, scanLabel: name, parentType: 'ship',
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
  const start = state.entities.get(state.playerId).pos;
  state.onboarding = { active: false, finished: true, hour: {
    beat: 'lean', mood: 'hungry', meals: 0, eaten: 0, shoves: 0, delay: null,
    first: offset(start, 1768, -1768),
  } };
  stage(owner);
}

// Entity IDs change on Continue. Keep positions and the live line in the
// ordinary entity and combat sections. Only the haul stamp is process-local.
function stage(owner) {
  const { state } = owner;
  const h = state.onboarding.hour;
  if (state.world.currentSectorId !== HOME) return;
  if (['lean', 'meal'].includes(h.beat) && !find(state, 'engine')) {
    wreck(owner, 'engine', 'Stripped hauler', h.first, 54, 16);
  }
  const station = port(state);
  if (!station) return;
  if (['job', 'tow', 'raid', 'feed', 'return'].includes(h.beat)) {
    const load = find(state, 'load') || wreck(owner, 'load', 'Berth 9 • blocked intake', offset(station.pos, 2400, 0), 42, 12);
    markLoad(state, load);
  }
  if (h.beat === 'wall') {
    for (const [i, id] of PARTS.entries()) {
      if (!find(state, id)) wreck(owner, id, id, offset(station.pos, station.radius + 90, (i - 1) * 55), 4, 5);
    }
  }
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
    const fuel = marketRowsFor(state, BERTH).cmdty_fuel_cells;
    const bill = 180 + Math.round(fuel?.lastBuy || 97);
    const paid = Math.min(state.player.credits, bill);
    bank.chargeCredits(paid, 'service:berth');
    h.note = bank._fileDebt(bill - paid);
    h.beat = 'job';
    stage(owner);
  });
  on('entity:killed', (h, p) => {
    if (h.beat !== 'raid') return;
    const target = state.entities.get(p.id);
    if (target?.data?.hourRole !== 'raider' && !(p.targetHostileToPlayer && p.killerId === state.playerId)) return;
    h.core = offset(target?.pos || p.pos, 0, 0);
    h.beat = 'feed';
    h.eaten = 0;
  });
  on('haul:sold', (h, p) => {
    if (!p.hourLoad) return;
    if (h.note && state.player.debt) registry.get('economy').handleService({ type: 'settle', amount: h.note });
    h.beat = 'wall';
    stage(owner);
  });
}

export function stepHour(owner, dt) {
  const { state, bus } = owner;
  const h = state.onboarding.hour;
  const pilot = state.entities.get(state.playerId);
  if (!pilot?.alive || state.world.currentSectorId !== HOME) return;
  const held = state.player.tether?.active && state.entities.get(state.player.tether.targetId);
  if (h.beat === 'wall' && PARTS.includes(held?.data.hourRole)) {
    const defId = held.data.hourRole;
    if (!owner.registry.get('ships').grantModule({ defId, reason: 'wreck-wall' })) return;
    h.part = defId;
    h.beat = 'beyond';
    h.mood = 'curious';
    for (const id of PARTS) {
      const body = find(state, id);
      if (body) owner.helpers.removeEntity(body.id);
    }
    return;
  }
  if (h.beat === 'job' && held?.data.hourRole === 'load') h.beat = 'tow';
  if (h.beat === 'tow' && held?.data.hourRole === 'load' && distance(held.pos, port(state).pos) <= 1200) {
    for (const side of [-1, 1]) {
      const spec = makeEnemySpawnSpec('wasp_swarmer', 1, offset(pilot.pos, -240, side * 55));
      Object.assign(spec.data.ai, { spawnContext: 'encounter', huntPlayer: true, forcePlayerTarget: true });
      spec.data.hourRole = 'raider';
      owner.helpers.spawnEntity(spec);
    }
    h.beat = 'raid';
    h.mood = 'watchful';
  }
  if (!['lean', 'meal', 'feed'].includes(h.beat)) return;
  const first = h.beat !== 'feed';
  const engine = first ? find(state, 'engine') : null;
  const target = first ? engine?.pos : h.core;
  if (!target || distance(pilot.pos, target) > (first ? 75 : 320)) return;
  if (first) h.beat = 'meal';
  h.mood = 'eating';
  h.eaten += dt;
  if (h.eaten < (first ? 33 : 0.9)) return;
  h.meals++;
  h.mood = first ? 'quiet' : 'hot';
  h.beat = first ? 'berth' : 'return';
  bus.emit('pilot:xpEarned', { xp: first ? 3 : 6, source: 'engine' });
  if (first) {
    addSalvage(state, 'cmdty_ore_goldium', 1);
    bus.emit('economy:grantCredits', { amount: 41, reason: 'cash_tin' });
  }
}
