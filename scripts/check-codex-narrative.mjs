// check-codex-narrative.mjs — validates the data contract between the codex/journal screen
// (src/ui/screens/codex.js), the story objective tracker (src/systems/onboarding.js + missionLog.js),
// and the narrative/story data tables (src/data/narrative.js + src/data/missions.js).
//
// The codex reads SHIP, COLD_START, REFS, FIGURES, COMMS (category-keyed arrays), BEAT_CONTENT,
// ENDGAME_CHOICES, GRAFFITI, and PERSISTENT_CARGO. The story tracker reads STORY_BEATS[beat].objective
// + BEAT_CONTENT[beat].hint for all 8 playable beats (0..7). Triggered post-spine hooks live in
// POST_SPINE_BEAT_CONTENT so they cannot become a permanently locked ninth Codex chapter. A future
// refactor that renames a field or
// restructures COMMS would silently break these screens (empty/garbled sections, no error). This
// check pins the shapes so that drift fails the gate loudly.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SHIP, COLD_START, REFS, FIGURES, COMMS, GRAFFITI, BEAT_CONTENT,
  POST_SPINE_BEAT_CONTENT, ENDGAME_CHOICES, PERSISTENT_CARGO,
} from '../src/data/narrative.js';
import { STORY_BEATS } from '../src/data/missions.js';
import { cargo, isPersistentCargo, removeCargo } from '../src/systems/cargo.js';
import { codexProgressSummary, codexJourneyActRows, codexScreen, commUnlocked } from '../src/ui/screens/codex.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { dispatch, installDom } from '../test/helpers/mini-dom.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const readSource = (path) => readFileSync(join(ROOT, path), 'utf8');
const hudSource = readSource('src/ui/hud.js');

// SHIP — the Tessera's sealed history (Ship tab).
for (const k of ['name', 'registration', 'incident', 'incidentRef', 'previousOperator', 'crewStatus', 'impoundMonths', 'friend']) {
  assert.ok(k in SHIP, `SHIP missing field "${k}" (read by codex Ship tab)`);
}
assert.ok(SHIP.friend && 'callsign' in SHIP.friend && 'debt' in SHIP.friend, 'SHIP.friend missing callsign/debt');

// COLD_START — the 2 opening comms (Comms tab, always-visible section): KAEL, then the dock
// (PLAY-ONE-OPENER). Contracted IDs are cold_friend, cold_dockmaster in that order.
const COLD_START_IDS = Object.freeze(['cold_friend', 'cold_dockmaster']);
assert.ok(Array.isArray(COLD_START), 'COLD_START must be an array');
assert.equal(
  COLD_START.length,
  COLD_START_IDS.length,
  `COLD_START must have exactly ${COLD_START_IDS.length} opening beats [${COLD_START_IDS.join(', ')}] (got ${COLD_START.length})`
);
COLD_START.forEach((c, i) => {
  assert.equal(
    c && c.id,
    COLD_START_IDS[i],
    `COLD_START[${i}].id must be "${COLD_START_IDS[i]}" (got ${c && c.id})`
  );
  for (const k of ['id', 'sender', 'text', 'category']) {
    assert.ok(k in c, `COLD_START[${i}] missing "${k}"`);
  }
});

// REFS — the recurring reference codes (Ship tab).
assert.ok(REFS.CONTRACT_47A && REFS.REF_44C, 'REFS missing CONTRACT_47A / REF_44C');

// FIGURES — named figures (Figures tab). The codex reads these keys for always-visible + gated rows.
const FIGURE_KEYS = ['protagonist', 'kessler', 'hale', 'slate', 'quinn', 'voss', 'elroy', 'mira', 'rook', 'vale', 'kurtz'];
for (const k of FIGURE_KEYS) {
  assert.ok(k in FIGURES, `FIGURES missing "${k}" (codex Figures tab references it)`);
  assert.ok(FIGURES[k] && FIGURES[k].name, `FIGURES.${k} missing .name`);
}

