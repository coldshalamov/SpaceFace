// The roll. It runs three times in the opening: the prison takes it, then you do, then the far side answers.
// One list, one timer. It walks the list, stops dead at whoever has to answer with a hand, and waits.
export const NOD_S = 0.28;

/**
 * order: ids in the order they are called. hand: the id the player answers for.
 * swaps: { id: other }, `other` nods in that place instead. last: who nods after the hand. cover: seconds before
 * `last` answers for the hand as well.
 */
export function makeRoll({ order, hand, last = null, step = 0.07, swaps = {}, cover = 4, after = 0.35, hold = 0.5 }) {
  return { order, hand, last, step, swaps, cover, after, hold, i: 0, wait: 0, waited: null, moved: 0, nods: new Map(),
    answered: null, covered: false, done: false };
}

/** Accumulate screen pixels after the call. Camera motion never counts. */
export function stepRoll(roll, now, dt, travel = 0) {
  if (roll.done) return;
  const nod = id => roll.nods.set(id, now);
  if (roll.answered !== null) {
    const at = now - roll.answered;
    if (roll.covered && roll.covered !== 'twice' && at >= roll.after) {
      roll.covered = 'twice';
      nod(roll.last);
      roll.answered = now;
    } else if (!roll.covered && at >= roll.after) {
      if (roll.last !== null) nod(roll.last);
      roll.done = true;
    } else if (roll.covered === 'twice' && at >= NOD_S) roll.done = true;
    return;
  }
  if (roll.waited !== null) {
    const waiting = now - roll.waited;
    roll.moved += travel;
    // A hand that was already moving still gets its silence.
    if (roll.moved > 30 && waiting >= roll.hold) {
      nod(roll.hand);
      roll.answered = now;
    } else if (waiting >= roll.cover && roll.last !== null) {
      nod(roll.last);
      roll.covered = true;
      roll.answered = now;
    }
    return;
  }
  for (roll.wait -= dt; roll.wait <= 0 && roll.i < roll.order.length; roll.wait += roll.step) {
    const id = roll.order[roll.i++];
    if (id === roll.hand) {
      roll.waited = now;
      roll.moved = 0;
      return;
    }
    nod(roll.swaps[id] ?? id);
    // A neighbour covering the previous place has to get their head back up.
    if (roll.swaps[id] != null && roll.swaps[id] === roll.order[roll.i]) roll.wait += Math.max(0, NOD_S - roll.step);
  }
  if (roll.i >= roll.order.length) roll.done = true;
}

/** How far a lamp is dipped, 0 to 1. */
export function dip(roll, id, now) {
  const at = roll?.nods.get(id);
  const t = at === undefined ? 1 : (now - at) / NOD_S;
  return t >= 0 && t < 1 ? Math.sin(Math.PI * t) : 0;
}

/** Everybody holds still while it waits for you. */
export const hushed = roll => !!roll && roll.waited !== null && roll.answered === null;
