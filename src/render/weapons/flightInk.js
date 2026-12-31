import { Color } from 'three';
import { collectAttackModifiers, isSurvivalRunLive } from '../../combat/adventureAttackReaders.js';
import { shownPierceEnds } from '../../combat/adventureSalvoView.js';
import { SWARM_RANK_BOUNCE_ID, SWARM_RANK_PIERCE_ID } from '../../data/swarmRanks.js';
import { BOLT_WEAPON_HUES, boltHueForWeapon, boltWeaponHueFamily } from './boltHue.js';
import { RIBBON_PROFILE } from './recipes.js';

// The same six pairs feed every visible head. Decode them once, including
// the special pierce colours, instead of parsing CSS on every frame.
const linear = new Map();
for (const family of Object.values(BOLT_WEAPON_HUES)) {
  for (const hue of Object.values(family)) {
    linear.set(hue, { head: hue.core, tail: hue.sheath,
      core: new Color(hue.core), sheath: new Color(hue.sheath) });
  }
}
const gold = { head: 0xffed86, tail: 0xff880d, core: new Color(0xfff8d6), sheath: new Color(0xffae18) };

const hot = { head: 0xffffff, tail: 0x86d8ff, core: new Color(0xffffff), sheath: new Color(0xd4f6ff),
  profile: RIBBON_PROFILE.FILAMENT };

export function boltInk(recipe, team, threaded, hotStreak = false) {
  if (hotStreak) return hot;
  if (threaded) return gold;
  const family = recipe.weaponHueFamily === undefined ? boltWeaponHueFamily(recipe) : recipe.weaponHueFamily;
  return linear.get(boltHueForWeapon(family, team));
}

// Carry the contact colours back along the wake. Violet compression collars
// lead into a bank, cold mint into a through-cut. A combined load carries
// both on one cord, without the moving cross-section cost of a plasma fork.
const bank = { profile: RIBBON_PROFILE.CORD, width: 1, head: 0xbd8cff, tail: 0x7532ff };
const pierce = { profile: RIBBON_PROFILE.FILAMENT, width: .82, head: 0x65fff4, tail: 0x009cbd };
const both = { profile: RIBBON_PROFILE.CORD, width: 1, head: 0x59ecff, tail: 0xad39ff };

// This is a mark of the loadout at admission. Only contact receipts show
// whether a particular shot actually turned or punched through a hull.
// Read the same fitted rigs, pilot skills and live run modifiers as combat,
// once per build change. Never rebuild attack stacks per shot or per tick.
export function createPlayerWakeReader() {
  let fit, nodes, modifiers, bounceRank, pierceRank, hadLoan, current = null;
  return function playerWake(state, player) {
    const run = isSurvivalRunLive(state.run) ? state.run : null;
    const pilot = run ? run.pilot : state.player?.pilot;
    const fittings = player.data?.fittings ?? player.fittings;
    const bounce = pilot?.fitted?.[SWARM_RANK_BOUNCE_ID];
    const piercing = pilot?.fitted?.[SWARM_RANK_PIERCE_ID];
    // The page sees the worker's expiry clocks. Resolve them at admission so
    // a volley already travelling keeps its colour when a loan runs out.
    const loan = !run && !!shownPierceEnds(state);
    if (hadLoan === loan && fit === fittings && nodes === pilot?.nodes && modifiers === run?.modifiers
      && bounceRank === bounce && pierceRank === piercing) return current;
    fit = fittings;
    nodes = pilot?.nodes;
    modifiers = run?.modifiers;
    bounceRank = bounce;
    pierceRank = piercing;
    hadLoan = loan;
    let turns = false, penetrates = loan;
    for (const [id] of collectAttackModifiers(state, player)) {
      if (id === 'mod_bank_shot') turns = true;
      if (id === 'mod_piercing_core') penetrates = true;
    }
    current = turns ? (penetrates ? both : bank) : (penetrates ? pierce : null);
    return current;
  };
}
