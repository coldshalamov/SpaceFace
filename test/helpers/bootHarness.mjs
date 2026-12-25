// Shared real-boot harness for tests that drive one system owner against a real
// createGameState + createBus (group 2 in the repeated-setup audit). The inline
// spawnEntity/removeEntity helpers and the Object.create(proto) + init wiring
// were copy-pasted across 1,000+ test files with small per-file variations;
// bootOwner captures the common shape, and the seed/state variations stay in
// the caller's configureState callback.

import { createBus } from '../../src/core/eventBus.js';
import { createGameState } from '../../src/core/gameState.js';
import { missions as missionsProto } from '../../src/systems/missions.js';

/** The inline entity helpers most boot harnesses define: spawn assigns the next
 *  id from `firstId`, registers in state.entities/entityList, and returns the
 *  body; removeEntity marks the body dead before deleting it. */
export function makeEntityHelpers(state, firstId = 1000) {
  let next = firstId;
  return {
    spawnEntity(spec) {
      const body = { ...spec, id: next++, alive: true };
      state.entities.set(body.id, body);
      state.entityList.push(body);
      return body;
    },
    removeEntity(id) {
      const body = state.entities.get(id);
      if (body) body.alive = false;
      state.entities.delete(id);
    },
  };
}

/** Boot one system prototype as an owner: real state and bus, entity helpers,
 *  and `owner.init({ state, bus, helpers, registry })`. `configureState` runs
 *  after createGameState and before init; `afterInit` runs right after init. */
export function bootOwner(proto, {
  seed = 4242,
  configureState,
  registryGet = () => null,
  extraHelpers,
  firstId = 1000,
  afterInit,
} = {}) {
  const state = createGameState(seed);
  configureState?.(state);
  const bus = createBus();
  const helpers = { ...makeEntityHelpers(state, firstId), ...extraHelpers };
  const owner = Object.create(proto);
  owner.init({ state, bus, helpers, registry: { get: registryGet } });
  afterInit?.(owner);
  return { state, bus, owner, helpers };
}

/** The identical 22-line setup() shared by 47a-skim-order and 47a-towed-sample
 *  (black-line-presentation has the same setup but already fails at HEAD on its
 *  latch-tick assertion, so it is not migrated here): seed 471 in Helios flight
 *  with tutorial hints off,
 *  the player ship and the f_helios_starter sample rock registered, and the
 *  missions owner cold-started at campaign47a:b0:recovery. */
export function bootContract47aRecovery() {
  let player;
  let rock;
  const { state, bus, owner } = bootOwner(missionsProto, {
    seed: 471,
    configureState(s) {
      s.mode = 'flight';
      s.world.currentSectorId = 'sector_helios_prime';
      s.settings.gameplay.tutorialHints = false;
      s.onboarding = { active: false, finished: true };
      player = { id: s.playerId, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 8, mass: 16, flags: {} };
      rock = { id: 901, type: 'asteroid', alive: true, pos: { x: 160, z: 0 }, data: { fieldId: 'f_helios_starter', asteroidSlotId: 'sample-site' } };
      s.entities.set(player.id, player);
      s.entities.set(rock.id, rock);
      s.entityList.push(player, rock);
    },
    afterInit(o) { o._installContract47aColdStart(); },
  });
  return {
    state, bus, owner, player, rock,
    mission: state.missions.active.find(m => m.storyTag === 'campaign47a:b0:recovery'),
  };
}
