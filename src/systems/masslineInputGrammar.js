// Fixed-tick Massline gesture grammar. Device bindings remain in input.js.
// CADENCE: a tap releases (throws a held body, or lets you go from an anchor); a hold reels in and
// NEVER cuts on release (R17: hold = reel in, hold + S = pay out — input.js feeds the axis).
// Intent memory helps ENTER line control, but never keeps winding after an axis returns neutral.
export const MASSLINE_HOLD_S = 0.16;

/**
 * Shown on an unbound reel rebind row. Names the hold path; does not invent a key. `reverseKey` is the
 * player's live reverse-thrust key label (the axis that pays out), read by the caller from its own
 * binding map; this module stays a leaf. An unbound reverse names the verb instead of a key.
 */
export function reelUnboundHoldSentence(reverseKey = 'S') {
  return 'The Line key only latches and lets go (owner 2026-12-13). Bind a key here to reel the line in or out.';
}

/** Unbound reel rows name the hold path. A bound row returns '' so the key label wins. */
export function reelRebindText(action, codes, reverseKey = 'S') {
  const bound = Array.isArray(codes) && codes.some((code) => typeof code === 'string' && code.length > 0);
  if ((action === 'reelIn' || action === 'reelOut') && !bound) return reelUnboundHoldSentence(reverseKey);
  return '';
}
export const MASSLINE_INTENT_WINDOW_S = 0.22;
const DEADZONE = 0.08;

export function neutralMasslineCommand(target = {}) {
  target.phase = 'idle'; target.latch = false; target.cut = false;
  target.lineControl = false; target.lineLength = 0; target.reelIn = 0; target.payOut = 0;
  target.orbitDirection = 0; target.pump = false; target.buffered = false; target.source = null;
  return target;
}

export function createMasslineInputGrammar() {
  const command = neutralMasslineCommand({});
  let wasHeld = false, heldS = 0, pressStartedAttached = false, enteredLineControl = false;
  let pressSource = null, blockUntilRelease = false;
  let rememberedLineLength = 0, rememberedLineAgeS = Infinity;
  let rememberedOrbit = 0, rememberedOrbitAgeS = Infinity;

  function reset(block = false) {
    wasHeld = false; heldS = 0; pressStartedAttached = false; enteredLineControl = false;
    pressSource = null; blockUntilRelease = !!block;
    rememberedLineLength = 0; rememberedLineAgeS = Infinity;
    rememberedOrbit = 0; rememberedOrbitAgeS = Infinity;
    return neutralMasslineCommand(command);
  }

  function step(dt, raw = {}) {
    neutralMasslineCommand(command);
    const tickS = Number.isFinite(dt) ? Math.max(0, Math.min(0.25, dt)) : 0;
    if (!(tickS > 0)) return command;
    const held = !!raw.held, attached = !!raw.attached;
    const lineLength = axis(raw.lineLength), orbit = axis(raw.orbitDirection);
    if (lineLength) { rememberedLineLength = lineLength; rememberedLineAgeS = 0; }
    else if ((rememberedLineAgeS += tickS) > MASSLINE_INTENT_WINDOW_S) rememberedLineLength = 0;
    if (orbit) { rememberedOrbit = orbit; rememberedOrbitAgeS = 0; }
    else if ((rememberedOrbitAgeS += tickS) > MASSLINE_INTENT_WINDOW_S) rememberedOrbit = 0;

    if (blockUntilRelease) {
      if (!held) { blockUntilRelease = false; rememberedLineLength = 0; rememberedOrbit = 0; }
      wasHeld = held;
      return command;
    }
    if (raw.toggle === true) {
      // OWNER RULING 2026-12-13: the Line key is a plain toggle. A press on a free line latches;
      // a press on an attached line detaches it that same tick. No hold, no reel, no throw.
      const toggled = raw.tap === true || (held && !wasHeld);
      if (toggled) {
        pressSource = raw.source || null;
        if (attached) { command.cut = true; command.phase = 'latched'; }
        else { command.latch = true; command.phase = 'preview'; }
      } else if (attached) command.phase = 'latched';
      command.source = toggled ? pressSource : null;
      wasHeld = held;
      return command;
    }
    const tap = raw.tap === true && attached && !wasHeld && !held;
    const pressed = tap || (held && !wasHeld), released = tap || (!held && wasHeld);
    if (pressed) {
      heldS = 0; pressStartedAttached = attached; enteredLineControl = false;
      pressSource = raw.source || null;
      if (!attached) { command.phase = 'preview'; command.latch = true; }
    }
    let justEntered = false;
    const canControl = attached && raw.holdEligible !== false;
    if (held) {
      heldS = Number.isFinite(raw.holdElapsedS) ? raw.holdElapsedS : heldS + tickS;
      if (canControl && heldS + 1e-10 >= MASSLINE_HOLD_S && !enteredLineControl) {
        enteredLineControl = true;
        justEntered = true;
      }
    }
    let releaseSource = null;
    if (released) {
      releaseSource = pressSource;
      // A device vanishing is not a tap. The rope does not cut or latch because the pad left.
      if (raw.silentRelease !== true) {
        // Keyboard press duration comes from the input events so a frame hitch cannot turn a
        // quick tap into a hold. Devices and replays without timestamps use simulation time.
        const pressS = Number.isFinite(raw.pressS) && raw.pressS >= 0 ? raw.pressS : heldS;
        command.cut = attached && pressStartedAttached && pressS < MASSLINE_HOLD_S - 1e-10;
      }
      heldS = 0; pressStartedAttached = false; enteredLineControl = false; pressSource = null;
      rememberedLineLength = 0; rememberedOrbit = 0;
    }
    if (attached) command.phase = enteredLineControl && held && canControl ? 'line-control' : 'latched';
    if (canControl && enteredLineControl && held) {
      // Pre-gesture memory is consumed ONCE. Neutral/reversal then reaches the winch this tick.
      const resolvedLine = justEntered && !lineLength ? rememberedLineLength : lineLength;
      const resolvedOrbit = justEntered && !orbit ? rememberedOrbit : orbit;
      command.lineControl = true;
      command.lineLength = resolvedLine; command.reelIn = Math.max(0, -resolvedLine);
      command.payOut = Math.max(0, resolvedLine); command.orbitDirection = resolvedOrbit;
      command.pump = !!raw.pump;
      command.buffered = justEntered && ((!lineLength && !!resolvedLine) || (!orbit && !!resolvedOrbit));
    }
    command.source = held ? pressSource : releaseSource;
    wasHeld = held;
    return command;
  }
  function snapshot() { return { ...command }; }
  return Object.freeze({ step, reset, snapshot, command });
}
function axis(value) {
  if (!Number.isFinite(value) || Math.abs(value) <= DEADZONE) return 0;
  return Math.max(-1, Math.min(1, value));
}
