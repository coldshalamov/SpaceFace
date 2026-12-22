// P2 — parts that explain themselves.
//
// The catalogue contract:
//   - every purchasable module and weapon has a role, a sentence that is not just its name, a
//     tier word, an intent, and an honest preview state;
//   - no role bucket swallows the catalogue ("Utility" is a last resort, not 40% of it);
//   - the duplicate detector uses authored signatures, never role+intent+tier;
//   - the fitter's ordering is intent-first within ONE selected slot list, not a global claim.
//
// Run: node --test test/part-facts.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';

import { MODULES } from '../src/data/modules.js';
import { WEAPONS } from '../src/data/weapons.js';
import { BOMB_DEFS, BOMB_IDS } from '../src/data/bombs.js';
import { ATTACK_TRAITS } from '../src/data/attackTraits.js';
import { arsenalIdentity } from '../src/data/arsenalIdentity.js';
import { codexPageById } from '../src/data/codexPages.js';
import { draftCatalogFor } from '../src/data/survivalDraft.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { swarmFightReason } from '../src/data/swarmCatalog.js';
import {
  PART_DISPLAY_NAMES,
  PART_INTENTS,
  PART_PREVIEW_MANIFEST,
  SLOT_DEFAULT_INTENT,
  duplicateGroups,
  intentDiffersFromSlot,
  partFacts,
  partSignature,
  sortIdsByIntent,
  tierWordFor,
} from '../src/ui/ship/partFacts.js';

const PURCHASABLE = [...MODULES, ...WEAPONS]
  .filter((def) => def.purchasable !== false && !def.retiredInto);
const CATALOG = [...MODULES, ...WEAPONS];
const PURCHASABLE_MODULES = PURCHASABLE.filter((def) => def.slotType !== 'weapon');
const PURCHASABLE_WEAPONS = PURCHASABLE.filter((def) => def.slotType === 'weapon');

test('the catalogue counts are stated honestly: 213 modules+weapons, 161 purchasable, 169 with bombs', () => {
  // Where the count came from, so the next catalogue change knows what moved:
  //   39fe906efaf added three non-purchasable Kinetic Catalyst relic modules;
  //   b740fa368c7 added the Tumbler weapon (wpn_tumbler_m);
  //   b28a36673ad added the Incinerator Twin Laser M (wpn_incinerator_m);
  //   e8c819d1b3e added the Flamethrower S (wpn_flamethrower_s);
  //   fh2-feel-swarm-curve-09b deleted the Triad Mount rig (mod_triad_mount);
  //   da85c62a80d added the rank-one Twin Mount rig (mod_twin_mount_mk1), sold;
  //   3822eb7e57d added the built-in Hull Accretion growth (wpn_hull_accretion), never sold.
  assert.equal(CATALOG.length, 213);
  assert.equal(PURCHASABLE.length, 161);
  assert.equal(PURCHASABLE_MODULES.length, 130);
  assert.equal(PURCHASABLE_WEAPONS.length, 31);
  // Bombs are a separate catalogue: eight more purchasable ids that the module/weapon count above
  // does not contain. 161 + 8 = 169 purchasable ids overall.
  assert.equal(BOMB_IDS.length, 8);
  assert.equal(PURCHASABLE.length + BOMB_IDS.length, 169);
});

