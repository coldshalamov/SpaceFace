import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import { primeCoreRows } from './helpers/primeCoreRows.js';
import { buildStepSpatialQuery, queryStepCandidates, syncStepSpatialQuery, STEP_MASK } from '../src/core/spatialQuery.js';
import { queryPhysicalBodies } from '../src/combat/physicalEffects.js';
import { asteroidFieldCollisionRadiusBound, ensureAsteroidField, insertAsteroidFieldRock } from '../src/world/asteroidField.js';
import { weapons, weaponConeContainsBody } from '../src/systems/weapons.js';
import { combat } from '../src/systems/combat.js';
import { bombs } from '../src/systems/bombs.js';
import { economy } from '../src/systems/economy.js';
import { ships, buildSlotList } from '../src/systems/ships.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import { survivalDraft, CRUCIBLE_PURCHASE_SPEND_REASON } from '../src/systems/survivalDraft.js';
import { resetCrucibleMetaForTests } from '../src/systems/survivalRecords.js';
import { WEAPONS } from '../src/data/weapons.js';
import { SHIPS } from '../src/data/ships.js';
import { TECH_NODES } from '../src/data/tech.js';
import { BOMB_DEFS } from '../src/data/bombs.js';
import { STATUS_DEFS } from '../src/data/combatDefs.js';
import { GUN_FAMILIES, gunFamilyOf } from '../src/data/gunFamilies.js';
import { arsenalIdentity } from '../src/data/arsenalIdentity.js';
import { SWARM_BOMB_OFFERS, SWARM_DRAFT_OFFERS } from '../src/data/swarmDraft.js';
import { SURVIVAL_DRAFT_OFFERS, offerDraft, swarmPurchasePrice, swarmTierPrice } from '../src/data/survivalDraft.js';

const ID = 'wpn_flamethrower_s';
const DT = 1 / 60;
const definition = (id) => WEAPONS.find((row) => row.id === id);
const flame = definition(ID);

test('D6: flamethrower carries the authored cone, cadence, burn and autocannon impulse fraction', () => {
  const auto = definition('wpn_autocannon_s');
  for (const key of ['slotType', 'size', 'tier', 'mass', 'price']) assert.equal(flame[key], auto[key], key);
  assert.equal(flame.range, 220);
  assert.equal(flame.coneHalfAngleDeg, 30);
  assert.equal(60 / flame.rof, 6);
  assert.equal(flame.damageType, 'thermal');
  assert.deepEqual(flame.statuses, [{ id: 'status_burning', stacks: 1 }]);
  assert.equal(flame.impulsePerHit, auto.impulsePerHit * 0.15);
  assert.ok(GUN_FAMILIES.includes('flame'));
  assert.equal(gunFamilyOf(ID), 'flame');
  assert.equal(arsenalIdentity(ID).glyph, 'flame');
});

test('D6: sustained full-payload DPS times range lies between the two existing small guns', () => {
  const auto = definition('wpn_autocannon_s'), pulse = definition('wpn_pulse_laser_s');
  const burn = STATUS_DEFS.find(row => row.id === 'status_burning');
  const burnDps = burn.periodic.packet.channels.thermal * (60 / burn.periodic.everyTicks) * burn.stacking.maxStacks;
  const score = (def) => (def.dmg * def.rof
    + (def.statuses?.some(row => row.id === burn.id) ? burnDps : 0)) * def.range;
  assert.equal(flame.dps, flame.dmg * flame.rof);
  assert.equal(flame.dmg, 3, 'the requested direct damage already satisfies the full-payload budget');
  assert.equal(burnDps, 24, 'steady state means maintained three-stack burning after ramp-up');
  assert.equal(score(auto), 11520);
  assert.equal(score(flame), 11880);
  assert.equal(score(pulse), 13200);
  assert.ok(score(auto) < score(flame) && score(flame) < score(pulse));
});

