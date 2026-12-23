// v38 -> v39: strange cargo. A pilot from before it existed has moved none of it, so it all lies where it
// was made.
export function migrateV38ToV39(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return;
  if (!data.player || typeof data.player !== 'object' || Array.isArray(data.player)) data.player = {};
  const strange = data.player.strange;
  if (!strange || typeof strange !== 'object' || Array.isArray(strange) || typeof strange.rows !== 'object') {
    data.player.strange = { rows: {}, told: {}, held: null, lit: null, deafUntil: 0, bodies: [] };
  }
}