test('every purchasable part has role, sentence, tier, intent and an honest preview state', () => {
  assert.equal(PURCHASABLE.length, 161);
  for (const def of PURCHASABLE) {
    const facts = partFacts(def.id);
    assert.ok(facts, `${def.id} has facts`);
    assert.ok(facts.role && facts.role.length >= 2, `${def.id} has a role (${facts.role})`);
    assert.ok(facts.sentence && facts.sentence.length >= 12, `${def.id} has a full sentence`);
    assert.ok(facts.tier && /^Mk (I|II|III)$/.test(facts.tier), `${def.id} has an Mk word (${facts.tier})`);
    assert.ok(PART_INTENTS.some((intent) => intent.id === facts.intent), `${def.id} has a known intent`);
    assert.ok(Object.hasOwn(facts, 'previewId'), `${def.id} exposes the preview field`);
    if (facts.previewId != null) {
      assert.ok(Object.hasOwn(PART_PREVIEW_MANIFEST, def.id), `${def.id} preview resolves in the manifest`);
    } else {
      assert.equal(facts.previewState, 'not-built', `${def.id} does not claim a clip that does not exist`);
    }
    const nameWords = new Set(String(facts.name).toLowerCase().split(/\s+/));
    assert.ok(facts.sentence.toLowerCase() !== String(facts.name).toLowerCase(), `${def.id} sentence is not the name`);
    assert.ok(facts.sentence.toLowerCase().split(/\s+/).some((word) => !nameWords.has(word)), `${def.id} sentence adds a word the name does not`);
  }
});

test('the duplicate detector uses exact authored signatures, not role+intent+tier', () => {
  const ids = PURCHASABLE.map((def) => def.id);
  const groups = duplicateGroups(ids);
  assert.ok(groups.length > 100, `not a coarse bucket (${groups.length} groups)`);
  const largest = groups[0] ? groups[0].ids.length : 0;
  assert.ok(largest / ids.length < 0.6, `largest group is ${largest}/${ids.length}`);
  assert.equal(partSignature('mod_claw_anchor_s') === partSignature('mod_cargo_scanner_s'), false,
    'a claw anchor is not a cargo scanner');
  assert.equal(partSignature('mod_twin_mount') === partSignature('mod_forked_core'), false,
    'two different rigs with empty mods are not merged');

  // A true duplicate exists in the catalogue: the pristine and scarred ram plates have the same
  // slot, size, mass, draw, tier and authored modifier, so the probe must find them.
  assert.equal(partSignature('mod_ram_plate'), partSignature('mod_ram_plate_scarred'));
  const allGroups = duplicateGroups(MODULES.map((def) => def.id));
  assert.ok(allGroups.some((group) => group.ids.includes('mod_ram_plate')
    && group.ids.includes('mod_ram_plate_scarred')), 'the known true duplicate is found');

  // A false positive the old signature produced: the same `swingDrive` modifier at two different
  // sizes and masses is not an exact duplicate.
  assert.notEqual(partSignature('mod_swing_drive_m'), partSignature('mod_swing_drive_s'),
    'Swing Drive M and S are different fittings, not one duplicate');
});

test('no role bucket swallows the catalogue and no part is filed under a generic label', () => {
  const roles = new Map();
  for (const def of PURCHASABLE) {
    const facts = partFacts(def.id);
    roles.set(facts.role, (roles.get(facts.role) || 0) + 1);
  }
  const largest = Math.max(...roles.values());
  assert.ok(largest / PURCHASABLE.length < 0.3, `largest role bucket is ${largest}/${PURCHASABLE.length}`);
  // The generic labels are gone, not rare: the whole catalogue (sold, salvaged or built in) reads
  // as its own kind. "Utility" was 40% of the shelf and told a buyer nothing.
  const everyRole = new Set(CATALOG.map((def) => partFacts(def.id).role));
  for (const generic of ['Utility', 'Gun', 'Weapon', 'Tool mount', 'Hull burst', 'Ordnance rack']) {
    assert.ok(!everyRole.has(generic), `no module or weapon is filed as the generic "${generic}"`);
  }
  assert.ok(roles.get('Cloak') >= 1, 'cloak modules read as Cloak');
  assert.ok(roles.get('Armour') >= 1, 'hull plating reads as Armour');
  assert.ok(roles.get('Point defence') >= 1, 'point-defence gear reads as Point defence');
  assert.ok(roles.get('Sensor') >= 1, 'survey gear reads as Sensor');
});

