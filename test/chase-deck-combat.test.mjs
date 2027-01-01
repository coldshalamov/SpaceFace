// Side-by-side bolts at depth. The row is laid out level with the muzzle, so the steel that trims
// it has to be at that height too: a beam overhead leaves it alone, a post alongside does not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compileAttackSpec } from '../src/combat/attackSpec.js';
import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { PASSAGE_BY_SECTOR, passagePoint } from '../src/data/flightPassages.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { SECTORS } from '../src/data/sectors.js';
import { WEAPON_BY_ID } from '../src/data/weapons.js';
import { actions } from '../src/systems/actions.js';
import { combat } from '../src/systems/combat.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { weapons } from '../src/systems/weapons.js';
import { world } from '../src/systems/world.js';
import { materializePassage } from '../src/world/flightPassageLayout.js';

const gun = WEAPON_BY_ID.get('wpn_pulse_laser_s');
const spec = rank => compileAttackSpec({ weapon: gun, modifiers: [['mod_twin_mount', rank]] }).spec;

function fly(ship, y) {
  ship.pos.y = ship.prevPos.y = y;
  ship._chaseFlight = y !== 0;
}

// Fire one volley. Return how far each bolt starts from the barrel, across the line of fire.
function volley(sim, ship, rank, dir = 0) {
  const { state, registry } = sim;
  const guns = registry.get('weapons');
  const mount = { ...gun, defId: gun.id };
  const from = guns._muzzle(ship, mount, dir);
  const old = new Set(state.entityList.filter(e => e.type === 'projectile'));
  guns._emitProjectileVolley(ship, mount, gun, dir, null, false, state, spec(rank));
  const bolts = state.entityList.filter(e => e.type === 'projectile' && !old.has(e));
  for (const b of bolts) assert.equal(b.pos.y, bolts[0].pos.y, 'the row is level');
  return bolts.map(b => Math.round((b.pos.z - from.z) * Math.cos(dir) - (b.pos.x - from.x) * Math.sin(dir)));
}

function range(t) {
  const sim = createSimulation({ seed: 91, systems: [weapons, physics, combat] });
  t.after(() => sim.dispose());
  sim.state.mode = 'flight';
  const ship = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 } });
  sim.state.playerId = ship.id;
  const muzzle = sim.registry.get('weapons')._muzzle(ship, { ...gun, defId: gun.id }, 0);
  const post = (lateral, y) => {
    const body = sim.spawn({ type: 'station', radius: 3, collides: true,
      pos: { x: muzzle.x, z: muzzle.z + lateral } });
    body.pos.y = body.prevPos.y = y;
  };
  return { sim, ship, post };
}

test('a post on the flight plane leaves a deep row whole, and a post at its own depth trims it', t => {
  const above = range(t);
  fly(above.ship, -45);
  above.post(24, 0);
  assert.deepEqual(volley(above.sim, above.ship, 3), [-24, -8, 8, 24]);

  const beside = range(t);
  fly(beside.ship, -45);
  beside.post(16, -45);
  assert.deepEqual(volley(beside.sim, beside.ship, 3), [-24, -8, 8]);
});

test('a deep volley leaves nothing behind for the next overhead one', t => {
  const fresh = range(t);
  fresh.post(16, 0);
  const expected = volley(fresh.sim, fresh.ship, 3);
  assert.deepEqual(expected, [-24, -8, 8]);

  const used = range(t);
  used.post(16, 0);
  fly(used.ship, -45);
  volley(used.sim, used.ship, 3);
  fly(used.ship, 0);
  assert.deepEqual(volley(used.sim, used.ship, 3), expected);
});

test('a pilot hovering under a real passage beam fires every barrel he paid for', async t => {
  const site = PASSAGE_BY_SECTOR.sector_kepler_scar;
  const sim = createSimulation({ seed: 42, systems: [actions, physics, combat, weapons, world],
    updateOrder: [actions, physics, combat] });
  const { registry, state, bus } = sim;
  t.after(() => { registry.get('physics')._disableSg02DynamicAuthority(); sim.dispose(); });
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.world.currentSectorId = site.sectorId;
  const owner = registry.get('world');
  const active = state.world.activeSector = owner._emptySectorBag();
  const pilot = sim.spawn(makeShipEntitySpec(NEW_GAME.shipId, { isPlayer: true, team: 0, player: state.player,
    factionId: 'faction_free', pos: sectorLocalToGlobalForSector(passagePoint(site, -80, 0), site.sectorId) }));
  state.playerId = pilot.id;
  materializePassage(owner, SECTORS.find(s => s.id === site.sectorId), active);
  bus.flush();
  assert.equal(await registry.get('physics').prepareBackend(state, {}), true);
  sim.runTicks(1);
  const beam = state.world.dressing.rows.filter(r => r.data.passageKeel > 0)
    .sort((a, b) => Math.hypot(a.pos.x - pilot.pos.x, a.pos.z - pilot.pos.z)
      - Math.hypot(b.pos.x - pilot.pos.x, b.pos.z - pilot.pos.z))[0];
  pilot.pos.x = pilot.prevPos.x = beam.pos.x;
  pilot.pos.z = pilot.prevPos.z = beam.pos.z;
  pilot.rot = site.rot + Math.PI / 2;
  fly(pilot, -(beam.data.passageKeel + 12));
  // The row starts at the gun tip, ahead of the hull. Put the tip itself under the steel.
  const tip = registry.get('weapons')._muzzle(pilot, { ...gun, defId: gun.id }, pilot.rot);
  pilot.pos.x = pilot.prevPos.x = pilot.pos.x + beam.pos.x - tip.x;
  pilot.pos.z = pilot.prevPos.z = pilot.pos.z + beam.pos.z - tip.z;
  assert.deepEqual(volley(sim, pilot, 1, pilot.rot), [-8, 8], `under ${beam.id}, keel ${beam.data.passageKeel}`);
  assert.deepEqual(volley(sim, pilot, 3, pilot.rot), [-24, -8, 8, 24]);
});
