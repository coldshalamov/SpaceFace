// The mine on a gamepad: the D-pad or left stick drives with hold, buttons run the same commands
// the keys do. Reads the raw pad the UI input loop hands to the top screen once a frame.
import { MODES } from './asteroidController.js';
import { DIRECTIONS, PAD_BUTTONS } from './miningControls.js';

const BUTTON_INDEX = Object.freeze({
  accept: 0, cancel: 1, action: 2, alt: 3, l1: 4, r1: 5, view: 8, l3: 10, r3: 11,
});
const DPAD_INDEX = Object.freeze({ up: 12, down: 13, left: 14, right: 15 });
// A press seats a whole cell, so the stick needs a firm push to start and may ease off before it
// lets go: resting near one threshold must not tap the rover along.
const STICK_START = 0.5;
const STICK_KEEP = 0.35;
// Frames without a sample before the pad counts as gone: unplugged, or a dialog took it.
const SILENT_FRAMES = 3;

const COMMANDS = Object.freeze(Object.entries({
  back: PAD_BUTTONS.back, build: PAD_BUTTONS.build, prev: PAD_BUTTONS.prev, next: PAD_BUTTONS.next,
  zoom: PAD_BUTTONS.zoom, lens: PAD_BUTTONS.lens,
}).map(([name, button]) => [name, BUTTON_INDEX[button]]));

const isDown = (pad, index) => !!pad.buttons?.[index]?.pressed;

export function createMiningPad({ input, controller, toControls, toBoard }) {
  let before = null;      // last sample's buttons; null until one has been taken
  let steady = false;     // a direction already held on arrival waits for neutral
  let direction = null;
  let silent = 0;

  function readDirection(pad) {
    const held = DIRECTIONS.filter((name) => isDown(pad, DPAD_INDEX[name]));
    if (held.length) {
      return held.find((name) => !before?.has(DPAD_INDEX[name])) || (held.includes(direction) ? direction : held[0]);
    }
    const x = Number(pad.axes?.[0]) || 0;
    const y = Number(pad.axes?.[1]) || 0;
    const push = { left: -x, right: x, up: -y, down: y };
    const strongest = DIRECTIONS.reduce((best, name) => (push[name] > push[best] ? name : best));
    if (direction && push[direction] >= STICK_KEEP && push[direction] >= push[strongest] * 0.8) return direction;
    return push[strongest] >= STICK_START ? strongest : null;
  }

  function steer(next) {
    if (next === direction) return;
    if (direction) input.release('pad');
    direction = next;
    if (next) input.press('pad', next);
  }

  function reset() {
    steer(null);
    before = null;
    steady = false;
  }

  /** One frame's pad. `onBoard` is false while the focus is on one of the screen's own buttons. */
  function sample(pad, onBoard) {
    silent = 0;
    const now = new Set();
    for (let i = 0; i < (pad.buttons?.length || 0); i += 1) if (isDown(pad, i)) now.add(i);
    const wants = readDirection(pad);
    if (!wants) steady = true;
    const pressed = (index) => !!before && now.has(index) && !before.has(index);
    const screenKey = pressed(BUTTON_INDEX[PAD_BUTTONS.screen]);
    const taps = onBoard ? [
      ...COMMANDS.filter(([, index]) => pressed(index)).map(([name]) => name),
      ...(pressed(BUTTON_INDEX[PAD_BUTTONS.act]) ? ['act'] : []),
      ...(pressed(BUTTON_INDEX[PAD_BUTTONS.charge])
        ? [controller.state.mode === MODES.BUILD ? 'remove' : 'charge'] : []),
    ] : [];
    steer(onBoard && steady ? wants : null);
    before = now;
    if (screenKey) (onBoard ? toControls : toBoard)();
    for (const name of taps) {
      // A sets an aimed charge and places a machine. With neither in hand it surveys.
      if (!input.command(name) && name === 'act') input.command('survey');
    }
    return onBoard || screenKey;
  }

  return {
    sample,
    reset,
    /** Once a frame. Nobody tells a screen that the pad was unplugged or a dialog took it. */
    tick() {
      silent += 1;
      if (silent > SILENT_FRAMES && before) reset();
    },
  };
}
