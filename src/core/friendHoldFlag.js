// ?friendHold=1: the trial of "1 holds them, 2 throws them" (src/systems/friendHold.js), for this launch only.
// Off by default and named in no menu. Like bigSwarmLaunch, the profile never learns it from a web address.
export function applyFriendHoldFlag(state, search, write = null) {
  if (new URLSearchParams(search || '').get('friendHold') !== '1') return false;
  const gameplay = state?.settings?.gameplay;
  if (!gameplay) return false;
  gameplay.friendHoldLaunch = true;
  // The sim worker keeps its own copy of the settings.
  write?.(state, 'settings.gameplay.friendHoldLaunch', true);
  return true;
}

export function friendHoldOn(state) {
  return state?.settings?.gameplay?.friendHoldLaunch === true;
}

export function friendHolds(state, body) {
  const held = state.fields?.hold?.held;
  return !!held && held.some((rec) => rec.landed && rec.id === body.id && rec.generation === body.occupantGeneration);
}

/** How much harder a carried or thrown body lands on a light ship than the light crowd's own sum. That sum takes 45 off
 *  a Reaver for a Wasp at 260, where the full solver breaks the same Reaver outright. */
export const FRIEND_HOLD_RAM = 5;

/** In the grip, or thrown from it and still flying. */
export function friendHoldCarries(state, body) {
  const hold = state.fields?.hold;
  return !!hold && (friendHolds(state, body)
    || (hold.flyUntil > state.tick && hold.thrown.some((t) => t.id === body.id && t.generation === body.occupantGeneration)));
}

/** Two bodies in one grip do each other no harm, nor do they hurt the pilot whose friend holds them. */
export function friendHoldNoHurt(state, a, b) {
  const hold = state.fields?.hold;
  if (!hold) return false;
  // A thrown knot leaves as one thing: its bodies may not break each other while they part.
  const safe = (body) => friendHolds(state, body)
    || (hold.clearUntil > state.tick && hold.thrown.some((t) => t.id === body.id && t.generation === body.occupantGeneration));
  if (a.id === state.playerId) return safe(b);
  if (b.id === state.playerId) return safe(a);
  return safe(a) && safe(b);
}
