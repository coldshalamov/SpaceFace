import { createAuthoritativeRuntime } from '../../src/runtime/createAuthoritativeRuntime.js';
import { getNodeSystemFactoryTable } from '../../src/runtime/nodeSystemFactoryTable.js';
import { makeShipEntitySpec, fittingsFromDefaultModules } from '../../src/systems/ships.js';
import { resetCrucibleMetaForTests } from '../../src/systems/survivalRecords.js';
import { NEW_GAME } from '../../src/data/newGameDefaults.js';
import { createStrangerPilot, createServices } from '../../scripts/lib/bench/playthroughPilots.mjs';

// The pilot supplies normalized commands in place of the DOM adapter.
// The simulation, line acquisition, damage and tutorial are the production systems.
export async function withStrangerFlight(seed, observe, play, warmTicks = 0) {
  // A new world keeps a returning pilot’s learned verbs. Start each stranger
  // from a fresh profile too, or run two skips the opening rock.
  resetCrucibleMetaForTests();
  const lookup = getNodeSystemFactoryTable();
  lookup.set('input', { name: 'input', init() {}, update() {}, destroy() {} });
  const runtime = await createAuthoritativeRuntime({
    profileId: 'production', nodeSafeOnly: true, seed, systemLookup: lookup,
    exclusions: ['input:no-op-headless'],
  });
  try {
    const { state, bus } = runtime;
    observe(state, bus);
    state.mode = 'flight';
    Object.assign(state.settings.gameplay, {
      physicsBackend: 'rapier-dynamic', aiBackend: 'sg06-tactical', tutorialHints: true,
    });
    state.input.actions ||= {};
    state.player.credits = NEW_GAME.credits;
    const ships = runtime.getSystem('ships');
    ships.newGame();
    state.playerId = runtime.spawn(makeShipEntitySpec(NEW_GAME.shipId, {
      team: 0, factionId: 'faction_free', isPlayer: true, player: state.player,
      fittings: fittingsFromDefaultModules(NEW_GAME.shipId, NEW_GAME.fittedModules || []),
      pos: { x: 0, z: 0 }, rot: 0,
    })).id;
    ships.recomputeActiveShip();
    const world = runtime.getSystem('world');
    world.newGame();
    const econ = runtime.getSystem('economy');
    econ.newGame();
    world.enterSector('sector_helios_prime', {});
    bus.emit('game:started', {});
    await runtime.getSystem('physics').prepareBackend(state, { reset: true });
    const dt = 1 / 60;
    if (warmTicks) runtime.runTicks(warmTicks, dt);
    const ledger = { recordTrade() {}, recordCreditsNoSale() {}, recordDecision() {}, recordNote() {}, sampleVerbs() {} };
    const services = createServices({ state, bus, ledger, econ,
      clock: { tick: () => state.tick, undockCooldownUntil: () => 0 } });
    const pilot = createStrangerPilot({ state, bus, ledger, services });
    return await play(state, pilot.traceMeta, (onInput) => {
      pilot.step(dt, state.tick);
      const input = state.input;
      input.actions.tetherFire = !!input.actions.massline?.latch;
      onInput?.(input);
      runtime.runTicks(1, dt);
    });
  } finally {
    await runtime.dispose();
  }
}