test('D6: the real Swarm pool admits flame alongside autocannon at the same tier and price', () => {
  const auto = definition('wpn_autocannon_s');
  const flameOffer = SWARM_DRAFT_OFFERS.find((row) => row.defId === ID);
  const autoOffer = SURVIVAL_DRAFT_OFFERS.find((row) => row.defId === auto.id);
  assert.ok(flameOffer && autoOffer);
  assert.equal(flameOffer.fromWave, autoOffer.fromWave);
  assert.equal(flameOffer.kind, autoOffer.kind);
  assert.equal(swarmPurchasePrice(ID), swarmPurchasePrice(auto.id));
  const hull = SHIPS.find((row) => row.id === 'ship_hornet');
  const draft = offerDraft({ hullId: hull.id, fittings: Array(buildSlotList(hull).length).fill(null),
    seed: 44, wave: 1, count: 1000, ruleset: 'swarm' });
  assert.ok(draft.ok);
  assert.ok(draft.offers.some((row) => row.defId === ID));
  assert.ok(draft.offers.some((row) => row.defId === auto.id));
});

test('D6: cone geometry includes its exact 220 WU / 30 degree boundary and hull intersection', () => {
  const origin = { x: 0, z: 0 };
  const contains = (x, z, radius = 0) => weaponConeContainsBody(origin, 0, 220, 30, { pos: { x, z }, radius });
  assert.equal(contains(220, 0), true);
  assert.equal(contains(220.01, 0), false);
  assert.equal(contains(224, 0, 4), true);
  assert.equal(contains(224.01, 0, 4), false);
  assert.equal(contains(100 * Math.cos(Math.PI / 6), 50), true);
  assert.equal(contains(100 * Math.cos(30.01 * Math.PI / 180), 100 * Math.sin(30.01 * Math.PI / 180)), false);
  assert.equal(contains(-100, 0), false);
});

function combatWorld() {
  const state = createGameState(9032), bus = createBus(), helpers = {};
  state.mode = 'flight';
  const ctx = { state, bus, helpers, registry: { get() { return null; } } };
  Object.create(core).init(ctx);
  const gun = Object.create(weapons), fight = Object.create(combat);
  gun.init(ctx); fight.init(ctx);
  const ship = helpers.spawnEntity({ type: 'ship', pos: { x: 0, z: 0 }, radius: 6, mass: 12,
    hull: 400, hullMax: 400, cap: 4000, capMax: 4000, capRegen: 0, collides: true, team: 0, rot: 0,
    data: { weapons: [{ defId: ID, slotIndex: 0 }] } });
  state.playerId = ship.id; ship.isPlayer = true;
  const origin = gun._muzzle(ship, ship.data.weapons[0], 0);
  const target = (x, z, type = 'ship', team = 1) => helpers.spawnEntity({
    type, pos: { x: origin.x + x, z: origin.z + z }, radius: 2, mass: 12, team,
    hull: 5000, hullMax: 5000, shield: 0, shieldMax: 0, shieldRegen: 0, armorFlat: 0,
    cap: 0, capMax: 0, collides: true, rot: 0, data: {},
  });
  const tick = (fire = true) => {
    primeCoreRows(state);
    state.input.fire = fire; state.input.aimAngle = 0;
    fight.kernel.prePhysics(DT);
    gun.update(DT, state);
    fight.update(DT, state);
    state.simTime += DT; state.tick++;
  };
  return { state, bus, ship, target, tick, helpers, gun };
}

