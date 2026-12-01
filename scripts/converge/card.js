// The owner's ten-minute card, as data.
//
// Source of truth: design/game/18_SOUND_LOOK_AND_DONE.md §3, "The owner's ten-minute card".
// The wording is copied exactly; the checks and rubrics hang off each line.
//
// Classification (CX-090 §Build 1):
//   M — machine-checkable, a check runs against a played session;
//   V — vision-checkable on frames, a rubric a reader answers from a filmstrip;
//   O — owner-only, the feeling. Never marked passed by this harness.

export const CARD_SOURCE = 'design/game/18_SOUND_LOOK_AND_DONE.md#the-owners-ten-minute-card';

export const CARD_LINES = Object.freeze([
  Object.freeze({
    id: 'threw',
    number: 1,
    line: 'I threw something into something, and it was satisfying.',
    primary: 'M',
    machine: 'throwImpact',
    vision: 'throwImpact',
    owner: 'Did the throw land the way you meant, and did it feel good?',
  }),
  Object.freeze({
    id: 'smooth',
    number: 2,
    line: 'Nothing froze, jumped or stuttered.',
    primary: 'M',
    machine: 'smooth',
    vision: 'rhythm',
    owner: 'Did anything ever freeze, jump or stutter while you played?',
  }),
  Object.freeze({
    id: 'read',
    number: 3,
    line: 'I could read everything on screen, and nothing overlapped.',
    primary: 'V',
    machine: null,
    vision: 'read',
    owner: 'Could you read every word on screen, with nothing overlapping?',
  }),
  Object.freeze({
    id: 'next',
    number: 4,
    line: 'I always knew what I could do next.',
    primary: 'M',
    machine: 'next',
    vision: 'next',
    owner: 'Was there ever a moment you did not know what to do next?',
  }),
  Object.freeze({
    id: 'again',
    number: 5,
    line: 'I want another go.',
    primary: 'O',
    machine: null,
    vision: null,
    owner: 'Do you want another go?',
  }),
]);

// The moments a reader looks at. A moment is captured as a filmstrip (6-12 frames across the
// moment, never one still) and answered with its rubric. Capture is optional; the daily report
// still lists the moment and says UNCAPTURED when no frames exist.
export const VISION_MOMENTS = Object.freeze([
  Object.freeze({
    id: 'throwImpact',
    lineId: 'threw',
    label: 'The first throw that lands',
    when: 'One second before the thrown body reaches its target, to one second after.',
    frames: 8,
    rubric: Object.freeze([
      'Both bodies are in frame at contact: the thing thrown and the thing hit.',
      'The body that was hit reacts in the direction the thrown body travelled.',
      'The impact is shown on the thing hit, not as a full-screen flash or shake.',
      'With the effect frames removed, the bodies still go where the picture said.',
      'A stranger can say what happened in one sentence.',
    ]),
  }),
  Object.freeze({
    id: 'rhythm',
    lineId: 'smooth',
    label: 'Two seconds of ordinary combat',
    when: 'The busiest two seconds of the Swarm leg, sampled frame by frame.',
    frames: 12,
    rubric: Object.freeze([
      'No frame is held long enough to read as a freeze.',
      'No body jumps across the screen between two consecutive frames.',
      'The camera does not pop, snap or lose the player ship.',
      'The frame interval numbers stay inside one steady band.',
    ]),
  }),
  Object.freeze({
    id: 'read',
    lineId: 'read',
    label: 'The busiest readable moment',
    when: 'The moment with the most HUD text: a round start, a hit and a prompt together.',
    frames: 6,
    rubric: Object.freeze([
      'Every word is whole; nothing is cut off at an edge.',
      'No two pieces of text overlap.',
      'Text sits on a plate wherever it crosses the world.',
      'At most three notice lines are on screen at once.',
      'Every line is legible at 1280x720 without leaning in.',
    ]),
  }),
  Object.freeze({
    id: 'next',
    lineId: 'next',
    label: 'The next action, in the opening and at the berth',
    when: 'One frame in Swarm, one in the Adventure opening, one at the Helios job board.',
    frames: 6,
    rubric: Object.freeze([
      'Exactly one next action is obvious in the frame.',
      'The objective line names the place and the distance.',
      'The control that performs the action is named on screen.',
      'The job board marks one offer as the recommended first job.',
      'A stranger can point at what to press next.',
    ]),
  }),
]);

export const MACHINE_CHECKS = Object.freeze({
  throwImpact: Object.freeze({
    id: 'throwImpact',
    lineId: 'threw',
    label: 'A thrown or swung body strikes another body',
    measure: 'The player threw or swung at least one body, and that body struck something within five seconds.',
  }),
  smooth: Object.freeze({
    id: 'smooth',
    lineId: 'smooth',
    label: 'No simulation stall or clock jump',
    measure: 'No fixed step took over 250 ms of wall time, no step exceeded 100 ms more than twice per minute, and sim time advanced by one step every tick.',
  }),
  next: Object.freeze({
    id: 'next',
    lineId: 'next',
    label: 'A next action was always present',
    measure: 'At every half-second sample in play, the session exposed an objective, a live wave, a dock range or an onboarding instruction.',
  }),
});

export function cardLine(id) {
  return CARD_LINES.find((row) => row.id === id) || null;
}

export function visionMoment(id) {
  return VISION_MOMENTS.find((row) => row.id === id) || null;
}

/** Every M line has a machine check, and every check points at a real M line. */
export function coverage() {
  const rows = CARD_LINES.map((row) => ({
    id: row.id,
    number: row.number,
    line: row.line,
    primary: row.primary,
    machine: row.machine,
    vision: row.vision,
    owner: !!row.owner,
  }));
  const m = rows.filter((row) => row.primary === 'M');
  return {
    lines: rows,
    machineLines: m.length,
    machineCovered: m.filter((row) => row.machine && MACHINE_CHECKS[row.machine]).length,
    complete: m.every((row) => row.machine && MACHINE_CHECKS[row.machine]),
    visionMoments: VISION_MOMENTS.length,
  };
}

/** A card line's verdict, from its sub-check statuses. Owner feeling is never a pass. */
export function lineVerdict({ machine = null, vision = null, hasOwner = true } = {}) {
  if (machine === 'FAIL' || vision === 'FAIL') return 'FAIL';
  if (machine === 'PASS' && (!vision || vision === 'PASS')) {
    // The owner still makes the call on every line that has an owner question. A machine pass
    // is reported as OWNER, never as the owner's tick.
    return hasOwner ? 'OWNER' : 'PASS';
  }
  if (machine === 'PASS' || vision === 'PASS') return 'OWNER';
  return hasOwner ? 'OWNER' : 'FAIL';
}
