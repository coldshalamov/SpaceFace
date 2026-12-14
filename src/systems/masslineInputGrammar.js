// Fixed-tick Rope gesture grammar. Device bindings remain in input.js.
// OWNER RULING 2026-12-13: the Rope key (F, the pad's Rope button, the touch Rope tap) is a plain
// toggle. A press on a free line latches; a press on an attached line lets it go that same tick.
// Holding the key does nothing more than the press: no reel, no throw, no release window. Reeling
// lives on the dedicated reel keys, which input.js feeds to the tether as reelDelta.

/** Shown on an unbound reel rebind row: the Rope key does not reel, so a reel key has to be bound. */
export function reelUnboundHoldSentence() {
  return 'The Line key only latches and lets go (owner 2026-12-13). Bind a key here to reel the line in or out.';
}

/** Unbound reel rows name the missing binding. A bound row returns '' so the key label wins. */
export function reelRebindText(action, codes) {
  const bound = Array.isArray(codes) && codes.some((code) => typeof code === 'string' && code.length > 0);
  if ((action === 'reelIn' || action === 'reelOut') && !bound) return reelUnboundHoldSentence();
  return '';
}

export function neutralMasslineCommand(target = {}) {
  target.phase = 'idle'; target.latch = false; target.cut = false;
  target.lineControl = false; target.lineLength = 0; target.reelIn = 0; target.payOut = 0;
  target.orbitDirection = 0; target.pump = false; target.buffered = false; target.source = null;
  return target;
}

export function createMasslineInputGrammar() {
  const command = neutralMasslineCommand({});
  let wasHeld = false, blockUntilRelease = false;

  // A key held through a screen or a load is not a new press: block until it comes up.
  function reset(block = false) {
    wasHeld = false; blockUntilRelease = !!block;
    return neutralMasslineCommand(command);
  }

  function step(dt, raw = {}) {
    neutralMasslineCommand(command);
    if (!(Number.isFinite(dt) && dt > 0)) return command;
    const held = !!raw.held, attached = !!raw.attached;
    if (blockUntilRelease) {
      if (!held) blockUntilRelease = false;
      wasHeld = held;
      return command;
    }
    const pressed = raw.tap === true || (held && !wasHeld);
    if (pressed) {
      if (attached) { command.cut = true; command.phase = 'latched'; }
      else { command.latch = true; command.phase = 'preview'; }
      command.source = raw.source || null;
    } else if (attached) command.phase = 'latched';
    wasHeld = held;
    return command;
  }
  function snapshot() { return { ...command }; }
  return Object.freeze({ step, reset, snapshot, command });
}
