// Gamepad frame copies and the current-sample read. No page access here: the
// simulation worker imports this file, and the page capture in inputCapture.js
// writes the frames it reads.

// The browser can mutate a Gamepad (including its nested arrays) in place.
// Copy only the standard layout, preserving holes and device identity. Actuators
// stay on the presenting side even when the frame is cloned for the worker.
export const PAD_SLOT_LIMIT = 8;
const actuators = new WeakMap();
export const gamepadActuator = pad => actuators.get(pad)
  ?? pad?.vibrationActuator ?? pad?.hapticActuators?.[0];

export function snapshotGamepads(list, sampledAtMs = null) {
  const pads = [];
  for (let i = 0; i < Math.min(list.length, PAD_SLOT_LIMIT); i++) {
    const source = list[i];
    if (!source || source.connected === false) { pads.push(null); continue; }
    const buttons = [];
    const raw = source.buttons || [];
    for (let j = 0; j < Math.min(raw.length, 17); j++) {
      const button = raw[j];
      const value = button?.value ?? (button?.pressed ? 1 : 0);
      buttons.push({ pressed: !!button?.pressed || value > 0.5, value });
    }
    const pad = {
      id: source.id || '', connected: true, index: source.index ?? i, mapping: source.mapping,
      axes: Array.prototype.slice.call(source.axes || [], 0, 4), buttons,
    };
    const actuator = source.vibrationActuator || source.hapticActuators?.[0];
    if (actuator) actuators.set(pad, actuator);
    pads.push(pad);
  }
  return { pads, sampledAtMs };
}

export function pollGamepads(nav = globalThis.navigator) {
  let list;
  try { list = nav?.getGamepads?.(); } catch { /* API blocked by the host */ }
  if (!list) return { pads: [], sampledAtMs: null };
  const clock = globalThis.performance;
  const now = Number.isFinite(clock?.timeOrigin) && typeof clock.now === 'function'
    ? clock.timeOrigin + clock.now() : null;
  return snapshotGamepads(list, now);
}

// Standalone input hosts (without a page) run their own input phase. A
// registered page always returns its current sample, even before first input.
export function gamepadSnapshot(ctx) {
  return ctx?.gamepadCapture?.current ?? pollGamepads();
}
