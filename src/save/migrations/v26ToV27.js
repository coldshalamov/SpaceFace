// v26 -> v27: weapon levels are gone from Swarm (fh2-feel-swarm-curve-09). The Bench
// stopped selling them and the read-back that re-applied them was deleted. A legacy
// envelope that still carries the old serialized run drops every `swarm_weapon_level`
// receipt, so a resumed run loads at stock gun rates. Current saves never serialize
// the run at all; this only guards historical captures. Pure + idempotent.
export function migrateV26ToV27(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return;
  const run = data.run;
  if (!run || typeof run !== 'object' || Array.isArray(run)) return;
  const strip = (list) => {
    if (!Array.isArray(list)) return false;
    const kept = list.filter((row) => !(row && typeof row === 'object' && row.kind === 'swarm_weapon_level'));
    if (kept.length === list.length) return false;
    list.length = 0;
    list.push(...kept);
    return true;
  };
  strip(run.modifiers);
  if (run.modifiers && typeof run.modifiers === 'object' && !Array.isArray(run.modifiers)) {
    strip(run.modifiers.modifiers);
  }
}