// COMMS — category-keyed arrays (Comms tab iterates each). NOT a flat object of entries.
assert.ok(COMMS && typeof COMMS === 'object', 'COMMS must be an object');
const COMMS_CATS = ['ambient', 'traps', 'personal', 'late', 'story'];
for (const cat of COMMS_CATS) {
  assert.ok(Array.isArray(COMMS[cat]), `COMMS.${cat} must be an array (codex Comms tab iterates it)`);
  COMMS[cat].forEach((c, i) => {
    for (const k of ['id', 'sender', 'text']) {
      assert.ok(k in c, `COMMS.${cat}[${i}] missing "${k}"`);
    }
  });
}

// BEAT_CONTENT — exactly the 8 playable beats rendered by the Codex Story tab.
assert.ok(Array.isArray(BEAT_CONTENT) && BEAT_CONTENT.length === 8,
  `BEAT_CONTENT must have 8 playable entries (got ${(BEAT_CONTENT || []).length})`);
BEAT_CONTENT.forEach((b, i) => {
  for (const k of ['beat', 'phase', 'hint']) {
    assert.ok(k in b, `BEAT_CONTENT[${i}] missing "${k}"`);
  }
  assert.equal(b.beat, i, `BEAT_CONTENT[${i}].beat must equal its ordered index`);
});
assert.equal(POST_SPINE_BEAT_CONTENT[8].beat, 8,
  'triggered B8 content must stay outside the playable eight-beat Codex spine');

// ENDGAME_CHOICES — 5 choices (Story tab endgame section).
assert.ok(Array.isArray(ENDGAME_CHOICES) && ENDGAME_CHOICES.length === 5, `ENDGAME_CHOICES must have 5 (got ${(ENDGAME_CHOICES || []).length})`);
ENDGAME_CHOICES.forEach((c, i) => {
  for (const k of ['id', 'title', 'summary', 'kind']) {
    assert.ok(k in c, `ENDGAME_CHOICES[${i}] missing "${k}"`);
  }
});

// GRAFFITI — the ever-present bulkhead line (Graffiti tab).
assert.ok(GRAFFITI.GANG_DIDNT_MAKE_IT, 'GRAFFITI.GANG_DIDNT_MAKE_IT must exist (codex Graffiti tab shows it always)');

// Codex browsing: open the screen, search it, and read what a pilot would.
{
  const dom = installDom();
  try {
    const root = dom.document.createElement('div');
    dom.document.body.appendChild(root);
    const ctx = {
      state: createGameState(4242), bus: createBus(), registry: { get: () => null },
      screenManager: { popScreen() {}, pushScreen() {} },
    };
    const screen = Object.create(codexScreen);
    screen.mount(root, ctx);
    screen.onShow(ctx);
    const rowIds = () => root.querySelectorAll('.k-row').map((row) => row.dataset.id);
    const search = root.querySelectorAll('input').find((input) => input.getAttribute('aria-label') === 'Search Codex');
    assert.ok(search, 'the Codex has a search box with a spoken name');
    assert.equal(search.placeholder, 'Search Codex', 'the search box says what it searches');
    const type = (text) => { search.value = text; dispatch(search, 'input'); };

    const all = rowIds();
    assert.ok(all.length > 1, 'the Codex opens on a list of entries');
    assert.match(root.textContent, /Codex Unlock Status/, 'the Codex shows how much is unlocked');
    assert.match(root.textContent, /Locked entries are hidden on purpose/, 'and says why some entries are missing');

    const wanted = screen._entries[0].article.textContent.match(/[a-z]{5,}/)[0];
    type('   ' + wanted.toUpperCase() + ' ');
    assert.ok(rowIds().length > 0 && rowIds().length <= all.length, 'search ignores case and stray spaces');
    assert.ok(rowIds().every((id) => all.includes(id)), 'search only narrows what is already shown');

    // A trap line nobody has heard yet is never built, so searching for it cannot reveal it.
    const comms = root.querySelectorAll('button').find((key) => /^Comms/.test(key.textContent));
    assert.ok(comms, 'the Codex has a Comms tab');
    type('');
    comms.click();
    assert.ok(rowIds().length > 0, 'comms already heard are listed');
    type(COMMS.traps[0].text);
    assert.deepEqual(rowIds(), [], 'an unheard trap line cannot be found');
    assert.match(root.textContent, /Nothing in the codex by that name\./, 'an empty search says so');
    root.querySelectorAll('button').find((key) => /Clear the search/.test(key.textContent)).click();
    assert.ok(rowIds().length > 0, 'and one key brings the list back');

    // The same search finds the line once it has been heard.
    ctx.state.story.seenComms = { ...ctx.state.story.seenComms, [COMMS.traps[0].id]: true };
    screen.onShow(ctx);
    root.querySelectorAll('button').find((key) => /^Comms/.test(key.textContent)).click();
    type(COMMS.traps[0].text);
    assert.deepEqual(rowIds().filter(Boolean), [`comm:traps:${COMMS.traps[0].id}`], 'a trap line the pilot has heard is found');
  } finally {
    dom.restore();
  }
}
// The K key itself is pressed in test/keyboard-layouts-interface-keys.test.mjs, in flight and docked.

