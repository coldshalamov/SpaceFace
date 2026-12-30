import { createTimeEffects, LAB_SPEED_MAX } from './timeEffects.js';

export let simCommandSink = null;
const LANE_TIME_SCALE_SOURCE = 'lane:time-scale';

/** Install the lane sink. sink(descriptor) may return a value (rpc → pending Promise). */
export function installSimCommandSink(sink) {
  simCommandSink = sink;
  return () => { simCommandSink = null; };
}
export function uninstallSimCommandSink() { simCommandSink = null; }
export function laneCommandSink() { return simCommandSink; }
export function laneTimeEffectsSnapshot(snapshot, holdChanged = false) {
  if (!simCommandSink) return false;
  simCommandSink({ kind: 'timeEffects', snapshot, holdChanged });
  return true;
}

// ---------------------------------------------------------------------------
// settings writes — allowlisted keys only. Includes the prior channel allowlist
// (timeScale, gameplay.difficulty) plus the census UI/video paths.
// ---------------------------------------------------------------------------
export const LANE_SETTINGS_WRITERS = {
  timeScale: (state, value) => {
    const scale = Number(value);
    if (!Number.isFinite(scale) || scale < 0 || scale > LAB_SPEED_MAX) return;

    // Preserve the compatibility command while letting loading, pause and slowdown compose.
    const effects = createTimeEffects(state);
    if (scale === 1) effects.clear(LANE_TIME_SCALE_SOURCE);
    else if (scale < 1) effects.set(LANE_TIME_SCALE_SOURCE, { scale });
    else effects.set(LANE_TIME_SCALE_SOURCE, { labSpeed: scale });
  },
  'settings.gameplay.difficulty': (state, value) => {
    if (!state.settings || typeof state.settings !== 'object') return;
    const gameplay = state.settings.gameplay || (state.settings.gameplay = {});
    gameplay.difficulty = value;
  },
  'settings.ui.overviewOpen': (state, value) => {
    if (!state.settings || typeof state.settings !== 'object') return;
    const ui = state.settings.ui || (state.settings.ui = {});
    ui.overviewOpen = !!value;
  },
  'settings.ui.hudLayout': (state, value) => {
    if (!state.settings || typeof state.settings !== 'object') return;
    if (value === null) { if (state.settings.ui) delete state.settings.ui.hudLayout; return; }
    if (!value || typeof value !== 'object' || typeof value.key !== 'string') return;
    const ui = state.settings.ui || (state.settings.ui = {});
    const layout = ui.hudLayout || (ui.hudLayout = {});
    layout[value.key] = { x: Number(value.x) || 0, y: Number(value.y) || 0 };
  },
  'settings.video.bloom': (s, v) => { if (s.settings && s.settings.video) s.settings.video.bloom = !!v; },
  'settings.video.brightness': (s, v) => { if (s.settings && s.settings.video) s.settings.video.brightness = v; },
  'settings.video.exposure': (s, v) => { if (s.settings && s.settings.video) s.settings.video.exposure = v; },
  'settings.video.grade': (s, v) => { if (s.settings && s.settings.video) s.settings.video.grade = v; },
  'settings.video.vignette': (s, v) => { if (s.settings && s.settings.video) s.settings.video.vignette = v; },
  'settings.video.grain': (s, v) => { if (s.settings && s.settings.video) s.settings.video.grain = v; },
};

export function applyLaneSetting(state, key, value) {
  if (!state) return false;
  const fn = LANE_SETTINGS_WRITERS[key];
  if (fn) { fn(state, value); return true; }
  // Generic deep-path writer: settings.<section>[.<nested>...].<leaf>. Covers
  // the whole settings tree the settings surface mutates (gameplay, controls,
  // accessibility, audio, video, ui) without a per-key writer entry; explicit
  // writers above keep precedence for shaped values.
  if (typeof key === 'string' && key.startsWith('settings.')) {
    const segs = key.split('.');
    if (segs.length >= 2) {
      let node = state.settings && typeof state.settings === 'object'
        ? state.settings
        : (state.settings = {});
      for (let i = 1; i < segs.length - 1; i++) {
        const next = node[segs[i]];
        node = (next && typeof next === 'object') ? next : (node[segs[i]] = {});
      }
      node[segs[segs.length - 1]] = value;
      return true;
    }
  }
  return false;
}
// state.mode: the title and the screen manager write it, so it lives in this zero-graph leaf.
// The worker applies the write (applyLaneMode in simLaneCommands.js emits mode:changed there).
export function laneSetMode(state, bus, mode, replaySerial, successorGeneration) {
  if (simCommandSink) {
    simCommandSink({ kind: 'mode', mode, ...(replaySerial != null && { replaySerial }),
    ...(successorGeneration != null && { successorGeneration }) });
    return true;
  }
  // Direct path stays the bare write — the caller's lane emitted nothing before.
  if (!state) return false;
  state.mode = mode;
  return true;
}
export function laneWriteSetting(state, key, value) {
  if (simCommandSink) { simCommandSink({ kind: 'settings', key, value }); return true; }
  return applyLaneSetting(state, key, value);
}

