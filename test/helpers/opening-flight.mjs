import { onboarding } from '../../src/systems/onboarding.js';
import { checkpointFlight } from './checkpoint-flight.mjs';
import { fakeDom } from './fake-dom.mjs';
import { NEW_GAME_STARTERS } from '../../src/data/newGameDefaults.js';
import { fittingsFromDefaultModules } from '../../src/systems/ships.js';

export function takeHitchTicket({ state, jobs }) {
  const kit = NEW_GAME_STARTERS.find(s => s.id === 'starter_hitch');
  state.player.activeShipIndex = 0;
  state.player.ownedShips = [{ defId: kit.shipId, fittings: fittingsFromDefaultModules(kit.shipId, kit.fittedModules) }];
  state.missions.starterJobStep = { [kit.id]: 1 }; // the rope job is behind them; this is the iron
  const ticket = jobs.ensureBoard('station_helios').slots.find(s => s?.params?.starterJobId === kit.id);
  if (!ticket || !jobs.acceptMission(ticket.id)) throw Error('Missing Hitch ticket');
  return state.missions.active.find(m => m.params?.starterJobId === kit.id);
}

export function openingFlight(t) {
  const old = globalThis.document;
  const doc = fakeDom();
  const element = tag => Object.assign(doc._make(tag), {
    remove() {}, prepend(child) { this.insertBefore(child, this.firstChild); },
    hasAttribute(key) { return this.getAttribute(key) !== null; },
    getBoundingClientRect() { return { width: 1280, height: 720 }; },
  });
  globalThis.document = { ...doc, querySelector: () => null, body: element('body'), createElement: element };
  t.after(() => {
    if (old === undefined) delete globalThis.document;
    else globalThis.document = old;
  });
  const h = checkpointFlight(t, [onboarding]);
  const { sim, state } = h;
  const pilot = state.entities.get(state.playerId);
  const rail = sim.registry.get('onboarding');
  sim.spawn({ type: 'station', pos: { x: 625, z: 140 }, radius: 42, team: 2,
    data: { stationId: 'station_helios', name: 'Helios Station', dockRadius: 80 } });
  state.settings.gameplay.tutorialHints = true;
  const tick = (seconds = .25) => {
    state.simTime += seconds;
    state.tick += Math.round(seconds * 60);
    rail.update(seconds, state);
  };
  sim.bus.emit('game:started', {});
  tick();
  return { ...h, pilot, tick, rail, bus: sim.bus, ob: state.onboarding };
}