test('D6: real weapon shots hit the whole cone every six ticks and ignite a loose rock', () => {
  const w = combatWorld();
  const front = w.target(100, 0), flank = w.target(100, 50);
  const side = w.target(100, 100), far = w.target(230, 0), behind = w.target(-100, 0);
  const ally = w.target(80, -10, 'drone', 0), rock = w.target(140, -50, 'asteroid', null);
  ally.ownerId = w.ship.id;
  const fired = [];
  w.bus.on('combat:fire', (event) => { if (event.weaponId === ID) fired.push(event.tick); });
  w.tick();
  assert.ok(front.hull < front.hullMax && flank.hull < flank.hullMax, 'one shot hits both in-cone hulls');
  for (const target of [side, far, behind, ally]) assert.equal(target.hull, target.hullMax);
  w.tick(false); // the existing damage route applies scheduled statuses on the next tick
  const burn = (entity) => w.state.combat.entities[String(entity.id)]?.statuses?.status_burning;
  assert.equal(burn(front)?.stacks, 1);
  assert.equal(burn(flank)?.stacks, 1);
  assert.equal(burn(rock)?.stacks, 1, 'normal hits can ignite an asteroid without passive flammability');
  for (let i = 2; i <= 24; i++) w.tick();
  assert.deepEqual(fired, [0, 6, 12, 18, 24]);
  assert.equal(burn(front)?.stacks, 3);
  assert.equal(burn(rock)?.stacks, 3);
});

test('D6: the real cone reaches a rock collision hull beyond its visual-radius broad phase', () => {
  for (const compact of [false, true]) {
    const w = combatWorld();
    const spec = { type: 'asteroid', pos: { x: 300, z: 0 }, vel: { x: 0, z: 0 },
      radius: 70, mass: 400, hull: 5000, hullMax: 5000, collides: true,
      data: { typeId: 'ast_crystalline' } };
    const rock = compact ? insertAsteroidFieldRock(w.state, spec)
      : w.helpers.spawnEntity({ ...spec, physicsBody: { schemaVersion: 1, radius: 108.5,
        mass: 400, inertiaY: 2000, dynamic: true } });
    // No legacy hash: combatWorld's tick() primes the shared step grid via
    // primeCoreRows before the cone consumer runs. The default physical query
    // below runs before that first tick, deliberately unpublished.
    const origin = w.gun._muzzle(w.ship, w.ship.data.weapons[0], 0);
    assert.equal(weaponConeContainsBody(origin, 0, 220, 30, rock), true);
    assert.equal(queryPhysicalBodies(w.state, origin, 220, w.helpers).some((row) => row.id === rock.id), false,
      'default physical-effect queries retain their prior visual-radius admission');
    w.tick(); w.tick(false);
    const live = w.state.entities.get(rock.id);
    assert.ok(live, `${compact ? 'compact' : 'live'} rock was reached by the real weapon`);
    assert.equal(live.physicsBody.radius, 108.5);
    assert.equal(w.state.combat.entities[rock.id]?.statuses?.status_burning?.stacks, 1);
  }
});

test('D6: collision query bounds track collider-only updates and rebuild from an older saved field', () => {
  const rock = { id: 8, alive: true, collides: true, pos: { x: 300, z: 0 }, radius: 70,
    physicsBody: { radius: 70 } };
  const gridState = { tick: 1, simTime: 0, entities: new Map([[rock.id, rock]]), entityList: [rock] };
  buildStepSpatialQuery(gridState);
  const strikeNear = () => queryStepCandidates(gridState, { x: 400, z: 0 }, 10, [],
    STEP_MASK.ENTITIES | STEP_MASK.COLLISION_FOOTPRINT);
  assert.equal(strikeNear().includes(rock), false, 'a 70wu collider cannot strike 100wu away');
  rock.physicsBody.radius = 108.5;
  syncStepSpatialQuery(gridState);
  assert.equal(strikeNear().includes(rock), true, 'unchanged visual membership still refreshes the collider reach');
  rock.alive = false;
  assert.equal(strikeNear().includes(rock), false, 'teardown drops the rock from strike candidates');
  const state = createGameState(91);
  insertAsteroidFieldRock(state, { pos: { x: 300, z: 0 }, radius: 70, data: { typeId: 'ast_crystalline' } });
  const saved = JSON.parse(JSON.stringify(state.world.asteroidField));
  const restored = createGameState(91);
  restored.world.asteroidField = saved;
  ensureAsteroidField(restored);
  assert.equal(asteroidFieldCollisionRadiusBound(restored), 108.5);
  // The live query reads the maintained bound; it never walks the saved field again per shot.
  restored.world.asteroidField.rocks[Symbol.iterator] = () => { throw new Error('unexpected field scan'); };
  assert.equal(asteroidFieldCollisionRadiusBound(restored), 108.5);
});