test('every sentence speaks plain words: no internal codename, no key name, no vague figure', () => {
  // Ruling R18. A player who has never seen the design docs meets these lines first.
  const codenames = [/\bmassline/i, /\bmass seed/i, /\brepulsor/i, /\bcrucible/i, /\bgyre/i];
  for (const def of [...CATALOG, ...BOMB_IDS.map((id) => BOMB_DEFS[id])]) {
    const facts = partFacts(def.id);
    const sentence = String(facts.sentence);
    for (const codename of codenames) {
      assert.ok(!codename.test(sentence), `${def.id} sentence carries an internal codename: ${sentence}`);
    }
    // The control is the boost key on every device; a sentence that names a keyboard key is wrong
    // on a controller and on touch.
    assert.ok(!/\b(Shift|Ctrl|Alt|Space|Tab|Enter)\b/.test(sentence), `${def.id} sentence names a keyboard key: ${sentence}`);
    if (facts.weaponFigures) {
      // "Cool" beside "Med kick" read as a temperature; the figure says the fact.
      assert.notEqual(facts.weaponFigures.sustainText, 'Cool', `${def.id} does not print "Cool" as its heat figure`);
    }
  }
});

test('attack traits read as Fight kit, engines read as Drive, support parts read their job', () => {
  for (const trait of ATTACK_TRAITS) {
    const facts = partFacts(trait.id);
    assert.ok(facts, `${trait.id} has facts`);
    assert.equal(facts.intent, 'fight', `${trait.id} is bought to put damage on something`);
    assert.notEqual(facts.role, 'Utility', `${trait.id} has a specific attack role (${facts.role})`);
  }
  for (const def of PURCHASABLE.filter((row) => row.slotType === 'engine')) {
    assert.equal(partFacts(def.id).role, 'Drive', `${def.id} is a Drive, not a Manoeuvre kit`);
  }
  for (const def of PURCHASABLE.filter((row) => row.slotType === 'thruster')) {
    const mods = def.mods || {};
    const neutral = ['turnMult', 'strafeMult', 'brakeMult'].every((key) => mods[key] == null || Number(mods[key]) === 1);
    if (neutral) assert.notEqual(partFacts(def.id).role, 'Manoeuvre kit', `${def.id} changes nothing and must not claim a manoeuvre`);
  }
  assert.equal(partFacts('mod_thermal_sink_s').intent, 'fight', 'an accelerator makes shots land sooner');
  assert.equal(partFacts('mod_jump_drive_m').intent, 'move', 'a jump drive is travel');
  assert.equal(partFacts('mod_twin_mount').intent, 'fight', 'a twin mount is attack kit');
  assert.equal(partFacts('mod_ion_payload').intent, 'fight', 'a warhead core is attack kit');
});

test('a fitting whose job is a system keyed by its id reads as that job; a drive says what a drive changes', () => {
  // Nothing in `mods` names these three: systems/shipjack.js knows them by id, so the role is
  // authored, not guessed from the name.
  assert.equal(partFacts('mod_claw_anchor_s').role, 'Anchor');
  assert.equal(partFacts('mod_quiet_intrusion_s').role, 'Intrusion rig');
  assert.equal(partFacts('mod_proof_recorder_s').role, 'Evidence kit');
  // A drive changes thrust, boost speed and travel speed, never the fighting speed
  // (systems/ships.js: only boostMaxSpeed scales). A sentence that says otherwise sells the wrong drive.
  for (const id of ['mod_engine_ion_m', 'mod_engine_fusion_m', 'mod_engine_sprint_m', 'mod_engine_endurance_m', 'mod_engine_warp_l']) {
    assert.match(partFacts(id).sentence, /boost|thrust|travel/i, `${id} says what the drive changes`);
  }
  // The Hull Accretion growth is rammed with, not fired: "1/s · 0 m" said nothing a buyer could use.
  assert.equal(partFacts('wpn_hull_accretion').weaponFigures, null, 'a built-in with no reach prints no gun figures');
  assert.ok(partFacts('wpn_pulse_laser_s').weaponFigures, 'a gun keeps its figures');
  // A scrambler is customs gear and a drone bay mines for its keep.
  assert.equal(partFacts('mod_sensor_scrambler_s').intent, 'sneak');
  assert.equal(partFacts('mod_drone_bay_l').intent, 'work');
});

