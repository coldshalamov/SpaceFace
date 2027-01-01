// What Kiln says as the staged Foundry opens up. The room itself does the telling: these are asides, and nothing
// waits on them. The two hints come only when a stage has nobody left in it and its wall still stands.
// src/systems/survivalAnnounce.js says them, each row once a run and only in a run that has the level.
const story = (on, when, lines) => Object.freeze({ on, when: Object.freeze(when), free: true, lines: Object.freeze(lines) });

export const FOUNDRY_KILN_LINES = Object.freeze({
  'story:fuelStands': story('foundry:lateShips', { wallId: 'fuel_wall' }, [
    'That wall’s tin. Throw a Dart at it.',
    'Two more Darts. One wall. Think, darling.',
    'Darts go bang. Walls fall over.',
    'There’s fuel behind that wall. Throw something.',
  ]),
  'story:fuelFalls': story('foundry:wall', { wallId: 'fuel_wall', to: 'open', how: { not: 'stage' } }, [
    'I was saving that fuel.',
    'Now look what you’ve let the light into.',
    'That wall was here before me.',
    'You’ll find that on your bill.',
  ]),
  'story:doorStands': story('foundry:lateShips', { wallId: 'west_freight' }, [
    'That door hates a Bruiser. Throw one.',
    'Three good knocks and it opens.',
    'Crane’s full. Door’s shut. Work it out.',
    'Heavier, darling. It’s only a door.',
  ]),
  // The door is down and the room is empty: where to go, for a pilot who is waiting for more.
  'story:wayOpen': story('foundry:wayOpen', { wallId: 'west_freight', serial: 0 }, [
    'Door’s open, darling. After you.',
    'That hole’s for you. Fly through it.',
    'You made a hole. Use it.',
    'He left it open. Your turn.',
  ]),
  'story:wayOpenStill': story('foundry:wayOpen', { wallId: 'west_freight', serial: 1 }, [
    'Follow the rails past the broken door.',
    'Where the train came from. That way.',
    'Along the rails, darling. Through the hole.',
    'The rails go out. So do you.',
  ]),
  'story:trainComes': story('freight:train', { phase: 'running', wave: 4 }, [
    'He only ever needed a door.',
    'Years late, and still no brakes.',
    'You let it out. You feed it.',
    'So that’s where I left it.',
  ]),
});
