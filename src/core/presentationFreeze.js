import { loadOwnsFrame } from './loadSession.js';

/**
 * When the player is in a menu, the flight scene stays resident but must not keep
 * submitting. Dock already did this; map/station/pause use the same screen-stack
 * pause the ScreenManager already owns.
 *
 * Coming back is a resume, not a sector re-admission.
 *
 * This freezes the FLIGHT submit, not the canvas. `src/render/uiStage.js` draws a menu's own lit
 * world in the same context while this returns true; the simulation stays frozen either way, which
 * is the property the freeze exists to protect (a map that lets an off-screen enemy keep killing
 * the player is an ambush). Use `canvasIsProtectedDuringFreeze()` before drawing anything else.
 */

export function shouldFreezeFlightSubmit(state) {
  // Loading owns a real opening-scene cook. A retained launch screen must not
  // prevent prepareFrame from admitting the actors its visual gate awaits.
  // Simulation pause is evaluated separately below; the loading veil owns input.
  if (state?.mode === 'loading' && state.render?.loadSession?.holds?.sectorShellAdmission !== true) return false;
  return hasFlightFreeze(state);
}

/** Photo exposes the held world through the normal renderer without unpausing simulation. */
export function shouldPresentPausedPhotoFrame(state) {
  if (state?.mode !== 'paused' || state.render?.photoMode?.active !== true) return false;
  if (state.ui?.docked === true || canvasIsProtectedDuringFreeze(state)) return false;
  const stack = state.ui?.screenStack;
  return Array.isArray(stack) && stack[stack.length - 1] === 'pause';
}

function flightFreezeReason(state) {
  const ui = state && state.ui;
  if (ui && ui.docked === true) return 'docking';
  if (ui && ui.agentFeedbackActive === true) return 'agent-feedback';
  const stack = ui && ui.screenStack;
  if (Array.isArray(stack) && stack.length > 0) return 'modal';
  // Intentional sector arrival cooks the live next scene before the first
  // Ceres present. Keep bloom off that working set until the cook returns.
  if (state && state.render && state.render.loadSession?.holds?.sectorShellAdmission === true) return 'sector-shell';
  return null;
}

function hasFlightFreeze(state) {
  return flightFreezeReason(state) !== null;
}

/** One service contract shared by the browser, worker, and headless sim frozen paths. */
const HIDDEN_KEEPALIVE_SERVICES = Object.freeze([
  Object.freeze({ name: 'input', method: 'update', clock: 'sim', stateArg: true, when: 'always' }),
  Object.freeze({ name: 'save', method: 'update', clock: 'sim', stateArg: true, when: 'always' }),
  Object.freeze({ name: 'stationServices', method: 'update', clock: 'wall', stateArg: true, when: 'wall-positive' }),
  Object.freeze({ name: 'lawSecurity', method: 'keepalive', clock: 'wall', stateArg: false, when: 'wall-positive' }),
  Object.freeze({ name: 'latchNine', method: 'keepalive', clock: 'wall', stateArg: false, when: 'always' }),
  // PQ-163.03: the frozen dock ticks are the only ticks onboarding gets while berthed - the
  // dock freeze skips every non-keepalive system, so the flight-side caller in onboarding.update
  // cannot deliver the deferred store sentence at the dock that owns the store page it hooks.
  // The method self-gates on ui.docked, so it stays silent under every other freeze (menu,
  // pause, sector-shell cook) and costs one boolean read per frozen tick.
  Object.freeze({ name: 'onboarding', method: 'dockSentenceKeepalive', clock: 'sim', stateArg: true, when: 'always' }),
]);

export const HIDDEN_KEEPALIVE_SYSTEM_NAMES = Object.freeze(
  HIDDEN_KEEPALIVE_SERVICES.map((service) => service.name),
);

/**
 * Run frozen-world services with their owner-specific clocks and arguments. The optional
 * invocation hook retains host perf accounting without duplicating this service list.
 */
export function runHiddenKeepalive({
  state,
  dt = 0,
  wallDt = dt,
  getSystem,
  input = null,
  onInvoke = null,
} = {}) {
  const lookup = typeof getSystem === 'function' ? getSystem : () => null;
  for (const service of HIDDEN_KEEPALIVE_SERVICES) {
    if (service.when === 'wall-positive' && !(wallDt > 0)) continue;
    const system = service.name === 'input' && input ? input : lookup(service.name);
    if (!system || typeof system[service.method] !== 'function') continue;
    if (typeof onInvoke === 'function') onInvoke(service.name, system, service.method);
    const elapsed = service.clock === 'wall' ? wallDt : dt;
    if (service.stateArg) system[service.method](elapsed, state);
    else system[service.method](elapsed);
  }
}

export function isHiddenKeepaliveSystem(name) {
  return HIDDEN_KEEPALIVE_SYSTEM_NAMES.includes(name);
}

/**
 * Map / station / pause / dock / sector-shell cook: skip physics, combat, AI, and the
 * clock. ScreenManager already zeros timeScale; this is the registry-side skip so a
 * forced step cannot keep simulating an ambush behind a menu.
 */
export function shouldSkipFullTickSystems(state) {
  return hasFlightFreeze(state);
}