test('the Swarm hand writes its own short card lines, and they say what the fitting does', () => {
  // The hand keeps short verb lines instead of the catalogue sentence (a verb card may not read as a
  // number), so it is a second pen and it can drift. On 12-12 these cards said the opposite of the
  // code: the reel "brought what you rope to you" (combat/attachments.js only scales the reel rate),
  // the afterburner was "a hard shove on demand" (it lengthens the boost), the hardener armed "the
  // screen" (combat/damage.js reduces hull damage) and the Fusion Drive "made the whole fight
  // faster" (systems/ships.js scales only the boost speed).
  const hand = new Map(draftCatalogFor(SWARM_RULESET).map((card) => [card.defId, card]));
  const line = (id) => hand.get(id).blurb;
  assert.match(line('mod_winch_hd'), /reel/i);
  assert.doesNotMatch(line('mod_winch_hd'), /comes to you|not you to it/i,
    'the winch reels quicker; it does not turn the reel round');
  assert.match(line('mod_afterburner_m'), /boost/i);
  assert.match(line('mod_shield_hardener_m'), /hull/i);
  assert.doesNotMatch(line('mod_shield_hardener_m'), /screen/i, 'a hardener toughens the hull');
  assert.doesNotMatch(line('mod_engine_fusion_m'), /fight[a-z]*[^.]*\bfaster\b/i,
    'a drive does not raise the fighting speed');
  // Reel and Pull were the same promise on two cards.
  assert.notEqual(line('mod_winch_hd'), line('mod_tractor_beam_m'));
});

test('one sentence per item: its own line agrees with its identity row, and every shop prints that line', () => {
  // arsenalSentence reads the identity row first and the def's own sentence second. Where both exist
  // and differ, the second is stale copy waiting for a reader that skips the row — and two readers
  // had one: the Swarm shelf and hand read only the def's sentence (data/swarmCatalog.js), the codex
  // only a weapon's. Both read the row first now; keeping the two copies equal is what stops the
  // next reader from printing a retired line.
  for (const def of [...WEAPONS, ...MODULES]) {
    const row = arsenalIdentity(def.id);
    if (!row || typeof def.sentence !== 'string' || !def.sentence.trim()) continue;
    assert.equal(def.sentence, row.sentence, `${def.id}: its own sentence says what its identity row says`);
  }
  // The one deliberate exception: seven weapons carry a hand-written Swarm line for the draft hand.
  const SWARM_VOICE = ['wpn_disc_launcher_m', 'wpn_micro_barrage_m', 'wpn_plasma_cone_s',
    'wpn_singularity_mortar_m', 'wpn_debris_orbit_s', 'wpn_glaive_s', 'wpn_tumbler_m'];
  const capped = (line) => line.charAt(0).toUpperCase() + line.slice(1);
  for (const def of [...WEAPONS, ...MODULES]) {
    const fitter = partFacts(def.id).sentence;
    if (!SWARM_VOICE.includes(def.id)) {
      assert.equal(swarmFightReason(def), fitter, `${def.id}: the Swarm shelf and hand say what the fitter says`);
    }
    const page = codexPageById(def.id);
    assert.ok(page, `${def.id} has a codex page`);
    assert.ok(page.body.startsWith(capped(fitter)), `${def.id}: the codex page opens with the fitter's sentence`);
  }
});

