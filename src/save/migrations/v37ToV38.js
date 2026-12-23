// v37 -> v38: the living pointer has to be found in a New Game. A pilot whose save is older than that
// has been flying with a lit cursor all along, so it is already awake.
export function migrateV37ToV38(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return;
  if (!data.player || typeof data.player !== 'object' || Array.isArray(data.player)) data.player = {};
  const bond = data.player.pointerBond;
  if (!bond || typeof bond !== 'object' || Array.isArray(bond)) data.player.pointerBond = { awake: true };
}
