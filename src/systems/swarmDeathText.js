// The live warning and the debrief use the same names for the killing blow.
import { physicalWeaponLabelFromDamage, weaponLabel } from '../combat/playerDefeat.js';

/* --- PQ-174.06: death names its cause and the telegraph the player missed. ------------------
 *
 * A cause is a physical fact — WHAT hit the player, with WHAT, from WHERE, through WHICH
 * layer — never "you were killed by an Elite". A telegraph is the tell that preceded it
 * with its lead time in milliseconds. Both are pure builders over data the run already
 * recorded, so a check can assert them without a DOM or a live run.
 * ----------------------------------------------------------------------------------------- */

/** Player words for the telegraph kinds the sim actually emits. An unknown kind is humanised
 * from its id — never dropped to a generic fallback. */
export const TELEGRAPH_WORDS = Object.freeze({
  weapon_charge: 'Weapon charge',
  broadside_charge: 'Broadside charge',
  swarmer_vent: 'Swarmer vent',
  broadside_desperation: 'Desperation battery',
  attach_spool: 'Attack spool-up',
  field_spool: 'Drag-field spool',
  wake_mines: 'Mine wake',
});

export function telegraphWord(kind) {
  if (typeof kind === 'string' && kind.length > 0) {
    const known = TELEGRAPH_WORDS[kind];
    if (known) return known;
    const words = String(kind).replace(/^(ai|doctrine)_/, '').split('_').filter(Boolean)
      .map((word) => (word.length === 1 ? word.toUpperCase() : word[0].toUpperCase() + word.slice(1)))
      .join(' ');
    if (words) return words;
  }
  return 'Incoming fire';
}

export function closingSpeedPhrase(receipt) {
  const recorded = receipt?.closingHullsPerS;
  if (recorded == null) return '';
  const hulls = Number(recorded);
  if (!Number.isFinite(hulls)) return '';
  if (hulls <= 0.05) return ' · not closing';
  return ` · closing ${hulls.toFixed(1)} hulls/s`;
}

/**
 * The physical fact of a death, as one line. Never the generic "you died": with a receipt it
 * names attacker, weapon, bearing and layer; with only a damage trail it names the weapon fire
 * that took the ship apart; with nothing at all it says the fire was unidentified rather than
 * pretending a cause exists.
 */
export function deathCauseText(receipt, trail = []) {
  if (receipt && typeof receipt === 'object') {
    const rawAttacker = receipt.attacker || (receipt.source && receipt.source.label) || '';
    const attackerNamed = rawAttacker && rawAttacker !== 'Unidentified attacker' && rawAttacker !== 'Unknown contact';
    const attacker = attackerNamed ? rawAttacker
      : (receipt.physicalLabel ? receipt.physicalLabel[0].toUpperCase() + receipt.physicalLabel.slice(1) : 'Enemy fire');
    // SFQ-B058 — a known gun reads as its name; a physical kill (whip, thrown
    // mass, collision slam) reads as the plain-word impact label the defeat
    // receipt resolved, never 'unidentified weapon'.
    const physicalFallback = physicalWeaponLabelFromDamage(receipt)
      || (typeof receipt.weapon === 'string' && receipt.weapon && !receipt.weapon.includes('_')
        ? receipt.weapon : null);
    // 04_SWARM.md §8 — the killer is never unnamed: with no weapon the line falls
    // back to the attacking hull's own display name, and the last resort stays plain
    // words rather than "unidentified weapon" or "Unidentified attacker".
    const hullName = attackerNamed ? attacker : null;
    const weapon = receipt.source?.kind === 'environment'
      ? receipt.physicalLabel || 'Environmental impact'
      : receipt.weapon || physicalFallback || hullName || 'direct fire';
    const direction = receipt.direction || 'bearing unknown';
    const layer = receipt.dominantLayer || 'hull';
    return `${attacker} · ${weapon} · ${direction}${closingSpeedPhrase(receipt)} · ${layer} breach`;
  }
  const entries = Array.isArray(trail) ? trail.filter((e) => e && typeof e === 'object') : [];
  if (entries.length) {
    const byWeapon = new Map();
    for (const entry of entries) {
      const id = typeof entry.weaponId === 'string' && entry.weaponId ? entry.weaponId : null;
      byWeapon.set(id, (byWeapon.get(id) || 0) + 1);
    }
    const top = [...byWeapon.entries()].sort((a, b) => b[1] - a[1])[0][0];
    return `${top ? weaponLabel(top) : 'Crossfire'} took you apart — no single hull to name.`;
  }
  return 'Enemy fire took you apart — no single hull to name.';
}