test('tiers are authored: ordnance reads unlockTier and no display name carries a second ladder', () => {
  assert.equal(tierWordFor(1), 'Mk I');
  assert.equal(tierWordFor(2), 'Mk I');
  assert.equal(tierWordFor(3), 'Mk II');
  assert.equal(tierWordFor(4), 'Mk III');
  assert.equal(tierWordFor(5), 'Mk III');
  for (const id of BOMB_IDS) {
    const def = BOMB_DEFS[id];
    assert.equal(partFacts(id).tier, tierWordFor(def.unlockTier), `${id} reads its unlockTier`);
  }
  assert.equal(partFacts('bomb_anchor').tier, 'Mk I');
  assert.equal(partFacts('bomb_singularity').tier, 'Mk II');
  // One ladder for the rigs of one trait: the rank-one Twin Mount is Mk I and the rank-two rig
  // Mk II, so the tier column says which of the two same-named rigs is the stronger.
  assert.equal(partFacts('mod_twin_mount_mk1').tier, 'Mk I', 'the rank-one rig reads Mk I');
  assert.equal(partFacts('mod_twin_mount').tier, 'Mk II', 'the rank-two rig reads Mk II');
  assert.ok(partFacts('mod_twin_mount_mk1').tierNumber < partFacts('mod_twin_mount').tierNumber,
    'the rank-two rig sorts after the rank-one rig');
  for (const def of PURCHASABLE) {
    const facts = partFacts(def.id);
    assert.ok(!/\b(T2|Mk\s?[123])\b/i.test(facts.name), `${def.id} display name does not repeat the ladder: ${facts.name}`);
  }
  for (const [id, name] of Object.entries(PART_DISPLAY_NAMES)) {
    assert.equal(partFacts(id).name, name);
  }
});

test('intent is authored for the job, not the slot letter', () => {
  assert.equal(partFacts('mod_tractor_beam_m').intent, 'work');
  assert.equal(partFacts('mod_cloak_mk1').intent, 'sneak');
  assert.equal(partFacts('mod_afterburner_m').intent, 'move');
  assert.equal(partFacts('mod_cargo_scanner_s').intent, 'work');
  assert.equal(partFacts('bomb_goo').intent, 'fight', 'a tar bomb is area control, not stealth');
  assert.equal(partFacts('bomb_anchor').intent, 'fight', 'a ballast bomb is a fight tool, not stealth');
  assert.equal(partFacts('bomb_emp').intent, 'sneak');
  assert.equal(partFacts('wpn_thermal_cooker').intent, 'fight');
  // Live non-damaging weapons are still fight tools: a shove mine and a slug driver reposition a
  // target, so they read as Fight with a specific role rather than Tool mount / Work.
  assert.equal(partFacts('wpn_vector_mine_m').intent, 'fight');
  assert.equal(partFacts('wpn_vector_mine_m').role, 'Shove mine');
  assert.equal(partFacts('wpn_mass_driver').intent, 'fight');
  assert.equal(partFacts('wpn_mass_driver').role, 'Slug driver');
  assert.equal(partFacts('tool_grav_anchor').intent, 'work');
  for (const def of PURCHASABLE) {
    const facts = partFacts(def.id);
    const defaultIntent = SLOT_DEFAULT_INTENT[def.slotType] || 'work';
    assert.equal(intentDiffersFromSlot(def.id), facts.intent !== defaultIntent);
  }
});

test('the fitter order is intent-first within the selected slot list', () => {
  // The chooser passes one slot type's compatible list; sortIdsByIntent is not claimed to order
  // the whole fittable set. Pick the shield list and prove the intent groups stay contiguous.
  const shields = PURCHASABLE.filter((def) => def.slotType === 'shield').map((def) => def.id);
  const sorted = sortIdsByIntent(shields);
  const intents = sorted.map((id) => partFacts(id).intent);
  for (let i = 1; i < intents.length; i += 1) {
    if (intents[i] !== intents[i - 1]) {
      assert.ok(!intents.slice(i).includes(intents[i - 1]), `${intents[i - 1]} groups stay contiguous`);
    }
  }
  const mixedBySlot = sortIdsByIntent(PURCHASABLE.map((def) => def.id));
  assert.equal(mixedBySlot.length, PURCHASABLE.length, 'the sort does not drop a part');
});