function swarmArmory() {
  resetCrucibleMetaForTests();
  const state = createGameState(90210), bus = createBus(), helpers = {};
  const owners = Object.fromEntries(Object.entries({ economy, ships, runSession, survivalRun,
    survivalDraft, bombs }).map(([name, owner]) => [name, Object.create(owner)]));
  const ctx = { state, bus, helpers, registry: { get: (name) => owners[name] || null } };
  owners.economy.init(ctx); owners.ships.init(ctx);
  owners.economy.newGame(); owners.ships.newGame();
  state.player.researchedNodes = TECH_NODES.map((node) => node.id);
  owners.ships.buyShip({ defId: 'ship_hornet', grant: true, setActive: true });
  const player = { id: state.nextEntityId++, alive: true, pos: { x: 0, z: 0 }, type: 'ship', hull: 200, hullMax: 200 };
  state.entities.set(player.id, player); state.entityList.push(player); state.playerId = player.id;
  owners.runSession.init(ctx); owners.survivalRun.init(ctx); owners.survivalDraft.init(ctx); owners.bombs.init(ctx);
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: 90210, arenaId: 'helios_core' });
  const transition = (expectedPhase, nextPhase) => bus.emit('run:transitionRequested', { expectedPhase, nextPhase, reason: 'test', tick: 0 });
  transition('loadout', 'arena_intro'); transition('arena_intro', 'wave_intro');
  transition('wave_intro', 'active'); transition('active', 'cleanup');
  state.run.wave = 10;
  bus.emit('run:awardRequested', { credits: 4000, reason: 'round_loot' });
  transition('cleanup', 'refit');
  assert.equal(state.run.phase, 'refit');
  return { state, bus, owners };
}

test('D6: thermite stays unchanged and its paid Swarm offer loads the existing bomb rack once', () => {
  const def = BOMB_DEFS.bomb_thermite;
  assert.equal(def.radius, 104);
  assert.deepEqual(def.statuses, [{ id: 'status_burning', stacks: 2 }]);
  const authored = SWARM_BOMB_OFFERS.find((row) => row.id === def.id);
  assert.equal(authored.tier, BOMB_DEFS.bomb_frag.unlockTier);
  const w = swarmArmory(), draft = w.owners.survivalDraft;
  const row = draft.currentOffers().find((entry) => entry.id === authored.offerId);
  assert.ok(row?.available, 'the actual Swarm shop exposes a buyable thermite magazine');
  assert.equal(row.price, swarmTierPrice(BOMB_DEFS.bomb_frag.unlockTier));
  const credits = w.state.run.credits;
  const displaced = { ...w.state.bombs.rack.cells[row.payloadSocketIndex] };
  const priorStock = w.state.bombs.stock[displaced.id] || 0;
  assert.equal(draft.resolvePick({ offerId: row.id }), true);
  assert.equal(w.state.run.credits, credits - row.price);
  assert.deepEqual(w.state.bombs.rack.cells[row.payloadSocketIndex], { id: def.id, count: def.magazine });
  assert.equal(w.state.bombs.stock[displaced.id], priorStock + displaced.count, 'replaced ordnance returns to stock');
  const saved = JSON.stringify(w.owners.bombs.serialize());
  w.bus.emit('run:spent', { reason: CRUCIBLE_PURCHASE_SPEND_REASON, credits: row.price });
  assert.equal(JSON.stringify(w.owners.bombs.serialize()), saved, 'a duplicate receipt cannot grant another magazine');
  assert.equal(draft.currentOffers().find((entry) => entry.id === row.id).available, false);
  assert.equal(def.radius, 104);
  assert.deepEqual(def.statuses, [{ id: 'status_burning', stacks: 2 }]);
});
