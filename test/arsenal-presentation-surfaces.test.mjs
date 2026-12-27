// Packet 01 — every surface that explains a verb reads the SAME words, failed attempts say why in the
// existing toast channel, and the Help sheet carries the production-backed combination example plus the
// fitted weapon's compiled behaviour.
import test from 'node:test';
import assert from 'node:assert/strict';

import { controlSections } from '../src/ui/screens/help.js';
import { RAIL_SLOTS, slotDescription, FLIGHT_POWER_COPY } from '../src/ui/powerRail.js';
import { POWER_PAGES } from '../src/systems/mobile/catalog.js';
import { staticVerbSentence } from '../src/data/arsenalWords.js';
import { readOrdnanceModel } from '../src/ui/orrery/hudAdapter.js';
import { currentDenial, denialLine, mountArsenalDenials } from '../src/ui/arsenalDenials.js';
import { previewOrdnanceState } from './fixtures/previewOrdnanceState.mjs';
import { WEAPONS } from '../src/data/weapons.js';
import { MODULES } from '../src/data/modules.js';
import { ADVENTURE_COLLISION_DIVIDEND, ADVENTURE_TRAIT_MAP } from '../src/data/adventureTraitMap.js';
import { SWARM_CALLIN_CATALOG, SWARM_DRAFT_OFFERS } from '../src/data/swarmDraft.js';
import { SURVIVAL_DRAFT_OFFERS } from '../src/data/survivalDraft.js';
import { ATTACK_TRAIT_BY_ID, formatTraitText } from '../src/data/attackTraits.js';
import { partFacts } from '../src/ui/ship/partFacts.js';
import { offerCardLines } from '../src/ui/screens/crucibleDraft.js';
import { ARSENAL_IDENTITIES } from '../src/data/arsenalIdentity.js';

const flightRows = (state) => controlSections(state).find((section) => section[0] === 'Flight')[1];

test('the station distinguishes both Twin Mount ranks and shows what gun upgrades do under held fire', () => {
  const twin = partFacts('mod_twin_mount');
  const fan = partFacts('mod_herald_fan');
  assert.match(partFacts('mod_twin_mount_mk1').sentence, /one bolt/i);
  assert.match(twin.sentence, /two extra bolts/i);
  assert.match(fan.sentence, /wider/i);
  for (const { id, sentence } of [twin, fan]) {
    const trait = ATTACK_TRAIT_BY_ID[id];
    assert.equal(sentence, ADVENTURE_TRAIT_MAP.find(row => row.traitId === id).blurb);
    assert.doesNotMatch([sentence, formatTraitText(trait), trait.text.detail].join(' '), /heat|hotter|cooling/i);
  }
});

test('authored gun cards explain the Accelerator and heavy pulses without promising heat relief', () => {
  const accelerator = offerCardLines(SWARM_DRAFT_OFFERS.find(o => o.id === 'sink'));
  assert.equal(accelerator.verb, 'Accelerate');
  assert.match(accelerator.blurb, /faster.*beams.*farther/i);
  const pulse = SURVIVAL_DRAFT_OFFERS.find(o => o.id === 'cadence');
  assert.match(offerCardLines(pulse).blurb, /shove/i);
  assert.doesNotMatch([accelerator.blurb, pulse.blurb].join(' '), /heat|hotter|cooling/i);
});

test('the rail bank, the Help sheet and the phone deck say the same thing about a power', () => {
  const byAction = Object.fromEntries([...RAIL_SLOTS].map((s) => [s.action, s]));
  // The six flight sockets bank the canonical one-line caption (FLIGHT_POWER_COPY); the support
  // verbs bank the arsenal's full sentence. One bank per slot, enumerated — no surface composes prose.
  for (const idx of [1, 2, 3, 4, 5, 6]) {
    const slot = RAIL_SLOTS.find((s) => s.index === idx);
    assert.equal(slot.description, FLIGHT_POWER_COPY[idx].caption, `${slot.action}: the socket's bank is the canonical caption`);
    assert.equal(slotDescription(idx), FLIGHT_POWER_COPY[idx].caption);
  }
  for (const [verb, action] of [['travel', 'travelBurn']]) {
    assert.equal(byAction[action].description, staticVerbSentence(verb), `${verb}: the support bank is the arsenal's sentence`);
    assert.equal(slotDescription(byAction[action].index), staticVerbSentence(verb));
  }
  // Gather ships with no key; the sheet lists it once it has one (FH1-HELP-SETTINGS-WORDS-1 review).
  const rows = new Map(flightRows({ settings: { controls: { bindings: { gyreSnare: ['KeyV'] } }, gameplay: {} } }).map((row) => [row[1], row[0]]));
  for (const [verb, action] of [['pull', 'pull'], ['shove', 'shove'], ['pin', 'pin'], ['bomb', 'bomb'], ['rig', 'rig']]) {
    assert.ok(rows.get(action).endsWith(staticVerbSentence(verb)), `${verb}: Help repeats the arsenal's sentence, not its own`);
  }
  const phone = new Map(POWER_PAGES.flatMap((page) => page.powers).map((p) => [p.id, p.description]));
  for (const verb of ['pull', 'shove', 'pin', 'bomb', 'rig']) {
    assert.equal(phone.get(verb), staticVerbSentence(verb), `${verb}: the phone deck is the same sentence`);
  }
  // no surface keeps jargon
  const everything = [...rows.values(), ...phone.values(), ...Object.values(byAction).map((s) => s.description)].join('\n');
  assert.doesNotMatch(everything, /root sibling|lineage|generation (zero|0)|compatibility emitter|\bproc\b/i);
});