{
  const commsTotal = COLD_START.length + COMMS_CATS.reduce((sum, key) => sum + COMMS[key].length, 0);
  const lateEntry = COMMS.late.find((entry) => entry.beat > 0) || COMMS.story.find((entry) => entry.beat > 0);
  const valueFor = (summary, key) => {
    const item = summary.items.find((entry) => entry.key === key);
    return item && item.value;
  };
  const countUnlockedComms = (story, beat) => COLD_START.length + COMMS_CATS.reduce((sum, key) =>
    sum + COMMS[key].filter((entry) => commUnlocked(entry, story, beat, key)).length, 0);
  const firstTrap = COMMS.traps[0];
  assert.ok(firstTrap, 'COMMS.traps must contain at least one conditional signal for gating coverage');
  assert.equal(commUnlocked(firstTrap, { beatIndex: 7, seenComms: {} }, 7, 'traps'), false,
    'unseen trap comms must stay hidden even after late story progression');
  assert.equal(commUnlocked(firstTrap, { beatIndex: 0, seenComms: { ['trap_' + firstTrap.id]: true } }, 0, 'traps'), true,
    'trap comms must unlock when the persisted story seenComms key exists');
  assert.equal(commUnlocked(COMMS.ambient[0], { beatIndex: 0, seenComms: {} }, 0, 'ambient'), true,
    'beat-0 ambient comms must remain readable on a fresh Codex');

  let storyState = { beatIndex: 0, seenComms: {}, graffitiShown: {} };
  let summary = codexProgressSummary(storyState);
  assert.equal(valueFor(summary, 'Story'), `1/${BEAT_CONTENT.length} beats`,
    'new games should show only the current story beat as unlocked');
  assert.equal(valueFor(summary, 'Comms'), countUnlockedComms(storyState, 0) + '/' + commsTotal + ' unlocked',
    'Codex status should count beat-reached comms without exposing future or unseen conditional lines');
  assert.equal(valueFor(summary, 'Figures'), '6/11 known',
    'Codex status should count only always-visible figures at beat 0');
  assert.equal(valueFor(summary, 'Graffiti'), '1/' + Object.keys(GRAFFITI).length + ' encountered',
    'Codex status should count the always-present ship graffiti mark');
  assert.equal(valueFor(summary, 'Endgame'), '0/5 revealed',
    'Codex status should not reveal endgame choices before beat 7');
  assert.equal(valueFor(summary, 'Act'), 'I',
    'Codex status should name the live act in place of the retired Phase summary');

  storyState = {
    beatIndex: 4,
    seenComms: lateEntry ? { [lateEntry.id]: true, ['trap_' + firstTrap.id]: true } : { ['trap_' + firstTrap.id]: true },
    graffitiShown: { ['airlock:' + GRAFFITI.REDISTRIBUTED]: true },
  };
  summary = codexProgressSummary(storyState);
  assert.equal(valueFor(summary, 'Story'), `5/${BEAT_CONTENT.length} beats`,
    'Codex status should advance story counts with beat progress');
  assert.equal(valueFor(summary, 'Figures'), '10/11 known',
    'Codex status should count beat-gated figures through beat 4');
  assert.equal(valueFor(summary, 'Graffiti'), '2/' + Object.keys(GRAFFITI).length + ' encountered',
    'Codex status should include encountered graffiti flags without leaking unseen lines');
  assert.equal(valueFor(summary, 'Comms'), countUnlockedComms(storyState, 4) + '/' + commsTotal + ' unlocked',
    'Codex status should count explicit seen flags, including persisted conditional trap signals');

  assert.equal(valueFor(summary, 'Act'), 'III',
    'Codex status should advance the live act with the story');

  const closedStory = {
    beatIndex: 7,
    seenComms: {},
    graffitiShown: {},
    flags: { endgame: true },
    journeyActs: { seen: ['I', 'II', 'III', 'IV'], current: null },
  };
  summary = codexProgressSummary(closedStory);
  assert.equal(valueFor(summary, 'Endgame'), '5/5 revealed',
    'Codex status should reveal endgame counts only at the final beat');
  assert.equal(valueFor(summary, 'Act'), undefined,
    'Codex status should not name a live act after the book closes');
  const closedRows = codexJourneyActRows(closedStory);
  assert.equal(closedRows.some((row) => row.current), false,
    'no Codex act row should read Current act after the book closes');
  assert.equal(closedRows.some((row) => row.signal), false,
    'no Codex act row should carry a live signal after the book closes');
  assert.equal(closedRows.filter((row) => row.reached).every((row) => row.sub === 'Reached'), true,
    'closed-book acts stay readable history, never a live chapter');

  const sandboxSummary = codexProgressSummary({ beatIndex: 8, flags: { sandboxContinued: true } });
  assert.equal(valueFor(sandboxSummary, 'Act'), undefined,
    'a sandbox save names no live act in Codex status');
  assert.equal(codexJourneyActRows({ beatIndex: 8, flags: { sandboxContinued: true } }).some((row) => row.signal), false,
    'a sandbox save carries no Codex act signal');
}

