// Main-thread presentation owners for the whole-simulation worker lane.
import { resolveRuntimeManifest } from './resolveRuntimeManifest.js';
import { DEFAULT_RUNTIME_PROFILE_ID } from './runtimeProfiles.js';
import {
  bindSystemEntries, canonicalSystemId, systemRegistryName, isWorkerLaneSystemId, isMainLanePresentationSystemId,
} from './authoritativeSystemManifest.js';
import { bindRuntimeToState } from './bindRuntimeToState.js';
import { createSystemLifecycle, TEARDOWN_DEPENDENCIES } from './registryLifecycle.js';
import { createLaneSystemFacade } from './laneSystemFacades.js';
import { createGamepad } from '../systems/gamepad.js';
import { laneKeepalive } from '../core/simLaneCommands.js';
import { ensurePerfRuntime, perfNow } from '../core/perfRuntime.js';
import { runRenderUpdatePhase } from '../core/renderUpdatePhase.js';

import { setBackgroundIntake } from '../render/compilePresentSlice.js';
import { setStarPrepIntake } from '../render/spaceBackground.js';
import { setFloorMarksIdleIntake } from '../render/floorMarks.js';
import { setHiddenBacklogIntake } from '../ui/orrery/typeGovernor.js';

// Keep title setup on the presentation side. Importing these owners from
// the startup shell also loads the starfield and every floor effect there.
export function setTitleTaskIntake(intake) {
  setBackgroundIntake(intake);
  setStarPrepIntake(intake);
  setFloorMarksIdleIntake(intake);
  setHiddenBacklogIntake(intake);
}

// <generated:system-bindings>
// Generated from src/sim/schedule.js by scripts/generate-system-bindings.mjs.
import { render } from '../render/renderer.js';
import { vfx } from '../render/vfx.js';
import { feel } from '../render/feel.js';
import { audio } from '../audio/audioSystem.js';
import { ui } from '../ui/uiRoot.js';
import { createShipbreakingYardBrowser } from '../features/shipbreakingYard/browser.js';
import { lastShiftPrompt } from '../ui/lastShiftPrompt.js';
import { redKitePrompt } from '../ui/redKitePrompt.js';
import { ilexArkPrompt } from '../ui/ilexArkPrompt.js';
import { mothlightPrompt } from '../ui/mothlightPrompt.js';
import { palletJackPrompt } from '../ui/palletJackPrompt.js';
import { towlineTablePrompt } from '../ui/towlineTablePrompt.js';
import { createSalvageTenderPromptSystem } from '../features/salvageTender/prompts.js';
import { createCinderglassJobPromptSystem } from '../features/cinderglassJob/presentation.js';
import { createCounterweightCircuitPromptSystem } from '../features/counterweightCircuit/prompts.js';
import { createBreakwaterSpurPromptSystem } from '../features/breakwaterSpur/presentation.js';
import { borrowedSunPrompt } from '../ui/borrowedSunPrompt.js';
import { borrowedVoicePrompt } from '../ui/borrowedVoicePrompt.js';
import { salvageOutfitsPrompt } from '../features/salvageOutfits/integration.js';
import { masslineHud } from '../ui/masslineHud.js';
import { massSeedHud } from '../ui/massSeedHud.js';
import { fieldHud } from '../ui/fieldHud.js';
import { pylonHud } from '../ui/pylonHud.js';
import { planetHud } from '../ui/planetHud.js';
import { miningHud } from '../ui/miningHud.js';
import { survivalHud } from '../ui/survivalHud.js';
import { swarmJuiceHud } from '../ui/swarmJuiceHud.js';
import { crucibleFocus } from '../ui/crucibleFocus.js';
import { sectorPostcard } from '../ui/sectorPostcard.js';
import { sectorArrivalPlate } from '../ui/sectorArrivalPlate.js';
import { dockDenyBanner } from '../ui/dockDenyBanner.js';
import { causeLedger } from '../ui/causeLedger.js';
import { impoundPayPrompt } from '../ui/impoundPayPrompt.js';
import { warrantOfferPrompt } from '../ui/warrantOfferPrompt.js';
import { moralTrapPrompt } from '../ui/moralTrapPrompt.js';
import { wreckChoicePrompt } from '../ui/wreckChoicePrompt.js';
import { stuckTowPrompt } from '../ui/stuckTowPrompt.js';
import { cargoConscience } from '../ui/cargoConscience.js';
import { securityReadoutSystem } from '../ui/securityReadout.js';
import { priceForecastSystem } from '../ui/priceForecast.js';