// ---------------------------------------------------------------------------
// camera frame — the main lane's DISPLAYED chase envelope, one per posted
// directive: commanded base zoom, the eased displayed distance, the damped
// speed-zoom factor, the settled look-at, the tilt/aspect and — since round 4 —
// the full displayed pose (frame-local eye, post-roll/post-shake orientation,
// view kind + eased blend, displayed fov/near/far) plus the frame origin every
// local coordinate belongs to. camera.js stamps the live values onto
// state.camera each follow(); the lane bridge ships them.
//
// Coordinate contract: focusX/focusZ and the eye are FRAME-LOCAL in the
// shipped frameOrigin — never galactic-global. The origin rides the same
// envelope because the sim's origin can hop between the stamp and the apply;
// the consumer (tableChaseFraming) adds the shipped origin, never its live one.
// The worker's visibility projector consumes the record so its worldToScreen
// answers the picture — a real perspective projection for the racing stern
// rig and every blended/director pose, the analytic chase derivation only as
// the deterministic pre-transport fallback. Every field is optional — absent
// keys leave the worker's local record alone.
// ---------------------------------------------------------------------------
export function laneCameraFramePayload(cam, aspect = null, fieldRunway = cam?.fieldRunwaySectorId != null) {
  if (!cam || typeof cam !== 'object') return null;
  const focus = cam.focus;
  return {
    zoom: Number.isFinite(cam.zoom) ? cam.zoom : null,
    zoomView: cam.zoomView === 'racing' || cam.zoomView === 'overhead' ? cam.zoomView : null,
    displayedZoom: Number.isFinite(cam.displayedZoom) ? cam.displayedZoom : null,
    speedZoomFactor: Number.isFinite(cam.speedZoomFactor) ? cam.speedZoomFactor : null,
    focusX: focus && Number.isFinite(focus.x) ? focus.x : null,
    focusZ: focus && Number.isFinite(focus.z) ? focus.z : null,
    tilt: Number.isFinite(cam.tilt) ? cam.tilt : null,
    aspect: Number.isFinite(aspect) && aspect > 0 ? aspect : null,
    frameOriginX: Number.isFinite(cam.frameOriginX) ? cam.frameOriginX : null,
    frameOriginZ: Number.isFinite(cam.frameOriginZ) ? cam.frameOriginZ : null,
    viewKind: typeof cam.viewKind === 'string' ? cam.viewKind : null,
    viewMix: Number.isFinite(cam.viewMix) ? cam.viewMix : null,
    eyeX: Number.isFinite(cam.eyeX) ? cam.eyeX : null,
    eyeY: Number.isFinite(cam.eyeY) ? cam.eyeY : null,
    eyeZ: Number.isFinite(cam.eyeZ) ? cam.eyeZ : null,
    quatX: Number.isFinite(cam.quatX) ? cam.quatX : null,
    quatY: Number.isFinite(cam.quatY) ? cam.quatY : null,
    quatZ: Number.isFinite(cam.quatZ) ? cam.quatZ : null,
    quatW: Number.isFinite(cam.quatW) ? cam.quatW : null,
    displayFov: Number.isFinite(cam.displayFov) ? cam.displayFov : null,
    displayNear: Number.isFinite(cam.displayNear) ? cam.displayNear : null,
    displayFar: Number.isFinite(cam.displayFar) ? cam.displayFar : null,
    ...(fieldRunway ? {
      liveZoom: Number.isFinite(cam.liveZoom) ? cam.liveZoom : cam.displayedZoom ?? null,
      composedZoom: Number.isFinite(cam.composedZoom) ? cam.composedZoom : null,
      fov: Number.isFinite(cam.fov) ? cam.fov : cam.displayFov ?? null,
      playerId: cam.fieldRunwayPlayerId ?? null,
      playerGeneration: cam.fieldRunwayPlayerGeneration ?? null,
      sectorId: cam.fieldRunwaySectorId ?? null,
      enterSerial: cam.fieldRunwayEnterSerial ?? null,
    } : null),
  };
}
