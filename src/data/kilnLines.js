// Kiln's fight lines: one frozen row per throw or Rope deed, keyed to its bus event.
// CONTENT-KILN-LINE-BANK speaks a row by the rules in LINE-BANKS section 2.1 (per-run cap, seed pick).
// The line said is set by the run seed and the per-run count, never by state.rng and never by the profile.
export const KILN_LINES = Object.freeze({
  'throw:plough': Object.freeze({
    on: 'combat:ploughKill',
    when: null,
    perRun: 3,
    foundryOnly: false,
    lines: Object.freeze([
      'Still moving. Still killing.',
      "It didn't even slow down.",
      'Thrown once. Billed twice.',
      'That rock had somewhere to be.',
      'Momentum. The cheapest gun in the house.',
      'One throw, and it keeps working.',
      'Nobody told it to stop.',
      'Freight with opinions.',
    ]),
  }),
  'throw:heavy': Object.freeze({
    on: 'hero:beat',
    when: Object.freeze({ cause: 'throwKillHeavy' }),
    perRun: 2,
    foundryOnly: false,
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
    perRun: 2,
    foundryOnly: false,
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
  'rope:razor': Object.freeze({
    on: 'tether:releaseRated',
    when: Object.freeze({ classification: 'razor' }),
    perRun: 2,
    foundryOnly: false,
    lines: Object.freeze([
      'Let go at the right time. Rare.',
      'Clean release. The bookies hate clean.',
      'Top of the swing. Textbook nobody reads.',
      "That's a release. Frame it.",
      'Swing, let go, invoice.',
      "You've done that before.",
      'Somebody taught you that. Pay them.',
      'Not bad. Nobody heard me say that.',
    ]),
  }),
  'kill:chain': Object.freeze({
    on: 'combat:chainKill',
    when: null,
    perRun: 2,
    foundryOnly: false,
    lines: Object.freeze([
      'One went off. So did his friend.',
      'Dominoes. I love dominoes.',
      'Chain reaction. Cheaper than ammunition.',
      'He took the neighbours with him.',
      'Pop, pop. Thrift.',
      'Two for one. Discounts end tonight.',
      'Contagious, that.',
      'Explosions are social.',
    ]),
  }),
  'chain:slam': Object.freeze({
    on: 'chain:slam',
    when: null,
    perRun: 2,
    foundryOnly: false,
    lines: Object.freeze([
      'Bodies meeting bodies. My favourite meeting.',
      "Slammed. That's the technical term.",
      'Steel on steel. Nobody wins but me.',
      'Hard handshake.',
      'Doors slam. So do Wasps.',
      "That's going on the poster.",
      'Introductions made. Forcefully.',
      'Crumple zone found.',
    ]),
  }),
  'wreck:split': Object.freeze({
    on: 'wreck:split',
    when: null,
    perRun: 2,
    foundryOnly: false,
    lines: Object.freeze([
      'In pieces. Collect the set.',
      "Now it's ammunition.",
      'Free parts. Sharp edges.',
      'Assembly no longer required.',
      'One hull, many opinions.',
      'Scattered. Every piece a souvenir.',
      'Recycling. Very responsible.',
      "That's a kit now.",
    ]),
  }),
  'rope:tumble': Object.freeze({
    on: 'massline:tumbled',
    when: null,
    perRun: 2,
    foundryOnly: false,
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
  'rope:sweep': Object.freeze({
    on: 'massline:sweepImpact',
    when: null,
    perRun: 2,
    foundryOnly: false,
    lines: Object.freeze([
      'Swung it like you meant it.',
      'Wrecking ball. Classic for a reason.',
      'Long rope, short conversation.',
      'Sweeping up. Nobody asked.',
      "That's housekeeping with a rope.",
      'Round it went. Through them it went.',
      'Big arc. Bigger bill.',
      'They queued. You swung.',
    ]),
  }),
  'rope:selfSling': Object.freeze({
    on: 'massline:selfSling',
    when: null,
    perRun: 1,
    foundryOnly: false,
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
  'rope:snare': Object.freeze({
    on: 'massline:snareCaught',
    when: null,
    perRun: 1,
    foundryOnly: false,
    lines: Object.freeze([
      'Caught one. Ugly, but yours.',
      'Snared. Like a cheap rabbit.',
      'Gotcha, says the rope.',
      'He flew into it. They do.',
      'Trap sprung. Tenant acquired.',
      'Patience pays. Rarely, but today.',
      'Netted. Thrashing included.',
      "Should've read the floor.",
    ]),
  }),
  'seeker:returned': Object.freeze({
    on: 'swarm:returnToSender',
    when: null,
    perRun: 2,
    foundryOnly: false,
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
    perRun: 2,
    foundryOnly: false,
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
    perRun: 2,
    foundryOnly: false,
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