function createLookup() {
  return bindSystemEntries('presentation', [
    ['lastShiftPrompt', lastShiftPrompt],
    ['redKitePrompt', redKitePrompt],
    ['ilexArkPrompt', ilexArkPrompt],
    ['mothlightPrompt', mothlightPrompt],
    ['palletJackPrompt', palletJackPrompt],
    ['towlineTablePrompt', towlineTablePrompt],
    ['shipbreakingYardBrowser', createShipbreakingYardBrowser()],
    ['salvageTenderPrompt', createSalvageTenderPromptSystem()],
    ['cinderglassJobPrompt', createCinderglassJobPromptSystem()],
    ['counterweightCircuitPrompt', createCounterweightCircuitPromptSystem()],
    ['breakwaterSpurPrompt', createBreakwaterSpurPromptSystem()],
    ['borrowedSunPrompt', borrowedSunPrompt],
    ['borrowedVoicePrompt', borrowedVoicePrompt],
    ['salvageOutfitsPrompt', Object.create(salvageOutfitsPrompt)],
    ['masslineHud', masslineHud],
    ['massSeedHud', massSeedHud],
    ['fieldHud', fieldHud],
    ['pylonHud', pylonHud],
    ['planetHud', planetHud],
    ['miningHud', miningHud],
    ['survivalHud', survivalHud],
    ['swarmJuiceHud', swarmJuiceHud],
    ['crucibleFocus', crucibleFocus],
    ['sectorPostcard', sectorPostcard],
    ['sectorArrivalPlate', sectorArrivalPlate],
    ['dockDenyBanner', dockDenyBanner],
    ['causeLedger', causeLedger],
    ['impoundPayPrompt', impoundPayPrompt],
    ['warrantOfferPrompt', warrantOfferPrompt],
    ['moralTrapPrompt', moralTrapPrompt],
    ['wreckChoicePrompt', wreckChoicePrompt],
    ['stuckTowPrompt', stuckTowPrompt],
    ['cargoConscience', cargoConscience],
    ['securityReadoutSystem', securityReadoutSystem],
    ['priceForecastSystem', priceForecastSystem],
    ['render', render],
    ['vfx', vfx],
    ['feel', feel],
    ['audio', audio],
    ['ui', ui],
  ], [
  ]);
}
// </generated:system-bindings>

function bindWorldNewsRestore({ bus, state }) {
  // World news belongs to the page and isn't a mirrored domain. A rejected
  // load must leave the chart alone. A committed old save has no news receipt.
  let pendingNews = null;
  bus.on('save:restoring', () => { pendingNews = null; });
  bus.on('save:worldNewsRestored', bag => { pendingNews = bag; });
  bus.on('save:restoreCommitted', () => {
    state.worldNews = pendingNews || {};
    pendingNews = null;
  });
}

export function createPresentationRegistry(ctx) {
  const gameplay = ctx.state?.settings?.gameplay || {};
  // Slot identities are descriptive only; all simulation owners live in the worker.
  // The AI slot is always the live tactical backend (the compatibility ai.js was deleted in Q4).
  const resolved = resolveRuntimeManifest({
    profileId: gameplay.runtimeProfile || DEFAULT_RUNTIME_PROFILE_ID,
    slots: { aiSlot: { name: systemRegistryName('aiSlot') }, flightSlot: { name: systemRegistryName('flightSlot') } },
  });
  const lookup = createLookup();
  const systems = resolved.authoritativeSystemIds.filter(isMainLanePresentationSystemId).map(id => lookup.get(id));
  bindRuntimeToState(ctx.state, resolved, resolved);
  const simOwned = new Set(resolved.authoritativeSystemIds.filter(isWorkerLaneSystemId));
  const facade = createLaneSystemFacade(ctx);
  const save = facade('save');
  bindWorldNewsRestore(ctx);
  const hud = resolved.authoritativeUpdateOrderIds.filter(isMainLanePresentationSystemId)
    .map(id => lookup.get(id)).filter(system => typeof system.update === 'function');
  const hudErrors = new Map();
  ctx.gamepad = createGamepad(ctx, { connectionEvents: false, laneHaptics: true });
  const lifecycle = createSystemLifecycle({ systems, context: ctx, dependencies: TEARDOWN_DEPENDENCIES });
  return {
    systems, updateOrder: [], runtimeManifest: resolved, ctx,
    get(name) {
      if (name === 'save') return save;
      const id = canonicalSystemId(name);
      return simOwned.has(id) ? facade(id) : lookup.get(id);
    },
    init: lifecycle.init, initAsync: lifecycle.initAsync, destroy: lifecycle.destroy,
    keepalive(_dt = 0, wallDt = _dt) { laneKeepalive(wallDt); },
    renderUpdate(presentationFrame) {
      const state = ctx.state, perf = ensurePerfRuntime(state);
      try {
        return runRenderUpdatePhase({ state, bus: ctx.bus, render, vfx, feel, ui,
          presentationFrame, recordPhase: (name, ms) => perf.recordPhase(name, ms), now: perfNow });
      } finally {
        // HUD owners and diagnostics pace on the presented wall interval, so a frame cap
        // (which skips callbacks) cannot slow menus or overlays to half speed.
        const { uiDt } = presentationFrame.worldFrame;
        for (const system of hud) {
          try { system.update(uiDt, state); }
          catch (error) {
            const count = (hudErrors.get(system.name) || 0) + 1;
            hudErrors.set(system.name, count);
            if (count <= 10) console.error(`[loop] ${system.name} presentation update error:`, error);
            else if (count === 11) console.error(`[loop] further ${system.name} presentation errors suppressed`);
          }
        }
        try { state.render?.diagnostics?.update?.(uiDt); }
        catch (error) {
          const n = (perf._diagErrorLogCount = (perf._diagErrorLogCount || 0) + 1);
          if (n <= 20) console.error('[loop] diagnostics error:', error);
          else if (n === 21) console.error('[loop] further diagnostics errors suppressed');
        }
      }
    },
  };
}