/**
 * True while an opaque UI surface fully covers the flight canvas but the simulation
 * must keep ticking — the fulfillment boarding blackout (`ui.fulfillmentBlackoutActive`)
 * advances its deterministic FSM on simTime, so freezing systems would strand it. The
 * GL submit is still pure waste: keep prepareFrame draining the presentation journal
 * (the scene stays hot for resume) and skip only the draw.
 */
export function shouldSkipFlightDraw(state) {
  // Flight only: during loading the draw call is the cook itself, and menu/pause states
  // are already caught by shouldFreezeFlightSubmit before this is reached.
  if (!state || state.mode !== 'flight') return false;
  const ui = state.ui;
  return !!(ui && ui.fulfillmentBlackoutActive === true);
}

/**
 * True when the frozen canvas is holding a picture nothing else may draw over.
 *
 * Two freezes are not menus. The loading route owns the boot shell, and a sector-shell admission is
 * mid-cook on the working set the next present needs. Both must keep the canvas they have; a menu
 * freeze must not, because a menu with nothing behind it is the black screen this whole program
 * exists to remove.
 */
export function canvasIsProtectedDuringFreeze(state) {
  if (!state) return true;
  if (state.mode === 'loading') return true;
  return !!(state.render && state.render.loadSession?.holds?.sectorShellAdmission === true);
}

// ---- One world-run state ----------------------------------------------------------------
// Every owner that can legitimately stop the world publishes into this one record:
// pause mode and the time-effects pace, the freeze owners (docking, agent feedback,
// modal screens, sector-shell admission), visibility, loading and recovery. The lane
// supervisor reads `expectsProgress` from it; WorldFrame and the picture hold read
// `state`, `pictureStale`, `frameHeld` and `pictureEligible`. Stale-picture detection is
// part of the same record: a running world with no fresh picture is a worker that stopped
// advancing, never a legitimate hold. `pace` is the intentional simulation pace and is
// always separate from wall time; the picture deadline is measured in world time at that
// pace.
const WORLD_PICTURE_HOLD_MS = 200;
const WORLD_PACE_MIN = 0.05;

export function readWorldRunState(state, owners = {}, out = null) {
  const run = out && typeof out === 'object' ? out : {};
  const render = state?.render;
  const recovery = render?.contextRecovery;
  const pace = Number.isFinite(state?.timeScale) ? state.timeScale : 0;
  const hidden = owners.hidden === true;
  const restoring = owners.restoring === true;
  const clockActive = owners.clockActive !== false;
  const operation = owners.operation === true;
  const restore = render?.continueAdmission;
  const admissionHeld = !!(restore && restore.admission === (render?.admissionRunGeneration ?? 0)
    && !restore.started);

  let stateName = 'running';
  let reason = 'flight';
  if (!state) { stateName = 'held'; reason = 'missing-state'; }
  else if (state.mode === 'paused') { stateName = 'paused'; reason = 'pause-mode'; }
  else if (state.mode !== 'flight') { stateName = 'held'; reason = state.mode === 'loading' ? 'loading' : 'mode'; }
  else if (restoring) { stateName = 'held'; reason = 'restoring'; }
  else if (hidden) { stateName = 'held'; reason = 'visibility'; }
  else {
    const freeze = flightFreezeReason(state);
    if (freeze) { stateName = 'held'; reason = freeze; }
    else if (loadOwnsFrame(state)) { stateName = 'held'; reason = 'loading'; }
    else if (render?.loadSession?.veil?.holdsSim === true) { stateName = 'held'; reason = 'loading-veil'; }
    else if (recovery?.pending === true || recovery?.simPaused === true) { stateName = 'held'; reason = 'recovery'; }
    else if (!(pace > 0)) { stateName = 'held'; reason = 'pace'; }
    else if (!clockActive) { stateName = 'held'; reason = 'clock-inactive'; }
    else if (operation) { stateName = 'held'; reason = 'operation'; }
    else if (admissionHeld) { stateName = 'held'; reason = 'admission'; }
  }

  const admissionProgress = admissionHeld && restore.uncoveredFrame > 0;
  const expectsProgress = owners.explicitStep === true || stateName === 'running'
    || (stateName === 'held' && reason === 'admission' && admissionProgress);
  const requiresPicture = stateName === 'running';
  const pictureEligible = stateName === 'running' && !shouldSkipFlightDraw(state);

  let pictureStale = false;
  const picture = owners.picture;
  if (picture && picture.clock) {
    if (requiresPicture) {
      const clock = picture.clock;
      if (clock.requiredSince == null) clock.requiredSince = picture.now;
      const packetAt = Number.isFinite(picture.packetAt) ? picture.packetAt : null;
      const legacyAt = Number.isFinite(picture.legacyAt) ? picture.legacyAt : null;
      const sourceAt = packetAt ?? legacyAt ?? clock.requiredSince;
      const scale = Math.min(1, Math.max(WORLD_PACE_MIN, pace));
      pictureStale = (picture.now - Math.max(clock.requiredSince, sourceAt)) * scale > WORLD_PICTURE_HOLD_MS;
    } else {
      picture.clock.requiredSince = null;
    }
  } else if (owners.pictureStale === true && requiresPicture) {
    pictureStale = true;
  }

  run.state = stateName;
  run.reason = reason;
  run.pace = pace;
  run.expectsProgress = expectsProgress;
  run.requiresPicture = requiresPicture;
  run.pictureEligible = pictureEligible;
  run.pictureStale = pictureStale;
  run.frameHeld = stateName !== 'running' || pictureStale;
  return run;
}