test('Help carries the fitted weapon with its compiled changes, and a combination built from live keys', () => {
  const state = {
    settings: { controls: {}, gameplay: {} },
    player: { cargo: { items: {} }, activeShipIndex: 0, ownedShips: [{ fittings: ['wpn_pulse_laser_s', 'mod_bank_shot', 'mod_relay_arc'] }] },
  };
  const rows = flightRows(state);
  const weapon = rows.find((row) => row[0].startsWith('Pulse Laser S — '));
  assert.ok(weapon, 'the fitted weapon is named on the sheet');
  assert.equal(weapon[1], 'fire', 'and rides the Fire key');
  assert.match(weapon[0], /Bounces off up to 1 surface\./, 'the compiled bounce');
  assert.match(weapon[0], /jumps to up to \d+ more hulls? within \d+ m/, 'the compiled hop rule');
  // FH1-HELP-SETTINGS-WORDS-1 review: Gather ships with no keyboard key and no wheel seat, so by default
  // the sheet teaches neither the Gather row nor the combination built on it — no dead 'not bound' row,
  // no empty step in the key cell.
  assert.equal(rows.find((row) => row[0].startsWith('Combination — ')), undefined, 'no combination without a Gather key');
  assert.equal(rows.find((row) => row[1] === 'gyreSnare'), undefined, 'no Gather row without a Gather key');
  state.settings.controls.bindings = { gyreSnare: ['KeyV'] };
  const combo = flightRows(state).find((row) => row[0].startsWith('Combination — '));
  assert.ok(combo, 'a bound Gather brings the worked example');
  assert.match(combo[0], /Pull \(1\) drops a well on a pile of loose rocks/);
  assert.match(combo[0], /Hold Gather \(V\) over the pile/);
  assert.match(combo[0], /Release Gather to throw the ball/);
  assert.match(combo[0], /Solve it any way the room allows/);
  assert.equal(combo[2], '1 → V → release', 'the key cell reads bare keys: no parentheses, no empty step');
  // a remap moves the example; an unbound Pull drops its step instead of leaving a gap
  state.settings.controls.bindings = { gyreSnare: ['KeyV'], pull: ['KeyZ'] };
  assert.equal(flightRows(state).find((row) => row[0].startsWith('Combination — '))[2], 'Z → V → release');
  state.settings.controls.bindings = { gyreSnare: ['KeyV'], pull: [] };
  const noPull = flightRows(state).find((row) => row[0].startsWith('Combination — '));
  assert.doesNotMatch(noPull[0], /unbound|\(\)/);
  assert.equal(noPull[2], 'V → release');
});

