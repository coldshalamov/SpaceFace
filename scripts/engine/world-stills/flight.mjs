import { SIM_DT } from '../../../src/core/clock.js';
import { runRenderUpdatePhase } from '../../../src/core/renderUpdatePhase.js';
import { applyQualityPreset, DEFAULT_QUALITY_PRESET, normalizeWorldResolution } from '../../../src/core/videoSettingsDefaults.js';
import { resolveDoorZoom } from '../../../src/render/tabletopPolicy.js';
import { beginWorldFrame, resetWorldFrame } from '../../../src/render/worldFrame.js';

export function configureStillVideo(settings, { preset = DEFAULT_QUALITY_PRESET, resolution } = {}) {
  applyQualityPreset(settings, preset);
  settings.video.resolution = normalizeWorldResolution(resolution === 'native' ? resolution : Number(resolution));
}

export function framePilot(state) {
  // Stills show flight after the opening shot. The normal pilot zoom request dismisses both door introductions.
  const camera = state.render.cameraCtrl;
  camera.setZoom(resolveDoorZoom(state));
  camera.snapToPlayer();
}

export function beginStillFrame(state, { wallDt = SIM_DT, presentedS = state.simTime } = {}) {
  return beginWorldFrame({
    presentedS, wallDt, wallNowMs: performance.timeOrigin + performance.now(),
    enterSerial: state.world.enterSerial,
  });
}

export function presentStillFrame(ctx, options) {
  beginStillFrame(ctx.state, options);
  // A world still omits the HUD and screen overlays.
  runRenderUpdatePhase(ctx);
}

export function settleStillFlight(state, enteredAtS, present) {
  resetWorldFrame();
  beginStillFrame(state, { wallDt: 0, presentedS: enteredAtS });
  // Keep the replay pose fixed. Run the room and VFX up to its tick, then hold world time for the chase springs.
  const end = state.simTime;
  const span = end - enteredAtS;
  // Use the existing 240 prepares for longer shots too, within the live UI clock's 100 ms step limit.
  const frames = Math.max(240, Math.ceil(span / 0.1));
  const wallDt = Math.max(SIM_DT, span / frames);
  for (let i = 1; i <= frames; i++) {
    const presentedS = i === frames ? end : Math.min(end, enteredAtS + i * wallDt);
    present({ wallDt, presentedS, draw: i % 20 === 0 });
  }
}

// Attaching before the replay would let asset loading change the round clock. Retain the
// arrival for the late presentation listeners only, without emitting it twice to the sim.
export function recordFlightArrival({ bus, state }) {
  const events = new Map();
  const listeners = new Map();
  const stop = [
    'sector:enter', 'swarm:arenaEntered', 'survivalArena:hallBuilt', 'survivalArena:installed',
    'foundry:machineClock', 'run:wavePlanned', 'run:waveProgress', 'swarm:arenaLights',
  ].map(event => bus.on(event, payload => {
    // A trap starts a second stroke on top of the machine epoch.
    const trap = event === 'foundry:machineClock' && Number.isFinite(payload?.trapTellS);
    events.set(trap ? event + '#trap' : event, { event, payload, atS: state.simTime });
  }));
  return {
    get hallAnchor() { return events.get('survivalArena:hallBuilt')?.payload.at; },
    presentationBus: {
      ...bus,
      on(event, listener, options) {
        if (events.has(event)) {
          if (!listeners.has(event)) listeners.set(event, []);
          listeners.get(event).push(listener);
        }
        return bus.on(event, listener, options);
      },
    },
    deliver() {
      for (const unsubscribe of stop) unsubscribe();
      let enteredAtS;
      for (const { event, payload, atS } of events.values()) {
        const entry = event === 'sector:enter' || event === 'swarm:arenaEntered';
        if (entry && (payload.sectorId !== state.world.currentSectorId
          || (payload.enterEpoch != null && payload.enterEpoch !== state.world.enterSerial))) continue;
        const targets = listeners.get(event) || [];
        if (entry && targets.length) enteredAtS = atS;
        for (const listener of targets) listener(payload, event);
      }
      events.clear();
      listeners.clear();
      if (!Number.isFinite(enteredAtS)) throw new Error('Missing flight arrival for ' + state.world.currentSectorId);
      return enteredAtS;
    },
  };
}
