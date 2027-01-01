// The haul in Adventure on real physics: F on the Rope, a free pilot, open space in Helios, real Rapier
// contacts and the real owners of what a dead ship leaves.
import assert from 'node:assert/strict';
import { createSimulation, SIM_DT } from '../../src/core/sim.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../../src/core/inputCapture.js';
import { physics } from '../../src/core/physics.js';
import { input } from '../../src/systems/input.js';
import { actions } from '../../src/systems/actions.js';
import { tumbleStates } from '../../src/systems/tumbleStates.js';
import { collisionConsequences } from '../../src/systems/collisionConsequences.js';
import { combat } from '../../src/systems/combat.js';
import { aftermathWrecks } from '../../src/systems/aftermathWrecks.js';
import { tetherGameplay } from '../../src/systems/tetherGameplay.js';
import { masslineThrow } from '../../src/systems/masslineThrow.js';
import { mining } from '../../src/systems/mining.js';
import { haul } from '../../src/systems/haul.js';
import { ships, makeShipEntitySpec } from '../../src/systems/ships.js';
import { cargo } from '../../src/systems/cargo.js';
import { economy } from '../../src/systems/economy.js';
import { makeEnemySpawnSpec } from '../../src/systems/enemySpawnSpec.js';

export const HELIOS = 'sector_helios_prime';

/** `extra` adds systems by where they stand in the schedule: before or after the haul. `run` starts a Swarm run. */
export async function adventure(t, { seed = 4, helm = [], before = [], after = [], at = { x: -900, z: -700 }, credits = 0, run = null } = {}) {
  const sim = createSimulation({ seed, systems: [input, ...helm, actions, tumbleStates, collisionConsequences, physics, combat,
    aftermathWrecks, tetherGameplay, masslineThrow, ships, cargo, mining, economy, ...before, haul, ...after] });
  const { state, registry, bus } = sim;
  const owner = registry.get('physics');
  t.after(() => { owner._disableSg02DynamicAuthority(); sim.dispose(); });
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.settings.gameplay.tutorialHints = false;
  state.world.currentSectorId = HELIOS;
  if (run) state.run = run;
  registry.get('ships').newGame();
  const owned = state.player.ownedShips[0];
  const pilot = sim.spawn(makeShipEntitySpec(owned.defId, { isPlayer: true, team: 0, pos: { ...at }, player: state.player, fittings: owned.fittings }));
  state.playerId = pilot.id;
  state.player.credits = credits;
  assert.ok(await owner.prepareBackend(state, { reset: true }));

  const heard = new Map();
  const log = name => {
    if (!heard.has(name)) { heard.set(name, []); bus.on(name, p => heard.get(name).push({ ...p, tick: state.tick })); }
    return heard.get(name);
  };
  for (const name of ['haul:grew', 'haul:burst', 'haul:dropped', 'haul:sold', 'economy:grantCredits', 'entity:killed', 'run:awardRequested']) log(name);

  const place = (x, z) => ({ x: pilot.pos.x + x, z: pilot.pos.z + z });
  const raider = (x, z, kind = 'wasp_swarmer', data = {}) => {
    const spec = makeEnemySpawnSpec(kind, 1, place(x, z));
    Object.assign(spec.data.ai, { spawnContext: 'encounter', forcePlayerTarget: true, huntPlayer: true });
    Object.assign(spec.data, { encounter: { id: 'test_raid' } }, data);
    return sim.spawn(spec);
  };
  const crate = (x, z, vel = { x: 0, z: 0 }) => sim.spawn({ type: 'payload', pos: place(x, z), vel, radius: 7, mass: 10, hull: 200, hullMax: 200,
    physicsBody: { schemaVersion: 1, mass: 10, radius: 7, inertiaY: 245, material: 'payload', dynamic: true, ccd: true, revision: 0 },
    data: { payloadType: 'freight' } });
  const rock = (x, z, vel = { x: 0, z: 0 }) => sim.spawn({ type: 'asteroid', pos: place(x, z), vel, radius: 9, mass: 30, hull: 40, hullMax: 40,
    physicsBody: { mass: 30, dynamic: true }, data: { typeId: 'ast_common_rock' } });

  const step = (n = 1) => { for (let i = 0; i < n; i++) sim.step(SIM_DT); };
  const send = event => registry.get('input').ingestLaneDomEvent(event);
  const key = code => { send(flightKeyDownDescriptor(state, { code }, () => null)); step(); send(flightKeyUpDescriptor({ code })); step(); };
  /** F with the pointer on `body`: the first press ropes it, the next lets go. */
  const rope = body => {
    const point = { ...body.pos, active: true, screenX: 750, screenY: 320 };
    send({ type: 'cursorProjection', ...point, tetherPointer: point });
    send(flightKeyDownDescriptor(state, { code: 'KeyF' }, () => point));
    step();
    send(flightKeyUpDescriptor({ code: 'KeyF' }));
    step();
  };
  const aboard = () => state.haul.ships.map(ship => state.entities.get(ship.id));
  /** Rope `core` with F and fly it, at `speed`, through each raider in turn until all of them are aboard. */
  const gather = (core, raiders, speed = 120) => {
    if (!(state.player.tether?.active && state.player.tether.targetId === core.id)) rope(core);
    assert.equal(state.player.tether.targetId, core.id, 'F puts it on the Rope');
    const from = state.haul.ships.length;
    for (const [i, ship] of raiders.entries()) {
      // The crew stops where the test put it: only the contact decides.
      for (let n = 0; n < 180 && state.haul.ships.length <= from + i; n++) {
        if (ship.alive) {
          const x = ship.pos.x - core.pos.x, z = ship.pos.z - core.pos.z, far = Math.hypot(x, z) || 1;
          core.vel.x = x / far * speed; core.vel.z = z / far * speed;
          registry.get('physics')._sg02?.records.get(core.id)?.body.setLinvel({ x: core.vel.x, y: 0, z: core.vel.z }, true);
        }
        step();
      }
      assert.equal(state.haul.ships.length, from + i + 1, `raider ${i + 1} is broken and climbs on`);
    }
  };
  const dock = (stationId = 'station_helios') => bus.emit('dock:docked', { stationId, stationType: 'trade_hub', sectorId: HELIOS });
  const undock = (stationId = 'station_helios') => bus.emit('dock:undocked', { stationId, sectorId: HELIOS });
  const markerOf = body => registry.get('aftermathWrecks')._markerById(body.data.markerId || body.data.provenance?.markerId);
  return { sim, state, registry, bus, owner, pilot, log, heard: name => heard.get(name), raider, crate, rock, step, key, rope, aboard, gather, dock, undock, markerOf };
}
