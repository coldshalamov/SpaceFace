import { PHYSICS_BUILD } from './physicsModules.js';
import { preloadLaneCore } from './crowdCore/loader.js';
import { preloadBattleCore } from './battle/battleCore.js';
import { loadRapierCompatRuntime } from './rapierCompatRuntime.js';

// Both browser simulation hosts initialize a private runtime from the page's verified modules.
export async function initializePhysicsModules(modules) {
  // Direct Node fixtures have no page and load the pinned files in this realm.
  if (!modules && import.meta.url.startsWith('file:')) return;
  if (modules?.build !== PHYSICS_BUILD || !(modules.rapier instanceof WebAssembly.Module)
    || !(modules.crowd instanceof WebAssembly.Module) || !(modules.battle instanceof WebAssembly.Module)) {
    throw new Error('Missing or incompatible simulation physics modules');
  }
  const [core] = await Promise.all([
    preloadLaneCore(modules.crowd),
    preloadBattleCore(modules.battle),
    loadRapierCompatRuntime({ compiledModule: modules.rapier }),
  ]);
  if (!core) throw new Error('Worker crowd core unavailable');
}
