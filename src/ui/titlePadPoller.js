// TITLE PAD POLLER: the controller on the title, before the game exists.
//
// The game's pad input (systems/gamepad.js, ui/input.js) lives in the game graph, which is still
// streaming in behind the title. Until main.js takes the title over, this poller rides the title's
// own animation frame (no timer of its own), reads navigator.getGamepads() and does the two things
// a player does on a title: move focus, and press the focused control.
//
//   - A fresh press of button 0 (A / Cross) or 9 (Menu / Start) clicks the focused title control, the same
//     as Enter, so a press before the stream is done is an early press like any other (the loading veil,
//     the press carried to the game).
//   - D-pad or the left stick moves focus left/right as well as up/down with the edge-then-repeat feel
//     the game's menu uses (0.36 s hold, then every 0.12 s). It sends the same ArrowUp/ArrowDown/
//     ArrowLeft/ArrowRight the keyboard sends, so the title's own focus ladder decides where focus
//     lands.
//   - stop() ends it at handoff; the game's pad input takes over with no double press. A button already
//     held when polling starts is not a press.
//
// Presentation-side only. No simulation or game imports.

export const TITLE_PAD_CONFIRM_BUTTONS = Object.freeze([0, 9]);
const BACK = 1;
const TITLE_ACTIONS = [...TITLE_PAD_CONFIRM_BUTTONS, BACK];
const DPAD_UP = 12;
const DPAD_DOWN = 13;
const DPAD_LEFT = 14;
const DPAD_RIGHT = 15;
const STICK_DEADZONE = 0.5;
const INITIAL_DELAY_MS = 360;
const REPEAT_MS = 120;
const FOCUSABLE = 'button[data-action], [data-action][tabindex], a[href]';

export function createTitlePadPoller({ document: doc, navigator: nav = globalThis.navigator, onMove = null } = {}) {
  let stopped = false;
  let armed = false;               // the first poll only records what is already held
  let held = new Set(), nextHeld = new Set();            // action buttons held on the previous poll
  let dir = null;                  // the held arrow key, or null
  let holdFrom = 0;
  let nextRepeat = 0;

  const pads = () => {
    try { return (nav && typeof nav.getGamepads === 'function' ? nav.getGamepads() : null) || []; } catch { return []; }
  };
  const pressed = (pad, index) => !!pad && !!pad.buttons && !!pad.buttons[index] && !!pad.buttons[index].pressed;

  function titleControl() {
    const active = doc.activeElement;
    if (active && active !== doc.body && typeof active.matches === 'function' && active.matches(FOCUSABLE)) return active;
    return null;
  }
  function firstControl() {
    return doc.querySelector('[data-screen="mainMenu"] .dp-lit__item--primary')
      || doc.querySelector('[data-screen="mainMenu"] button[data-action]')
      || null;
  }
  function focusFirst() {
    const first = firstControl();
    if (!first) return false;
    try { first.focus({ preventScroll: true }); } catch { try { first.focus(); } catch { /* best effort */ } }
    return true;
  }
  function step(key) {
    const current = titleControl();
    if (!current) { if (focusFirst()) onMove?.(); return; }
    const KE = doc.defaultView?.KeyboardEvent || globalThis.KeyboardEvent;
    try { current.dispatchEvent(new KE('keydown', { key, bubbles: true, cancelable: true })); } catch { /* no events */ }
    onMove?.();
  }

  function poll(nowMs) {
    if (stopped) return;
    const list = pads();
    let confirm = false, back = false;
    nextHeld.clear();
    let up = false;
    let down = false;
    let left = false;
    let right = false;
    for (const pad of list) {
      if (!pad || pad.connected === false) continue;
      for (const index of TITLE_ACTIONS) {
        if (!pressed(pad, index)) continue;
        const key = (pad.index ?? 0) * 32 + index;
        nextHeld.add(key);
        if (!held.has(key)) {
          if (index === BACK) back = true;
          else confirm = true;
        }
      }
      const x = pad.axes && typeof pad.axes[0] === 'number' ? pad.axes[0] : 0;
      const y = pad.axes && typeof pad.axes[1] === 'number' ? pad.axes[1] : 0;
      up = up || pressed(pad, DPAD_UP) || y < -STICK_DEADZONE;
      down = down || pressed(pad, DPAD_DOWN) || y > STICK_DEADZONE;
      left = left || pressed(pad, DPAD_LEFT) || x < -STICK_DEADZONE;
      right = right || pressed(pad, DPAD_RIGHT) || x > STICK_DEADZONE;
    }
    const previous = held;
    held = nextHeld;
    nextHeld = previous;
    // One active direction: vertical wins when both axes are pressed, and a change of direction
    // (including vertical releasing to horizontal) starts a new edge and hold.
    const vertical = up === down ? null : (up ? 'ArrowUp' : 'ArrowDown');
    const horizontal = left === right ? null : (left ? 'ArrowLeft' : 'ArrowRight');
    const want = vertical || horizontal;
    if (!armed) { armed = true; dir = want; holdFrom = nowMs; nextRepeat = INITIAL_DELAY_MS; return; }

    if (back) {
      if (titleControl()) step('Escape');
      return;
    }
    if (want !== dir) {
      dir = want;
      holdFrom = nowMs;
      nextRepeat = INITIAL_DELAY_MS;
      if (want) step(want);
    } else if (want && nowMs - holdFrom >= nextRepeat) {
      nextRepeat += REPEAT_MS;
      step(want);
    }
    if (confirm) {
      const target = titleControl();
      if (target) target.click();
      else if (focusFirst()) onMove?.();
    }
  }

  return { poll, stop() { stopped = true; }, isStopped: () => stopped };
}
