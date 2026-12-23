// CONTENT-DARES-THIRTY — Madame Kiln's thirty dares as one data table
// (plans/first-hour/briefs/dir.swarm-meta.md Part C).
//
// Pure frozen data, no imports. Each row is Kiln's billing line (eight words
// or fewer, dry, never cheering), the class of its rule, the round whose
// clear keeps it, the room or hull that keeps it on offer, the stencil mark
// a kept dare pays, and the rule the watcher reads. SIM-DARE-WATCH watches
// these, CONTENT-MARKS stamps the mark, PLAY-KILN-DARE-SLIP offers three at
// the door, and CONTENT-KILN-LINE-BANK speaks each line as `dare:<id>` —
// this table is the one source for the words.

export const SWARM_DARES = Object.freeze([
  Object.freeze({ id: 'no_guns', line: "No guns. I'll know.", cls: 'watched', wonAt: 10, where: 'any', mark: 'Ten without firing', rule: Object.freeze({ on: 'fire' }) }),
  Object.freeze({ id: 'thrown_only', line: 'Everything you kill, you must have thrown.', cls: 'watched', wonAt: 10, where: 'any', mark: 'Throws only', rule: Object.freeze({ on: 'facts', gunKillsMax: 0, ordnanceKillsMax: 0 }) }),
  Object.freeze({ id: 'one_hull_point', line: "One hull point. Don't bleed on my floor.", cls: 'watched', wonAt: 5, where: 'any', mark: 'Kept the last point', rule: Object.freeze({ on: 'hullHit' }) }),
  Object.freeze({ id: 'rope_only', line: 'Rope only. Call it a hobby.', cls: 'watched', wonAt: 10, where: 'any', mark: 'Rope only', rule: Object.freeze({ on: Object.freeze(['fire', 'cast', 'field']) }) }),
  Object.freeze({ id: 'quiet_five', line: 'Five rounds. Not one shot.', cls: 'watched', wonAt: 5, where: 'any', mark: 'Five without firing', rule: Object.freeze({ on: 'fire' }) }),
  Object.freeze({ id: 'buy_nothing', line: 'Buy nothing till ten.', cls: 'watched', wonAt: 10, where: 'any', mark: 'Spent nothing', rule: Object.freeze({ on: 'buy' }) }),
  Object.freeze({ id: 'maw_by_room', line: 'The Maw dies by the room.', cls: 'watched', wonAt: 5, where: 'helios_core', mark: 'Room killed Maw', rule: Object.freeze({ on: 'bossBy' }) }),
  Object.freeze({ id: 'one_tap', line: 'One Tap. Choose well.', cls: 'watched', wonAt: 10, where: 'any', mark: 'One tap or less', rule: Object.freeze({ on: 'buy', kind: 'tap', max: 1 }) }),
  Object.freeze({ id: 'no_repeats', line: 'No power twice in a row.', cls: 'watched', wonAt: 10, where: 'any', mark: 'Never doubled up', rule: Object.freeze({ on: 'sameBranch' }) }),
  Object.freeze({ id: 'maw_last', line: 'The Maw goes last. Manners.', cls: 'watched', wonAt: 5, where: 'helios_core', mark: 'Killed Maw last', rule: Object.freeze({ on: 'bossLast' }) }),
  Object.freeze({ id: 'no_rope', line: 'No Rope. See how you like it.', cls: 'watched', wonAt: 10, where: 'any', mark: 'Left Rope idle', rule: Object.freeze({ on: 'latch' }) }),
  Object.freeze({ id: 'pocket_cards', line: 'Keep your cards in your pocket.', cls: 'watched', wonAt: 5, where: 'any', mark: 'Kept every card', rule: Object.freeze({ on: 'card' }) }),
  Object.freeze({ id: 'freight_five', line: "Five by freight. I'm counting.", cls: 'count', wonAt: 10, where: 'helios_core', mark: 'Freight took five', rule: Object.freeze({ sum: 'freightKills', atLeast: 5 }) }),
  Object.freeze({ id: 'crusher_three', line: 'Feed my crusher three.', cls: 'count', wonAt: 10, where: 'helios_core', mark: 'Crushed three', rule: Object.freeze({ sum: 'crusherKills', atLeast: 3 }) }),
  Object.freeze({ id: 'no_repairs', line: 'No repairs. Scars are cheaper.', cls: 'watched', wonAt: 10, where: 'any', mark: 'Skipped repairs', rule: Object.freeze({ on: 'buy', kind: 'repair' }) }),
  Object.freeze({ id: 'no_crate', line: 'Leave my Crate alone.', cls: 'watched', wonAt: 10, where: 'any', mark: 'Skipped the crate', rule: Object.freeze({ on: 'buy', kind: 'crate' }) }),
  Object.freeze({ id: 'crate_only', line: 'Guns from the Crate. Nowhere else.', cls: 'watched', wonAt: 10, where: 'any', mark: 'Crate guns only', rule: Object.freeze({ on: 'buy', kind: 'wall_gun' }) }),
  Object.freeze({ id: 'no_mind', line: 'Keep your mind to yourself.', cls: 'watched', wonAt: 10, where: 'any', mark: 'Never cast', rule: Object.freeze({ on: 'cast' }) }),
  Object.freeze({ id: 'clocked', line: 'Five rounds inside five minutes.', cls: 'count', wonAt: 5, where: 'any', mark: 'Five under five', rule: Object.freeze({ sum: 'timeS', atMost: 300 }) }),
  Object.freeze({ id: 'fast_lane', line: 'Faster ships. Same pay.', cls: 'set', wonAt: 10, where: 'any', mark: 'Beat the fast pack', rule: Object.freeze({ threat: 'fast_lane' }) }),
  Object.freeze({ id: 'thick_pack', line: 'More of them. Same door.', cls: 'set', wonAt: 10, where: 'any', mark: 'Beat the big pack', rule: Object.freeze({ threat: 'thick_pack' }) }),
  Object.freeze({ id: 'armoured_elites', line: 'Champions wear plate tonight.', cls: 'set', wonAt: 10, where: 'any', mark: 'Beat plated champs', rule: Object.freeze({ threat: 'armoured_elites' }) }),
  Object.freeze({ id: 'deal_stands', line: 'The deal is the deal.', cls: 'set', wonAt: 10, where: 'any', mark: 'Kept the deal', rule: Object.freeze({ threat: 'no_rerolls' }) }),
  Object.freeze({ id: 'draftless', line: 'Fly what you brought. Nothing else.', cls: 'set', wonAt: 10, where: 'any', mark: 'Skipped the draft', rule: Object.freeze({ threat: 'draftless' }) }),
  Object.freeze({ id: 'ten_thrown', line: 'Ten thrown before round six.', cls: 'count', wonAt: 5, where: 'any', mark: 'Threw ten', rule: Object.freeze({ sum: 'roomKills', atLeast: 10 }) }),
  Object.freeze({ id: 'throat_three', line: 'Three down the throat. Feed it.', cls: 'count', wonAt: 10, where: 'lagrange_crucible', mark: 'Fed three', rule: Object.freeze({ sum: 'swallowed', atLeast: 3 }) }),
  Object.freeze({ id: 'sling_three', line: 'Sling three round the well.', cls: 'count', wonAt: 10, where: 'lagrange_crucible', mark: 'Slung three', rule: Object.freeze({ sum: 'slingKills', atLeast: 3 }) }),
  Object.freeze({ id: 'shatter_five', line: 'Shatter five. Mind the frost.', cls: 'count', wonAt: 10, where: 'cryo_drift', mark: 'Shattered five', rule: Object.freeze({ sum: 'shatterKills', atLeast: 5 }) }),
  Object.freeze({ id: 'shock_three', line: 'Hot, then cold. Three times.', cls: 'count', wonAt: 10, where: 'cryo_drift', mark: 'Shocked three', rule: Object.freeze({ sum: 'shockKills', atLeast: 3 }) }),
  Object.freeze({ id: 'mule_thirty', line: 'In a Mule. All thirty. Go on.', cls: 'count', wonAt: 30, where: 'hull:ship_mule', mark: 'Thirty in a Mule', rule: Object.freeze({ clear: 30 }) }),
]);

export const KILN_DARE_LINES = Object.freeze({
  broke: Object.freeze(['Saw that.', 'Noted.', "That's the dare gone."]),
  kept: 'Fine. Wear it.',
  slip: "Pick one. Or don't.",
});

export const SWARM_DARE_BY_ID = Object.freeze(Object.fromEntries(
  SWARM_DARES.map((d) => [d.id, d]),
));

/** The rows on offer in this room with this hull, in table order. */
export function eligibleDares(arenaId, hullId) {
  return SWARM_DARES.filter(
    (d) => d.where === 'any' || d.where === arenaId || d.where === `hull:${hullId}`,
  );
}

/**
 * The three dares on the slip for a pilot with `finishedRuns` finished runs:
 * the fixed rotation through the eligible rows, repeats removed (fewer than
 * three when the eligible list is short, none when it is empty).
 */
export function dareOffer(eligible, finishedRuns) {
  if (!eligible || eligible.length === 0) return [];
  const out = [];
  for (let i = 0; i < 3; i += 1) {
    const row = eligible[(3 * finishedRuns + i) % eligible.length];
    if (!out.includes(row)) out.push(row);
  }
  return out;
}
