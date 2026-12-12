import { createGameState } from '../../src/core/gameState.js';
import { createBus } from '../../src/core/eventBus.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../../src/core/inputCapture.js';
import { input } from '../../src/systems/input.js';
import { PRODUCTION_FEATURES } from '../../src/runtime/runtimeProfiles.js';
import { MASSLINE2_FLAGS } from '../../src/data/featureFlags.js';
import { SWARM_RULESET } from '../../src/data/swarmRuleset.js';

export function handsFlight(t, options = {}) {
  const previous = { ...MASSLINE2_FLAGS };
  t.after(() => Object.assign(MASSLINE2_FLAGS, previous));
  Object.assign(MASSLINE2_FLAGS, PRODUCTION_FEATURES.massline2);
  const state = createGameState(47);
  Object.assign(state, { mode: 'flight', timeScale: 0.12, playerId: 1 });
  state.run = { kind: 'survival', phase: 'active', ruleset: SWARM_RULESET, wave: 1 };
  const player = { id: 1, type: 'ship', team: 0, alive: true, pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 }, rot: 0, mass: 16, radius: 8, data: {} };
  const cargo = { id: 2, type: 'asteroid', alive: true, data: { isChunk: true },
    vel: { x: 0, z: 0 }, mass: 12, radius: 8, pos: { x: 80, z: 0 } };
  state.entityList = [player, cargo];
  state.entities = new Map([[1, player], [2, cargo]]);
  const line = state.player.tether = { active: true, targetId: 2, attachmentId: 8 };
  const host = Object.create(input);
  const bus = createBus();
  host.init({ state, bus, helpers: { raycastToPlane: () => ({ x: 80, z: 0 }) }, ...options });
  t.after(() => host.destroy());
  const key = (down, timeStamp, code = 'KeyF') => {
    const event = { code, timeStamp };
    host.ingestLaneDomEvent(down ? flightKeyDownDescriptor(state, event) : flightKeyUpDescriptor(event));
  };
  const pad = (buttons = [], axes = [0, 0, 0, 0], id = 'standard') => host.ingestLaneDomEvent({
    type: 'gamepadFrame', frame: { sampledAtMs: 1000 + state.tick * 17, pads: id ? [{
      id, connected: true, axes,
      buttons: Array.from({ length: 17 }, (_, i) => ({
        pressed: buttons.includes(i), value: buttons.includes(i) ? 1 : 0,
      })),
    }] : [] },
  });
  function step() {
    state.tick++;
    state.simTime += 1 / 60;
    host.update(1 / 60, state);
    return state.input.actions;
  }
  return { state, bus, host, line, step, key, pad };
}
