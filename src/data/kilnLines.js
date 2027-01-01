// Kiln's fight lines: one frozen row per thing she thinks worth a word, keyed to its bus event.
// src/systems/survivalAnnounce.js is the one speaker: one deed line a round, one per row per run.
// The line said is set by the run's luck seed and the row, never by state.rng and never by the profile.
export const KILN_LINES = Object.freeze({
  'throw:heavy': Object.freeze({
    on: 'hero:beat',
    when: Object.freeze({ cause: 'throwKillHeavy' }),
    perRun: 1,
    foundryOnly: false,
    afterS: 0,
    lines: Object.freeze([
      'Big one down. Small one did it.',
      'That hull cost more than you.',
      'The crowd felt that in their teeth.',
      'Big hull, big bill. Not yours.',
    ]),
  }),
  'throw:carom': Object.freeze({
    on: 'hero:beat',
    when: Object.freeze({ cause: 'caromKill' }),
    perRun: 1,
    foundryOnly: false,
    afterS: 0,
    lines: Object.freeze([
      'They do your work for you.',
      'Two birds. One Wasp.',
      'Their mess. Your kill.',
      'Both on the same shift.',
    ]),
  }),
  'rope:tumble': Object.freeze({
    on: 'massline:tumbled',
    when: null,
    perRun: 1,
    foundryOnly: false,
    afterS: 0,
    lines: Object.freeze([
      'He’s seen all four walls now.',
      'There goes his lunch.',
      'Wait till he tries to stand.',
      'Which end’s the bow now?',
    ]),
  }),
  'totem:first': Object.freeze({
    on: 'launchTotem:fired',
    when: Object.freeze({ tap: false }),
    breaksQuiet: true,
    free: true,
    perRun: 1,
    foundryOnly: false,
    afterS: 0,
    lines: Object.freeze([
      "Previous tenant's. I never asked.",
      'I wondered what that was for.',
      "It's rated for cargo. You'll do.",
      'Count your teeth.',
    ]),
  }),
  'star:round': Object.freeze({
    on: 'lagrange:slingshot',
    when: Object.freeze({ round: true }),
    breaksQuiet: true, // the first throw off round one's opening pair is what she is here to see
    perRun: 1,
    foundryOnly: false,
    afterS: 0,
    lines: Object.freeze([
      'Let go mid-orbit. Comes back faster.',
      "You let go. It didn't.",
      'Same load. In more of a hurry.',
      'You threw it away. Nearly.',
    ]),
  }),
  'star:burst': Object.freeze({
    on: 'lagrange:starBurst',
    when: null,
    perRun: 1,
    foundryOnly: false,
    afterS: 0,
    lines: Object.freeze([
      "Star's full. Yard's empty.",
      'You overfed it. Everybody got some.',
      'Duck.',
      "Let's see who peels off first.",
    ]),
  }),
  'rope:selfSling': Object.freeze({
    on: 'massline:selfSling',
    when: null,
    perRun: 1,
    foundryOnly: false,
    afterS: 0,
    lines: Object.freeze([
      'You went with it.',
      "You're the rock now.",
      'Almost left your seat behind.',
      'Should’ve weighed you first.',
    ]),
  }),
  'seeker:returned': Object.freeze({
    on: 'stunt:trickDetected',
    when: Object.freeze({ trickId: 'return_to_sender' }),
    perRun: 1,
    foundryOnly: false,
    afterS: 0,
    lines: Object.freeze([
      'Return to sender.',
      'It knew the way home.',
      'Wrong address. Right face.',
      'His missile, his problem.',
    ]),
  }),
  'machine:crush': Object.freeze({
    on: 'combat:crushed',
    when: Object.freeze({ lethal: true }),
    perRun: 1,
    foundryOnly: false,
    afterS: 0,
    lines: Object.freeze([
      'Pressed. Next.',
      'That’ll fit under the door.',
      'Fed to the works.',
      'Even the walls are working.',
    ]),
  }),
  'throw:wreck': Object.freeze({
    on: 'combat:thrownWreck',
    when: null,
    perRun: 1,
    foundryOnly: false,
    afterS: 0,
    lines: Object.freeze([
      'Dead ship, still working.',
      'The dead pull overtime here.',
      'One more shift out of him.',
      'Still had a mile in it.',
    ]),
  }),
  'pilot:nearMiss': Object.freeze({
    on: 'projectile:nearMiss',
    when: null,
    perRun: 1,
    foundryOnly: false,
    afterS: 45,
    lines: Object.freeze([
      "Paint's extra.",
      'Closer than your lawyer got.',
      'Missed. The bookies groaned.',
      'Nearly. The crowd stood up.',
    ]),
  }),
  'pilot:chipStolen': Object.freeze({
    on: 'swarm:chipStolen',
    when: null,
    perRun: 1,
    foundryOnly: false,
    afterS: 45,
    lines: Object.freeze([
      "He's pocketing your Scrap.",
      'That was yours. Was.',
      "Your money's leaving without you.",
      'Get your Scrap back.',
    ]),
  }),
  'chain:big': Object.freeze({
    on: 'swarm:chainTier',
    when: Object.freeze({ at: Object.freeze([50, 100, 200]) }),
    perRun: 1,
    foundryOnly: false,
    afterS: 0,
    lines: Object.freeze([
      'The bar stopped pouring.',
      'Nobody leaves during this bit.',
      "I'm raising ticket prices.",
      'The house is getting nervous.',
    ]),
  }),
  'breath:redraw': Object.freeze({
    on: 'run:pilotOfferRerolled',
    when: null,
    perRun: 1,
    foundryOnly: false,
    afterS: 0,
    lines: Object.freeze([
      'Cut them yourself, then.',
      'New hand. Same pilot.',
      'Nothing you’d wear?',
      "That's Scrap you won't see again.",
    ]),
  }),
  'breath:skip': Object.freeze({
    on: 'run:breathEndRequested',
    when: Object.freeze({ later: true }),
    perRun: 1,
    foundryOnly: false,
    afterS: 0,
    lines: Object.freeze([
      'Suit yourself.',
      'Keeping the old kit.',
      'Back in as you are.',
      'No deal. Back out you go.',
    ]),
  }),
  'boss:spoil': Object.freeze({
    on: 'swarm:announce',
    when: Object.freeze({ kind: 'spoil' }),
    perRun: 1,
    foundryOnly: false,
    afterS: 0,
    lines: Object.freeze([
      'Go on. Make it bite.',
      'Careful. Those are real teeth.',
      'Spoils. Still oily.',
      'Keep the change.',
    ]),
  }),
  'throw:first:crate': Object.freeze({
    on: 'entity:killed',
    when: null,
    perRun: 1,
    foundryOnly: false,
    afterS: 0,
    thrown: 'crate',
    lines: Object.freeze(['Mind the corners.']),
  }),
  'throw:first:rock': Object.freeze({
    on: 'entity:killed',
    when: null,
    perRun: 1,
    foundryOnly: false,
    afterS: 0,
    thrown: 'rock',
    lines: Object.freeze(["Rocks are free. Hulls aren't."]),
  }),
  'throw:first:wasp_swarmer': Object.freeze({
    on: 'entity:killed',
    when: null,
    perRun: 1,
    foundryOnly: false,
    afterS: 0,
    thrown: 'wasp_swarmer',
    lines: Object.freeze(['That was his friend.']),
  }),
  'throw:first:detonator_dart': Object.freeze({
    on: 'entity:killed',
    when: null,
    perRun: 1,
    foundryOnly: false,
    afterS: 0,
    thrown: 'detonator_dart',
    lines: Object.freeze(['That one came with a fuse.']),
  }),
});

/** The row's lines, or null. */
export function kilnLinesFor(key) {
  return KILN_LINES[key] ? KILN_LINES[key].lines : null;
}

/** Does a payload meet a row's `when`? Per key: an array means membership, { min } means
 *  Number(payload[key]) >= min, { not } means payload[key] !== not, anything else means strict
 *  equality. A null `when` always matches. */
export function kilnRowMatches(row, payload) {
  if (row.when === null) return true;
  for (const k of Object.keys(row.when)) {
    const want = row.when[k];
    if (Array.isArray(want)) {
      if (!want.includes(payload?.[k])) return false;
    } else if (want !== null && typeof want === 'object' && typeof want.min === 'number') {
      if (!(Number(payload?.[k]) >= want.min)) return false;
    } else if (want !== null && typeof want === 'object' && Object.prototype.hasOwnProperty.call(want, 'not')) {
      if (payload?.[k] === want.not) return false;
    } else if (payload?.[k] !== want) {
      return false;
    }
  }
  return true;
}
