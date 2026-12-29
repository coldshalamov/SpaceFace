import test from 'node:test';
import assert from 'node:assert/strict';
import { ObjectiveKind } from '../src/ai/contracts.js';
import { ActivityKind, RulesOfEngagement, normalizeActivity } from '../src/ai/doctrine.js';
import { witnessLineOfSight } from '../src/combat/lineOfSight.js';
import * as L from '../src/core/battle/battleLayout.js';
import { createLightTable } from '../src/core/battle/lightTable.js';
import { createPackFront } from '../src/core/battle/packFront.js';
import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { PASSAGE_BY_SECTOR, passagePoint } from '../src/data/flightPassages.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { SECTORS } from '../src/data/sectors.js';
import { WEAPON_BY_ID, npcWeaponDef } from '../src/data/weapons.js';
import { VAULT_BY_SECTOR } from '../src/data/wreckVaults.js';
import { actions } from '../src/systems/actions.js';
import { applyAIFiringIntent } from '../src/systems/aiFireIntent.js';
import { combat } from '../src/systems/combat.js';
import { mines } from '../src/systems/mines.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { weapons } from '../src/systems/weapons.js';
import { world } from '../src/systems/world.js';
import { materializePassage } from '../src/world/flightPassageLayout.js';

const catapult = PASSAGE_BY_SECTOR.sector_kepler_scar;
const quarry = VAULT_BY_SECTOR.sector_pallas_drift;
const ward = VAULT_BY_SECTOR.sector_io_reach;
const def = WEAPON_BY_ID.get('wpn_pulse_laser_s');

async function mount(t, site, x, z, y = 0) {
  const sim = createSimulation({ seed: 42, systems: [actions, physics, combat, mines, weapons, world],
    updateOrder: [actions, physics, combat, mines] });
  const { registry, state, bus } = sim;
  t.after(() => { registry.get('physics')._disableSg02DynamicAuthority(); sim.dispose(); });
  const pos = (x, z) => sectorLocalToGlobalForSector(passagePoint(site, x, z), site.sectorId);
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.world.currentSectorId = site.sectorId;
  const owner = registry.get('world');
  const active = state.world.activeSector = owner._emptySectorBag();
  const pilot = sim.spawn(makeShipEntitySpec(NEW_GAME.shipId, {
    isPlayer: true, team: 0, player: state.player, factionId: 'faction_free', pos: pos(x, z),
  }));
  state.playerId = pilot.id;
  pilot.pos.y = y;
  pilot._chaseFlight = y !== 0;
  materializePassage(owner, SECTORS.find(s => s.id === site.sectorId), active);
  bus.flush();
  assert.equal(await registry.get('physics').prepareBackend(state, {}), true);
  const hits = [], damage = [], blasts = [];
  bus.on('projectile:hit', e => hits.push(e.targetId));
  bus.on('combat:damage', e => damage.push([e.attackerId, e.targetId, e.applied]));
  bus.on('mines:detonated', e => blasts.push([e.mineId, e.targetId]));
  const place = (x, z) => registry.get('mines').placeMine({
    pos: pos(x, z), ownerId: 'jackal', team: 1, armDelayS: 0, telegraph: false,
  });
  return { sim, registry, state, pos, pilot, site, hits, damage, blasts, place };
}

function gunner({ sim, registry, state, pos, pilot, site }, x, z, y = 0) {
  const spec = makeShipEntitySpec('ship_kestrel', {
    team: 1, factionId: 'faction_pirates', rot: site.rot + Math.PI / 2, pos: pos(x, z),
  });
  const mount = { ...npcWeaponDef(def), defId: def.id, slotIndex: 0, gimbalArc: 1.2 };
  spec.data.weapons = [mount];
  spec.data.ai = { passive: false, lawful: false, forcePlayerTarget: true, hostileTeams: [0],
    motive: 'cargo_extortion', engagementTrigger: 'explicit_refusal', zoneId: 'zone_' + site.id,
    approachTelegraph: 'engine_flare', noFireResponseWindowS: 1, combatDoctrineId: 'ranged_disengager',
    activity: normalizeActivity({ kind: ActivityKind.ATTACK_RUN, reason: 'pursuit',
      anchor: spec.pos, leashRadius: 2200, startedTick: 0 }), roe: RulesOfEngagement.WEAPONS_FREE };
  const ship = sim.spawn(spec);
  ship.pos.y = y;
  sim.runTicks(60); // Respect the approach telegraph before entering the fire window.
  applyAIFiringIntent({ entityId: ship.id,
    directive: { objective: { kind: ObjectiveKind.FOCUS, targetId: pilot.id, targetObserved: true,
      reason: 'combat_doctrine:ranged_disengager:fire_window' } },
    action: { actionId: 'action_burst' },
    combatDoctrine: { doctrineId: 'ranged_disengager', phase: 'fire_window',
      fireWindow: true, cycle: 1, phaseStartedTick: 0 },
  }, state);
  const intent = ship.data.intent;
  function shoot() {
    const guns = registry.get('weapons');
    guns.update(1 / 60, state);
    assert.equal(state.entityList.filter(e => e.type === 'projectile' && e.alive).length, intent.fire ? 1 : 0);
    // A refusal must also stand up to an independently released control shot.
    if (!intent.fire) guns._serviceProjectileWeapon(ship, mount, def, false, 100,
      1 / 60, state, intent.aimAngle, null);
    sim.runTicks(30);
  }
  return { ship, intent, shoot };
}

