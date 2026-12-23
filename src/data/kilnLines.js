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
      'Heavy meets heavier. Physics wins.',
      'That hull cost more than you.',
      'The crowd felt that in their teeth.',
      "Somebody's insurer just sat down.",
      'Big hull, big bill. Not yours.',
      "Mass is a language. You're fluent.",
      'He brought armour. You brought a rock.',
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
      'Friendly fire, unfriendly friend.',
      'He hit his mate. Delightful.',
      'Outsourcing. Very modern.',
      'Their mess. Your kill.',
      'Teamwork. Theirs, sadly.',
      'You bowled. They fell.',
    ]),
  }),
  'rope:tumble': Object.freeze({
    on: 'massline:tumbled',
    when: null,
    perRun: 1,
    foundryOnly: false,
    afterS: 0,
    lines: Object.freeze([
      'Round and round he goes.',
      "He's a bowling ball now.",
      'Head over heels. Mostly heels.',
      "Somebody's lost their bearings.",
      'Spinning hull. Loaded question.',
      "He'll be sick in a second.",
      "That's not flying. That's falling sideways.",
      "Tumbling. The crowd's leaning left.",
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
      'The star pays interest.',
      'It went round for a running start.',
      'Same load. In more of a hurry.',
      'I hope you moved.',
      'You threw it away. Nearly.',
      "I'd charge it for a second ride.",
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
      "I'll pay out on the walls.",
      "The little one's had enough.",
      'Nice of you to include yourself.',
      "That's one way to spread the field.",
      'All that over one last bite.',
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
      'Threw yourself. Bold.',
      'Pilot as ammunition. Good casting.',
      "You're the rock now.",
      'Slingshot. Insurers hate slingshots.',
      'Off the anchor like a cork.',
      'Fast exit. Faster entrance.',
      'Showing off for the cheap seats.',
      "That's one way to leave.",
    ]),
  }),
  'seeker:returned': Object.freeze({
    on: 'swarm:returnToSender',
    when: null,
    perRun: 1,
    foundryOnly: false,
    afterS: 0,
    lines: Object.freeze([
      'Return to sender.',
      'Postage due.',
      'It knew the way home.',
      'Signed for. Returned.',
      'Wrong address. Right face.',
      'His missile, his problem.',
      'Refused delivery. Loudly.',
      "They'll check the label next time.",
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
      "The machinery's on your side today.",
      'Flat-pack hull.',
      'Stamped and filed.',
      'Hydraulics. Undefeated.',
      "That's a ten-tonne opinion.",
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
      'Recycled him into his friend.',
      'The dead pull overtime here.',
      'Wreck on wreck. Tidy.',
      'Junk delivering junk.',
      "He's been dead longer than you think.",
      'Second career for that hull.',
      'Corpse with a job.',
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
      'That parted your hair.',
      'Missed. The bookies groaned.',
      'Close. Not close enough. Pity.',
      'Somebody felt that breeze.',
      "Scratch it and they'll bill you.",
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
      'Thief. I respect a thief.',
      'That was yours. Was.',
      'Pickpocket in the house.',
      'Sticky fingers. Magnetic, even.',
      "Your money's leaving without you.",
      'Robbed on camera. Humiliating.',
      "He's taking a cut. Unlicensed.",
    ]),
  }),
  'chain:big': Object.freeze({
    on: 'swarm:chainTier',
    when: Object.freeze({ at: Object.freeze([50, 100, 200]) }),
    perRun: 1,
    foundryOnly: false,
    afterS: 0,
    lines: Object.freeze([
      "Somebody's showing off. Continue.",
      'The bar stopped pouring.',
      'Nobody leaves during this bit.',
      "I'm raising ticket prices.",
      "That's not a streak. That's a career.",
      'The house is getting nervous.',
      'The insurer just fainted.',
      "We'll be telling this one.",
    ]),
  }),
  'breath:redraw': Object.freeze({
    on: 'run:pilotOfferRerolled',
    when: null,
    perRun: 1,
    foundryOnly: false,
    afterS: 0,
    lines: Object.freeze([
      'Picky. I like picky.',
      'Nothing good enough? Shocking.',
      'Reshuffled. The house loves fees.',
      'Waiting for a miracle. Cute.',
      'New hand. Same pilot.',
      'Fussy. Fussy lives longer.',
      "That's Scrap you won't see again.",
      "The deck's not personal. Mostly.",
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
      'Nothing? Monk.',
      'Travelling light. Brave or broke.',
      'Saving room for regret.',
      'No card. Bold. Stupid, but bold.',
      'Passed. The deck is offended.',
      "Purist. We'll see.",
      'Hands in pockets. Fine.',
    ]),
  }),
  'boss:spoil': Object.freeze({
    on: 'swarm:spoilBolted',
    when: null,
    perRun: 1,
    foundryOnly: false,
    afterS: 0,
    lines: Object.freeze([
      "Wear it. It's still warm.",
      'His gun. Your hull. Cosy.',
      'Trophy bolted. The crowd approves.',
      "Dead man's kit. Fits well.",
      'Spoils. Still oily.',
      'Second-hand. First-rate.',
      'Bolted on. No returns.',
      "He won't be needing it.",
    ]),
  }),
  'throw:first:crate': Object.freeze({
    on: 'entity:killed',
    when: null,
    perRun: 1,
    foundryOnly: false,
    afterS: 0,
    thrown: 'crate',
    lines: Object.freeze(['Shipping and handling.']),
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
    lines: Object.freeze(['Return to sender.']),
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