test('a refusal the matter tools publish becomes one specific toast, once, in the owner\'s own words', () => {
  const emitted = [];
  const handlers = {};
  const bus = { on(name, fn) { handlers[name] = fn; return () => { delete handlers[name]; }; }, emit(name, payload) { emitted.push([name, payload]); } };
  const noted = [];
  const off = mountArsenalDenials(bus, { onDenial: (r) => noted.push(r) });
  const net = (over = {}) => ({ tool: 'gyre', code: 'protected', count: 1, short: 'CARGO', text: 'Cargo or quest wreck — towed, never swallowed', tick: 100, ...over });
  handlers['matter:refused'](net({ tool: 'collector' }));
  assert.deepEqual(emitted.map(([name, p]) => [name, p.text, p.kind]), [['toast', 'Pull — Cargo or quest wreck — towed, never swallowed', 'info']]);
  handlers['matter:refused'](net());
  assert.equal(emitted.length, 1, 'the Gyre has no seat: its refusals stay silent');
  handlers['matter:refused'](net({ tool: 'collector', tick: 130 }));
  assert.equal(emitted.length, 1, 'the same refusal is not repeated while the pilot reads it');
  handlers['matter:refused'](net({ tool: 'collector', code: 'too-heavy', text: 'Too big to take whole', tick: 131 }));
  assert.equal(emitted.at(-1)[1].text, 'Pull — Too big to take whole');
  handlers['matter:refused'](net({ tool: 'collector', code: 'anchored', text: 'Anchored — it will not move', tick: 132 }));
  assert.equal(emitted.at(-1)[1].text, 'Pull — Anchored — it will not move');
  handlers['matter:refused'](net({ tool: 'collector', tick: 400 }));
  assert.equal(emitted.length, 4, 'after the throttle window it speaks again');
  assert.equal(noted.length, 5, 'every refusal is noted for the tip, spoken or not');
  // the owner already speaks a dry charge and a commit-time refusal: no second voice
  const before = emitted.length;
  handlers['matter:refused']({ tool: 'gyre', code: 'dry-charge', count: 1, text: 'Not enough charge', tick: 900 });
  handlers['matter:refused']({ tool: 'collector', code: 'out-of-range', text: 'Out of reach', tick: 901 });
  handlers['matter:refused']({ tool: 'gyre', code: 'protected', count: 0, text: 'x', tick: 902 });
  assert.equal(emitted.length, before);
  assert.equal(denialLine(null), null);
  off();
  assert.equal(handlers['matter:refused'], undefined, 'unsubscribes');
  assert.equal(currentDenial({ tick: 100 }, 350)?.tick, 100);
  assert.equal(currentDenial({ tick: 100 }, 500), null, 'a stale refusal stops explaining the net');
});

test('the Pull tip quotes the live refusal while it still explains the net', () => {
  const state = previewOrdnanceState();
  state.tick = 6000;
  const denial = { tool: 'collector', code: 'too-heavy', text: 'Too big to take whole', tick: 5950 };
  // the Pull collector's refusals ride the Pull socket while it is ready; a socket in another
  // state (recharging, cooling) speaks its live reason first
  const pullDenial = readOrdnanceModel(state, null, undefined, { denial: { tool: 'collector', code: 'anchored', text: 'Anchored — it will not move', tick: 5990 } });
  assert.doesNotMatch(pullDenial['1'].tip, /Anchored/, 'the cooling Pull reports the recharge, not the refusal');
  state.fields.cooldowns.well = 0;
  const readyPull = readOrdnanceModel(state, null, undefined, { denial: { tool: 'collector', code: 'anchored', text: 'Anchored — it will not move', tick: 5990 } });
  assert.ok(readyPull['1'].tip.endsWith('Anchored — it will not move'), readyPull['1'].tip);
  const stale = readOrdnanceModel(state, null, undefined, { denial: { ...denial, tick: 1000 } });
  assert.doesNotMatch(stale['1'].tip, /Too big to take whole/);
  assert.equal(stale['7'], undefined, 'no Gyre seat on the bar');
});

test('no player-facing arsenal text carries an engine term (root sibling, lineage proc, generation zero, compatibility emitter)', () => {
  const ENGINE_TERMS = /root sibling|\bsiblings?\b|lineage|generation[- ]?(zero|0|1)|compatibility emitter|\bprocs?\b|three-root|root volley|causal kinds/i;
  const texts = [];
  for (const def of [...WEAPONS, ...MODULES]) for (const field of ['description', 'sentence', 'blurb']) if (typeof def[field] === 'string') texts.push([def.id, def[field]]);
  for (const row of ADVENTURE_TRAIT_MAP) texts.push([row.traitId, row.blurb]);
  texts.push([ADVENTURE_COLLISION_DIVIDEND.id, ADVENTURE_COLLISION_DIVIDEND.blurb]);
  for (const row of SWARM_CALLIN_CATALOG) texts.push([row.id, row.blurb]);
  for (const [id, row] of Object.entries(ARSENAL_IDENTITIES)) texts.push([id, row.sentence]);
  assert.ok(texts.length > 200, 'the scan saw the catalogues');
  for (const [id, text] of texts) assert.doesNotMatch(text, ENGINE_TERMS, `${id}: "${text}"`);
});