for (const [site, x, z] of [[catapult, -80, 0], [quarry, -85, -87], [ward, -70, -110]]) {
  // Hovering below Lockjaw's wider conveyor is still screened from the entrance.
  for (const [from, y, to, clear] of [[0, 0, 48, false], [0, -45, 48, false], [-45, -45, 48, true], [0, -45, 0, site !== quarry]]) {
    test(site.name + ' NPC pulse from Y ' + from + ' to Y ' + y + ' at Z ' + to, async t => {
      const room = await mount(t, site, x, z + to, y);
      const { ship, intent, shoot } = gunner(room, x, z - 71, from);
      assert.equal(witnessLineOfSight(room.state, ship, room.pilot.pos, [room.pilot.id]), false);
      shoot();
      if (!clear) {
        assert.equal(intent.fireBlockReason, 'line_of_sight_blocked');
        assert.equal(room.hits.length, 1);
        assert.ok(room.state.world.dressing.rows.some(r => r.id === room.hits[0] && r.data.passageKeel));
        assert.deepEqual(room.damage, []);
      } else {
        assert.deepEqual(room.hits, [room.pilot.id]);
        assert.ok(room.damage.some(([a, b, d]) => a === ship.id && b === room.pilot.id && d > 0));
        assert.equal(intent.fire, true, intent.fireBlockReason);
      }
    });
  }
  test(site.name + ' screens a pilot from an enemy mine but admits an exposed drone', async t => {
    const room = await mount(t, site, x, z + 26);
    const mine = room.place(x, z - 26);
    room.sim.runTicks(4);
    assert.deepEqual(room.blasts, []);
    assert.equal(mine.alive, true);
    assert.deepEqual(room.damage, []);
    const drone = room.sim.spawn({ type: 'drone', team: 0, radius: 5, mass: 2, hull: 100, hullMax: 100,
      collides: true, pos: room.pos(x, z - 64), vel: { x: 0, z: 0 } });
    room.sim.runTicks(4);
    assert.deepEqual(room.blasts, [[mine.id, drone.id]]);
    assert.ok(room.damage.some(([, id, d]) => id === drone.id && d > 0));
  });
}

// Keep the real passage, mine update, Blood grid and damage path. Only the
// spawn positions and flight of these two-dimensional rows are scripted.
async function lightMine(t, thrown = false) {
  const room = await mount(t, catapult, -80, -150);
  const system = room.registry.get('mines');
  const mine = thrown ? room.place(-80, -26) : system.placeMine({
    pos: room.pos(-80, -26), ownerId: room.pilot.id, armDelayS: 0, telegraph: false,
  });
  const table = createLightTable({ kinds: { rows: [null, { HULL: 100, RADIUS: 6, MASS: 10 }] } });
  table.follow(mine.pos.x, mine.pos.z);
  table.F[L.F_GX] = table.F[L.F_GZ] = -L.CELL * table.world.caps.cols / 2;
  system.helpers.pack = createPackFront({ table: () => table, credited: id => id === room.pilot.id });
  const row = z => {
    const p = room.pos(-80, z);
    const slot = table.spawn(1, L.ENEMY, p.x, p.z);
    return { slot, id: `light:${slot}:${table.world.mark.GEN[slot]}` };
  };
  const sense = () => {
    table.world.call.grid();
    system.update(1 / 60, room.state);
    room.sim.bus.flush();
  };
  return { mine, row, table, sense, blasts: room.blasts };
}

test('a pilot mine passes over the nearer screened light ship to hit the exposed one', async t => {
  const { mine, row, table, sense, blasts } = await lightMine(t);
  const hidden = row(26); // 52 away, across the keel
  const exposed = row(-80); // 54 away, on the mine’s side
  sense();
  assert.deepEqual(blasts, [[mine.id, exposed.id]]);
  assert.equal(table.world.body.HULL[hidden.slot], 100);
  assert.equal(table.world.body.HULL[exposed.slot], 100 - mine.data.blastDamage);
  assert.equal(table.claimed(exposed.slot), true);
});