test('all bombs have facts, a role and a sentence', () => {
  for (const id of BOMB_IDS) {
    const facts = partFacts(id);
    assert.ok(facts, `${id} has facts`);
    assert.ok(facts.role && facts.role !== 'Utility', `${id} has a specific role (${facts.role})`);
    assert.ok(facts.sentence && facts.sentence.length > 20, `${id} has its authored sentence`);
    assert.equal(facts.previewId, null);
  }
});

test('an accelerator with no compatible gun says so before purchase (fh2-refvid-02)', async () => {
  const { sustainedFireForFit } = await import('../src/ui/ship/fitReadout.js');
  const { outfittingJobImpact } = await import('../src/ui/station/outfittingGuidance.js');
  const { describeOutfittingSpendConfirm } = await import('../src/ui/outfittingSpendConfirm.js');
  const { fittingsFromDefaultModules } = await import('../src/systems/ships.js');
  const accel = MODULES.find((m) => m.id === 'mod_thermal_sink_s');

  // What Shipworks does on the route: outfittingJobImpact feeds the part's reading and the
  // confirm before the purchase. The purse is large, so only that line can raise the confirm.
  const shop = (shipId, ids) => {
    const fittings = fittingsFromDefaultModules(shipId, ids);
    const state = { player: { activeShipIndex: 0, ownedShips: [{ defId: shipId, fittings }] } };
    const line = outfittingJobImpact(state, accel, null, {});
    const confirm = describeOutfittingSpendConfirm(accel, 100000000, { fitSlotIndex: 0, jobImpact: line });
    const fitted = fittingsFromDefaultModules(shipId, [...ids, accel.id]);
    return { line, confirm, sentence: sustainedFireForFit(shipId, fitted, null).sentence };
  };

  // A flame cone flies no bolts and gains no reach from the fold, and ordnance keeps its own
  // flight, so neither of those fits is one the Accelerator can help (fh2-refvid-02 fix1).
  for (const [shipId, ids] of [['ship_kestrel', []], ['ship_kestrel', ['wpn_flamethrower_s']],
    ['ship_drifter', ['wpn_missile_rack_m']]]) {
    const bare = shop(shipId, ids);
    assert.match(bare.line, /No compatible gun fitted/, `the shop says so: ${shipId} ${ids}`);
    assert.match(bare.confirm.body, /No compatible gun fitted/, `the purchase asks first: ${shipId} ${ids}`);
    assert.match(bare.sentence, /No compatible gun fitted/, `the fit readout agrees: ${shipId} ${ids}`);
  }

  // A direct gun, a beam, and the Saucer's built-in emitters (never listed in its fittings).
  for (const [shipId, ids] of [['ship_kestrel', ['wpn_pulse_laser_s']], ['ship_ironback', ['wpn_beam_laser_m']],
    ['ship_saucer', []]]) {
    const armed = shop(shipId, ids);
    assert.equal(armed.line, '', `no warning: ${shipId} ${ids}`);
    assert.equal(armed.confirm, null, `a normal fit stays one press: ${shipId} ${ids}`);
    assert.doesNotMatch(armed.sentence, /No compatible gun fitted/, `the fit readout agrees: ${shipId} ${ids}`);
  }

  // Faster bolts cross the same metres sooner; only beams reach further.
  assert.doesNotMatch(accel.sentence, /longer reach/, 'the Accelerator S sentence never promises a longer bolt reach');
});

test('unknown ids fail closed', () => {
  assert.equal(partFacts(null), null);
  assert.equal(partFacts(''), null);
  assert.equal(partFacts('not_a_part'), null);
  assert.equal(partSignature('not_a_part'), null);
  assert.deepEqual(duplicateGroups(['not_a_part']), []);
});