// PERSISTENT_CARGO — unsellable personal effects (Ship tab).
assert.ok(Array.isArray(PERSISTENT_CARGO) && PERSISTENT_CARGO.length >= 1, 'PERSISTENT_CARGO must be a non-empty array');
PERSISTENT_CARGO.forEach((p, i) => {
  for (const k of ['id', 'name', 'mass', 'note']) {
    assert.ok(k in p, `PERSISTENT_CARGO[${i}] missing "${k}"`);
  }
});
assert.match(hudSource, /PERSISTENT_CARGO_BY_ID/,
  'HUD cargo panel should resolve personal-effects names from narrative data');
assert.match(readSource('src/ui/cargoBag.js'), /Personal effects stay aboard/,
  'the bag must not drop personal effects as disposable cargo (the bag shows no zero-volume footprint, so the old hold row rule is retired)');
{
  const lockedState = {
    story: { persistentCargo: ['cmdty_ore_iron'] },
    player: { cargo: { items: { cmdty_ore_iron: 2 }, usedVolume: 2, usedMass: 2, capVolume: 40, capMass: 40 } },
  };
  assert.equal(isPersistentCargo(lockedState, 'cmdty_ore_iron'), true,
    'persistent cargo ids should be recognized from story.persistentCargo');
  assert.equal(removeCargo(lockedState, 'cmdty_ore_iron', 1), 0,
    'persistent cargo should not be removable through the cargo helper');
  assert.equal(lockedState.player.cargo.items.cmdty_ore_iron, 2,
    'failed persistent-cargo removal should leave the cargo quantity unchanged');

  const normalState = {
    story: { persistentCargo: [] },
    player: { cargo: { items: { cmdty_ore_iron: 2 }, usedVolume: 2, usedMass: 2, capVolume: 40, capMass: 40 } },
  };
  assert.equal(removeCargo(normalState, 'cmdty_ore_iron', 1), 1,
    'normal cargo should still be removable');
  assert.equal(normalState.player.cargo.items.cmdty_ore_iron, 1,
    'normal cargo removal should decrement the item quantity');

  const personal = PERSISTENT_CARGO.find((p) => p.id === 'cmdty_personal_ledger') || PERSISTENT_CARGO[0];
  const storyState = {
    story: { persistentCargo: [personal.id] },
    player: { cargo: { items: { [personal.id]: 2 }, usedVolume: 99, usedMass: 0, capVolume: 1, capMass: 40 } },
  };
  const events = [];
  const bus = {
    on() {},
    emit(event, payload) { events.push({ event, payload }); },
  };
  cargo.init({ state: storyState, bus, helpers: {}, registry: { get: () => null } });
  assert.equal(storyState.player.cargo.usedVolume, 0,
    'personal effects should not consume cargo volume');
  assert.equal(storyState.player.cargo.usedMass, 0,
    'personal effects ride in the pilot stores, so they never slow the ship');
  assert.equal(storyState.player.cargo.items[personal.id], 2, 'and they are still aboard');
  assert.ok(events.some((e) => e.event === 'cargo:changed' && e.payload.massT === 0),
    'the hold screens are told the corrected mass');
}