test('a pilot mine counts depth to the light flight plane before it can fire', async t => {
  const { mine, row, sense, blasts } = await lightMine(t);
  const light = row(-67);
  mine.pos.y = -45; // 41 in plan, more than 55 in space
  sense();
  assert.deepEqual(blasts, []);
  mine.pos.y = 0;
  sense();
  assert.deepEqual(blasts, [[mine.id, light.id]]);
});

test('an enemy mine needs a player-thrown light ship at contact depth', async t => {
  const { mine, row, table, sense, blasts } = await lightMine(t, true);
  const light = row(-38);
  table.push(light.slot, 40, 0, 1, false);
  sense();
  assert.deepEqual(blasts, [], 'an unclaimed flung ship is not the pilot’s throw');
  table.push(light.slot, 10, 0, 1, true);
  mine.pos.y = -15; // 12 in plan, more than 18 in space
  sense();
  assert.deepEqual(blasts, []);
  mine.pos.y = 0;
  sense();
  assert.deepEqual(blasts, [[mine.id, light.id]]);
  assert.equal(table.world.body.HULL[light.slot], 100 - mine.data.blastDamage);
});

for (const y of [0, -45]) {
  test('Inverted Catapult counts depth in an open mine approach at Y ' + y, async t => {
    const room = await mount(t, catapult, -80, -72, y);
    const mine = room.place(-80, -31);
    room.sim.runTicks(4);
    assert.deepEqual(room.blasts, y ? [] : [[mine.id, room.pilot.id]]);
    assert.equal(room.damage.length, y ? 0 : 1);
  });
}

test('Lockjaw stops the blast but never cancels a caught mine’s deadline', async t => {
  const room = await mount(t, quarry, -85, -52);
  const mine = room.place(-85, -122);
  assert.equal(room.registry.get('mines').handleMine(mine, true), true);
  room.sim.runTicks(89);
  assert.deepEqual(room.blasts, []);
  room.sim.runTicks(4);
  assert.deepEqual(room.blasts, [[mine.id, null]]);
  assert.deepEqual(room.damage, []);
});

test('a full-depth wall at the back of Lockjaw still blocks a submerged volley', async t => {
  const room = await mount(t, quarry, -100, 230, -45);
  const { intent, shoot } = gunner(room, -100, 117, -45);
  shoot();
  assert.equal(intent.fireBlockReason, 'line_of_sight_blocked');
  assert.equal(room.hits.length, 1);
  assert.ok(room.state.world.dressing.rows.some(r => r.id === room.hits[0] && r.data.vaultId === quarry.id
    && !r.data.passageKeel));
  assert.deepEqual(room.damage, []);
});

test('an enemy climbing above the Lockjaw back wall can see and hit a high pilot', async t => {
  const room = await mount(t, quarry, -100, 230, 91);
  const { intent, shoot } = gunner(room, -100, 117, 91);
  assert.equal(intent.fire, true, intent.fireBlockReason);
  shoot();
  assert.deepEqual(room.hits, [room.pilot.id]);
  assert.equal(room.damage.length, 1);
});

test('the ice near the Drowned Signal House screens fire at the bottom of a dive', async t => {
  const site = VAULT_BY_SECTOR.sector_nereid_shoal;
  const room = await mount(t, site, 141, -144, -68);
  const { intent, shoot } = gunner(room, 141, -271, -68);
  shoot();
  assert.equal(intent.fireBlockReason, 'line_of_sight_blocked');
  assert.equal(room.hits.length, 1);
  assert.ok(room.state.world.dressing.rows.some(r => r.id === room.hits[0] && r.data.vaultBulkhead));
  assert.deepEqual(room.damage, []);
});

test('a pilot can duck behind the Ice Breakwater or sink below the same floe to exchange fire', async t => {
  const site = PASSAGE_BY_SECTOR.sector_veil_nebula;
  for (const y of [-12, -50]) {
    const room = await mount(t, site, 170, -86, y);
    const { intent, shoot } = gunner(room, 170, -206, y);
    shoot();
    if (y === -12) {
      assert.equal(intent.fireBlockReason, 'line_of_sight_blocked');
      assert.equal(room.hits.length, 1);
      assert.ok(room.state.world.dressing.rows.some(r => r.id === room.hits[0] && r.data.passageStoneScale));
      assert.deepEqual(room.damage, []);
    } else {
      assert.equal(intent.fire, true, intent.fireBlockReason);
      assert.deepEqual(room.hits, [room.pilot.id]);
      assert.equal(room.damage.length, 1);
    }
  }
});
