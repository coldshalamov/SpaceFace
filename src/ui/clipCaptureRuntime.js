// Session-side capture owners. This module has no screen DOM or export UI; main installs the
// bounded recorder before flight only while Settings > Capture > Record flight clips is on.
import { attachClipDirectorToBus, createClipDirector } from '../core/simSnapshot.js';
import { installReplayAudioTape, getReplayAudioTape } from '../audio/replayAudioTape.js';
import { createTrailerClipCollector } from '../sim/trailerClipTape.js';
import { getFlightFootage, installFlightFootage } from './screens/flightFootageCapture.js';
import { requestUiFrame, cancelUiFrame } from './uiFrameClock.js';

let clipDirector = null;
let clipUnsub = null;
let resetUnsub = null;
let clipStateOf = () => null;
let trailerCollector = null;
let trailerOff = null;
let trailerRaf = null;

/**
 * Install bounded frame/audio and event capture before a flight tick. Recording is opt-in
 * (Settings > Capture > Record flight clips); main installs this only while that is on.
 */
export function installLiveClipDirector(bus, options = {}) {
  installFlightFootage(bus, options);
  clipStateOf = options.stateOf || (() => null);
  installReplayAudioTape(bus, options);
  trailerOff?.();
  if (trailerRaf != null) cancelUiFrame(trailerRaf);
  trailerCollector = createTrailerClipCollector({ audioWaitTicks: 12,
    audioWindow: (from, to) => getReplayAudioTape()?.window(from, to) || null });
  const poseRecording = () => clipStateOf()?.replay?.recording || getFlightFootage()?.recording();
  trailerOff = bus?.on?.('setPiece:staged', (marker) => trailerCollector.mark(marker, poseRecording()));
  let trailerPoseTick = -1;
  const noteTrailer = () => {
    if (trailerCollector?.pendingCount) {
      const replay = clipStateOf()?.replay;
      const tick = replay?.recording?.poseFrames?.at(-1)?.tick ?? replay?.latestPoseSample?.tick;
      // The worker publishes one pose sample at 10 Hz. Do not clone/scan its
      // thirty-second mirror again on every presentation frame.
      if (tick !== trailerPoseTick) { trailerPoseTick = tick; trailerCollector.note(poseRecording()); }
    }
    trailerRaf = requestUiFrame(noteTrailer);
  };
  trailerRaf = requestUiFrame(noteTrailer);
  if (!clipDirector) clipDirector = createClipDirector();
  if (clipUnsub) {
    try { clipUnsub(); } catch { /* best-effort */ }
    clipUnsub = null;
  }
  resetUnsub?.(); resetUnsub = null;
  if (bus) {
    clipUnsub = attachClipDirectorToBus(bus, clipDirector, options);
    const off = ['game:new', 'game:load', 'game:exitToMenu'].map((event) => bus.on(event, () => {
      clipDirector.clear();
      trailerCollector?.clear();
    }));
    resetUnsub = () => off.forEach((fn) => fn?.());
  }
  return clipDirector;
}

/** Drop capture subscriptions without transferring or resetting session ownership. */
export function uninstallLiveClipDirector() {
  trailerOff?.(); trailerOff = null;
  if (trailerRaf != null) cancelUiFrame(trailerRaf);
  trailerRaf = null;
  getReplayAudioTape()?.dispose();
  clipStateOf = () => null;
  resetUnsub?.(); resetUnsub = null;
  getFlightFootage()?.dispose();
  if (clipUnsub) {
    try { clipUnsub(); } catch { /* best-effort */ }
    clipUnsub = null;
  }
}