// STORY_BEATS — the 8-beat spine (read by the story objective tracker, P2-14). The tracker indexes
// STORY_BEATS[beat].objective for beat = state.story.beatIndex (0..7); every beat MUST have a
// non-empty objective or the tracker shows an empty "what now" (defeating its entire purpose).
assert.ok(Array.isArray(STORY_BEATS) && STORY_BEATS.length === 8, `STORY_BEATS must have 8 entries (got ${(STORY_BEATS || []).length})`);
STORY_BEATS.forEach((sb, i) => {
  assert.ok(sb.beat === i, `STORY_BEATS[${i}].beat must equal ${i} (got ${sb.beat}) — tracker indexes by position`);
  assert.ok(typeof sb.objective === 'string' && sb.objective.length > 0, `STORY_BEATS[${i}].objective must be a non-empty string (tracker shows it as the "what now")`);
  assert.ok(typeof sb.id === 'string', `STORY_BEATS[${i}].id must be a string`);
});
assert.equal(STORY_BEATS[0].id, 'cold_start', 'first story beat should be the cold-start objective');
assert.ok(!STORY_BEATS[0].objective.includes('Mine 10u Silicate'), 'story tracker must not keep mining-first cold-start copy');
assert.match(STORY_BEATS[0].objective, /sample/i, 'the first objective names the sample the opening job is about');
assert.ok(STORY_BEATS[0].objective.includes('Helios'), 'story tracker should still point the player back to Helios');
// Cross-contract: every beat index the tracker can show (0..7) must have a matching BEAT_CONTENT
// entry with a hint (the flavor line). A missing BEAT_CONTENT[beat] would make the tracker show the
// objective with no flavor; the two arrays are deliberately 8-for-8.
assert.equal(BEAT_CONTENT.length, STORY_BEATS.length,
  'BEAT_CONTENT must exactly match STORY_BEATS; triggered hooks use POST_SPINE_BEAT_CONTENT');
STORY_BEATS.forEach((_, i) => {
  const b = BEAT_CONTENT[i];
  assert.ok(typeof b.hint === 'string' && b.hint.length > 0, `BEAT_CONTENT[${i}].hint must be a non-empty string (tracker flavor line)`);
});

console.log('Codex/narrative data contract OK — SHIP, COLD_START(' + COLD_START.length + '), COMMS(' +
  COMMS_CATS.reduce((n, c) => n + COMMS[c].length, 0) + ' across ' + COMMS_CATS.length + ' cats), BEAT_CONTENT(' +
  BEAT_CONTENT.length + '), ENDGAME_CHOICES(' + ENDGAME_CHOICES.length + '), FIGURES(' + FIGURE_KEYS.length +
  '), PERSISTENT_CARGO(' + PERSISTENT_CARGO.length + '), STORY_BEATS(' + STORY_BEATS.length + ')');
