import assert from 'node:assert/strict';
import { createSimulation } from '../../src/core/sim.js';
import { physics } from '../../src/core/physics.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../../src/core/inputCapture.js';
import { globalToSectorLocalForSector } from '../../src/data/sectorCoordinates.js';
import { SECTORS } from '../../src/data/sectors.js';
import { NEW_GAME } from '../../src/data/newGameDefaults.js';
import { SHEPHERD12 } from '../../src/data/shepherd12.js';
import { CALENDAR_CLOCK_PERIOD_TICKS, calendarCohortTickMod } from '../../src/sim/schedule.js';
import { actions } from '../../src/systems/actions.js';
import { asteroidSites } from '../../src/systems/asteroidSites.js';
import { autoTargetAssist } from '../../src/systems/autoTargetAssist.js';
import { combat } from '../../src/systems/combat.js';
import { collisionConsequences } from '../../src/systems/collisionConsequences.js';
import { environmentalMachinery } from '../../src/systems/environmentalMachinery.js';
import { fields } from '../../src/systems/fields.js';
import { flightV3 } from '../../src/systems/flightV3.js';
import { holdfast } from '../../src/systems/holdfast.js';
import { input } from '../../src/systems/input.js';
import { lineProgression } from '../../src/systems/lineProgression.js';
import { masslineImpacts } from '../../src/systems/masslineImpacts.js';
import { masslineThrow } from '../../src/systems/masslineThrow.js';
import { scanner } from '../../src/systems/scanner.js';
import { shepherd12 } from '../../src/systems/shepherd12.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../../src/systems/ships.js';
import { terrainAnchors } from '../../src/systems/terrainAnchors.js';
import { tetherGameplay } from '../../src/systems/tetherGameplay.js';
import { world } from '../../src/systems/world.js';

export const speed = e => Math.hypot(e.vel.x, e.vel.z);
export const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// Enter the actual sector, then stage one starting pose. Only input
// descriptors move the ship from here. Never reposition a spire.
export async function fly(t, sectorId, view, start, rot, seed = 4242, listeners = [], fight = {}) {
  const play = [input, autoTargetAssist, fight.ai, actions, flightV3, fight.ports, fight.weapons, environmentalMachinery, fields,
    physics, combat, tetherGameplay, masslineThrow, collisionConsequences, masslineImpacts,
    scanner, lineProgression, asteroidSites, world].filter(Boolean);
  const resident = fight.board || (sectorId === SHEPHERD12.sectorId ? shepherd12 : holdfast);
  const phase = calendarCohortTickMod(resident.name);
  const sim = createSimulation({ seed, systems: [...play, terrainAnchors, resident, ...listeners], updateOrder: play });
  const { state, bus, registry } = sim;
  t.after(() => { registry.get('physics')._disableSg02DynamicAuthority(); sim.dispose(); });
  state.mode = 'flight';
  state.run = { kind: 'adventure' };
  state.ui.corridorFirstDocked = true;
  state.world.currentSectorId = sectorId;
  state.world.sectors = Object.fromEntries(SECTORS.map(s => [s.id, s]));
  Object.assign(state.settings.gameplay, { controlScheme: 'pilot', physicsBackend: 'rapier-dynamic',
    steeringView: view, steeringViewChosen: true });
  const local = pos => globalToSectorLocalForSector(pos, sectorId);
  const pilot = sim.spawn(makeShipEntitySpec(NEW_GAME.shipId, {
    isPlayer: true, team: 0, factionId: 'faction_free', player: state.player, pos: fight.arrival || start, rot,
    fittings: fittingsFromDefaultModules(NEW_GAME.shipId, NEW_GAME.fittedModules.slice()),
  }));
  state.playerId = pilot.id;
  registry.get('world').enterSector(sectorId);
  bus.flush();
  Object.assign(pilot.pos, start);
  pilot.rot = rot;
  const notes = [], impacts = [];
  bus.on('toast', e => notes.push(e.text));
  bus.on('comms:popup', e => notes.push(e.text));
  bus.on('physics:impact', e => {
    if (e.aId === pilot.id || e.bId === pilot.id) impacts.push([e.aId, e.bId]);
  });
  function step(ticks = 1) {
    for (let i = 0; i < ticks; i++) {
      sim.step();
      if (state.tick % CALENDAR_CLOCK_PERIOD_TICKS === phase) registry.get(resident.name).update(0.5, state);
    }
  }
  assert.ok(await registry.get('physics').prepareBackend(state, { reset: true }));
  step(12);
  const send = event => registry.get('input').ingestLaneDomEvent(event);
  const down = new Set();
  function hold(code, on) {
    if (down.has(code) === on) return;
    if (on) down.add(code); else down.delete(code);
    send(on ? flightKeyDownDescriptor(state, { code }) : flightKeyUpDescriptor({ code }));
  }
  function tap(code, target = pilot) {
    const point = { ...target.pos, active: true, screenX: 854, screenY: 380 };
    send({ type: 'pointermove', clientX: 854, clientY: 380 });
    send({ type: 'cursorProjection', ...target.pos, tetherPointer: point });
    step();
    send(flightKeyDownDescriptor(state, { code }, () => point));
    step();
    send(flightKeyUpDescriptor({ code }));
    step();
  }
  function snap(e) {
    const { x, z } = local(e.pos);
    return [x, z, e.pos.y || 0, speed(e)].map(Math.round);
  }
  const find = predicate => state.entityList.find(e => e.alive && predicate(e.data || {}));
  return { state, pilot, sim, step, hold, tap, local, snap, find, impacts, notes };
}
