// Prompt deck policy contracts — headless. The deck module must stay importable without a DOM
// (src/ui/promptDeck.js keeps its pure helpers pure); these tests pin the ladder, digit routing
// and countdown grammar that the live deck and its adapters rely on.
import { promptDeckDocument } from './helpers/prompt-deck.mjs';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createBlackFlagPrompt } from '../src/ui/blackFlag.js';
import { createEncounterChoicePrompt } from '../src/ui/encounterChoicePrompt.js';
import { createAftermathChoicePrompt } from '../src/ui/aftermathChoicePrompt.js';
import { createRecoveryEncounterPrompt } from '../src/ui/recoveryEncounterPrompt.js';
import { createPirateParleyPrompt } from '../src/ui/pirateParleyPrompt.js';
import { promptAnswerKey } from '../src/data/inputContexts.js';
import { setPromptDevice } from '../src/ui/bindings.js';
import { createCounterweightCircuitPromptSystem, CIRCUIT_PROMPT_ID } from '../src/features/counterweightCircuit/prompts.js';
import { createRigWorkshopPresentation } from '../src/features/rigWorkshop/presentation.js';
import assert from 'node:assert/strict';

import {
  createPromptDeck,
  planLadder,
  routeDigit,
  deadlineText,
  digitIndex,
  planSlotClaim,
  fullSlotsForViewport,
  setPromptDeck,
} from '../src/ui/promptDeck.js';

const entry = (id, deadlineAt, seq = 0, choices = [], headline = '') => ({ id, deadlineAt, seq, choices, headline });

test('a new flight clears the last round announcement and permits the next one', () => {
  const doc = promptDeckDocument(1500, 900);
  const bus = createBus();
  const deck = createPromptDeck({ document: doc, state: { mode: 'flight', simTime: 10, ui: {} }, bus });
  try {
    const live = doc.getElementById('sf-prompt-deck-live');
    for (const event of ['game:newGame', 'save:loaded']) {
      deck.offerDecision({ id: 'swarm:next-round', sender: 'ROUND CLEAR', headline: 'Iron Maw',
        detail: 'Cross its bow.', choices: [{ id: 'next', label: 'Start now' }] });
      assert.match(live.textContent, /Iron Maw/);
      bus.emit(event, {});
      assert.equal(live.textContent, '');
      assert.equal(deck.size, 0);
    }
  } finally { deck.destroy(); }
});

test('Empty Seat survives pause and resume, then leaves the announcement region on Main Menu', () => {
  const doc = promptDeckDocument(1280, 720);
  const bus = createBus();
  const target = { id: 2, alive: true, data: { vesselId: 'recovery' } };
  const state = { mode: 'flight', simTime: 300, playerId: 1, player: {}, ui: {},
    run: { kind: 'adventure' }, entities: new Map([[target.id, target]]) };
  // The producer subscribes first in uiRoot. It resolves the card before the deck sees the exit.
  let deck;
  const prompt = createBlackFlagPrompt({ state, bus }, { deck: () => deck });
  deck = createPromptDeck({ document: doc, state, bus });
  try {
    const live = doc.getElementById('sf-prompt-deck-live');
    bus.emit('shipjack:opportunity', { entityId: target.id, vesselId: target.data.vesselId,
      encounterId: 'black_flag_empty_seat' });
    for (let i = 0; i < 8; i++) prompt.frame();
    assert.match(live.textContent, /Empty Seat/);
    state.mode = 'paused';
    deck.tick();
    assert.equal(deck.size, 1);
    state.mode = 'flight';
    deck.tick();
    assert.equal(deck.el.hidden, false);
    state.mode = 'paused';
    deck.tick();
    bus.emit('game:exitToMenu', { source: 'pause' });
    assert.equal(deck.size, 0);
    assert.equal(live.textContent, '');
  } finally { prompt.dispose(); deck.destroy(); }
});

test('ladder orders soonest deadline first, offer sequence breaks ties', () => {
  const order = planLadder([
    entry('law', 30, 1),
    entry('parley', 20, 2),
    entry('encounter', 40, 0),
    entry('customs', null, 3),
  ]);
  assert.deepEqual(order, ['parley', 'law', 'encounter', 'customs']);
});

test('ladder treats a ttl-only decision like an undisplayed deadline that still expires', () => {
  const order = planLadder([
    entry('receipt-ish', null, 5, []),
    entry('timed', 25, 6),
  ]);
  assert.deepEqual(order, ['timed', 'receipt-ish']);
});

test('equally urgent player decisions precede passive information and collapse accessibly on small viewports', () => {
  const entries = [
    entry('fit-check', 20, 1, [], 'CAPABILITY DOOR'),
    entry('scan-return', 20, 2, [{ id: 'investigate', label: 'INVESTIGATE' }], 'MERCY DISTRESS'),
  ];
  const order = planLadder(entries);
  assert.deepEqual(order, ['scan-return', 'fit-check'], 'the available action owns the full card first');

  const slots = fullSlotsForViewport(900, 900);
  assert.equal(slots, 1, '900 px wide reserves one full card');
  assert.equal(fullSlotsForViewport(390, 844), 1, 'phone layout uses the same compact ladder');
  assert.equal(fullSlotsForViewport(1440, 900), 1, 'desktop keeps one decision clear of the pilot');
  assert.deepEqual(routeDigit(entries, null, '6', slots), {
    type: 'choose', id: 'scan-return', choiceId: 'investigate',
  });
  assert.deepEqual(routeDigit(entries, null, '7', slots), { type: 'raise', id: 'fit-check' },
    'the passive Fit Check remains reachable as a collapsed chip');
  assert.deepEqual(planSlotClaim(entries, null, slots), {
    slots: [1, 2], answers: ['INVESTIGATE', 'RAISE CAPABILITY DOOR'],
  }, 'the visible key rail matches responsive keyboard routing');
});

test('mounted 900 px deck gives Scan Return the full card, routes Digit1, and keeps Fit Check raisable', () => {
  const previousDocument = globalThis.document;
  const doc = promptDeckDocument(900, 900);
  globalThis.document = doc;
  const chosen = [];
  const bus = {
    emit() {},
    on() { return () => {}; },
  };
  const deck = createPromptDeck({ document: doc, state: { mode: 'flight', simTime: 0, ui: {} }, bus });
  try {
    deck.offerDecision({
      id: 'fit-check', kind: 'info', sender: 'FIT CHECK', headline: 'CAPABILITY DOOR',
      detail: 'The fit lacks the named head — not yet.', ttlAt: 10, choices: [],
    });
    deck.offerDecision({
      id: 'scan-return', kind: 'info', sender: 'SCAN RETURN', headline: 'MERCY DISTRESS',
      detail: 'STRONG · 98 u · PASS 1 — Clamp it clear before the hauler arrives.',
      ttlAt: 10, choices: [{ id: 'investigate', label: 'INVESTIGATE MANUALLY' }],
      onChoose: (choiceId, source) => chosen.push({ choiceId, source }),
    });

    assert.equal(deck.el.children.length, 2);
    assert.equal(deck.el.children[0].dataset.deckId, 'scan-return', 'the actual layout projects choices into its priority order');
    assert.equal(deck.el.children[1].classList.contains('sf-prompt-chip'), true);
    assert.equal(deck.el.children[1].dataset.deckId, 'fit-check');
    assert.match(deck.el.children[1].getAttribute('aria-label'), /CAPABILITY DOOR/);

    assert.equal(deck.claimedDigits, null, 'R17: answers ride 6–9 and 0, so the deck never borrows a power key');
    doc.dispatch('keydown', { key: '&', code: 'Digit6', repeat: true });
    assert.deepEqual(chosen, [], 'a flight key held through an incoming offer cannot answer it');
    doc.dispatch('keydown', { key: '&', code: 'Digit6' });
    assert.deepEqual(chosen, [{ choiceId: 'investigate', source: 'keyboard' }],
      'the visible action owns Digit1');

    deck.el.children[1].click();
    assert.equal(deck.raisedId, 'fit-check', 'the collapsed passive card remains raisable');
    assert.equal(deck.el.children[0].dataset.deckId, 'fit-check', 'explicit raise is preserved');
    deck.clearAll();
    assert.equal(deck.claimedDigits, null, 'closing the deck immediately gives numbers back to flight');
  } finally {
    deck.destroy();
    globalThis.document = previousDocument;
  }
});

test('1280×720 encounter takes the target column without measuring the law panel or clipping the reply list', () => {
  const doc = promptDeckDocument(1280, 720);
  const state = { mode: 'flight', simTime: 20, ui: {} };
  const bus = createBus();
  const dock = doc.createElement('div');
  dock.className = 'sf-rightdock';
  const law = doc.createElement('div');
  law.id = 'sf-sector-law';
  let reads = 0;
  law.getBoundingClientRect = () => { reads++; return { top: 279 }; };
  const target = doc.createElement('div');
  target.className = 'sf-target';
  target.textContent = 'Silicate Asteroid';
  dock.append(law, target);
  doc.body.appendChild(dock);
  const deck = createPromptDeck({ document: doc, state, bus });
  deck.el.getBoundingClientRect = () => ({ top: 79 });
  const encounter = createEncounterChoicePrompt({ state, bus });
  const answers = [];
  bus.on('encounter:choose', payload => answers.push(payload));
  const options = [
    { id: 'take', label: 'Take the lot' }, { id: 'bargain', label: 'Bargain' }, { id: 'leave', label: 'Leave it' },
  ];
  try {
    for (let i = 0; i < options.length; i++) {
      bus.emit('encounter:choiceOffered', {
        encounterId: 'civilian-core', title: 'SCOOP ON THE CIVILIAN CORE', deadlineAt: 73,
        detail: 'VAEL: The scoop is the whole lot, civilian core has room to bargain.', options,
      });
      assert.equal(doc.body.getAttribute('data-sf-prompt-open'), '1');
      assert.equal(reads, 0, 'the displaced law panel cannot impose its old 200px ceiling');
      assert.ok(!deck.el.style.maxHeight, 'the visor controls available space on every resize');
      const card = deck.el.querySelector('.sf-prompt');
      const buttons = card.querySelector('.sf-prompt__choices').children;
      assert.deepEqual(buttons.map(btn => [btn.dataset.choiceId, btn.firstElementChild.textContent]),
        [['take', '6'], ['bargain', '7'], ['leave', '8']]);
      const button = buttons[i];
      button.closest = selector => selector === '[data-choice-id]' ? button : null;
      for (const handler of card.listeners.click) handler({ target: button });
      assert.equal(answers.length, i + 1, 'each delegated click submits once');
      assert.equal(answers[i].choiceId, options[i].id);
      assert.equal(answers[i].source, 'click');
      assert.equal(doc.body.getAttribute('data-sf-prompt-open'), null, 'release the column immediately with reduced motion');
      assert.equal(dock.querySelector('.sf-target'), target, 'the current target stays mounted');
    }
  } finally {
    encounter.destroy();
    deck.destroy();
  }
});

test('Escape is never consumed by the deck: it does not choose a cancel choice and leaves Cargo/Pause to ui/input', () => {
  const doc = promptDeckDocument(1500, 900);
  const state = { mode: 'flight', simTime: 20, ui: { cargoPanelOpen: true } };
  const chosen = [];
  const deck = createPromptDeck({ document: doc, state });
  const offer = () => deck.offerDecision({ id: 'custody', kind: 'warn', sender: 'CIVILIAN RECOVERY',
    headline: 'Rell of the Moisture Column', deadlineAt: 75,
    choices: [{ id: 'help', label: 'Help now' }, { id: 'decline', label: 'Decline', cancel: true }],
    onChoose: (id, source) => chosen.push({ id, source }) });
  try {
    offer();
    assert.equal(deck.el.hidden, false);
    assert.equal(doc.body.classList.contains('sf-flight-decision-open'), true);
    doc.dispatch('keydown', { key: 'Escape', code: 'Escape' });
    assert.deepEqual(chosen, [], 'Escape with Cargo open is left to ui/input.js and does not choose the cancel choice');
    assert.equal(deck.hasDecision('custody'), true);
    assert.equal(deck.claimedDigits, null, 'R17: no power key is borrowed');
    doc.dispatch('keydown', { key: '6', code: 'Digit6' });
    assert.deepEqual(chosen, [{ id: 'help', source: 'keyboard' }]);
    offer();
    state.ui.cargoPanelOpen = false;
    doc.dispatch('keydown', { key: 'Escape', code: 'Escape' });
    assert.deepEqual(chosen, [{ id: 'help', source: 'keyboard' }],
      'Escape in flight is left for ui/input.js to open Pause and does not choose the cancel choice');
    assert.equal(deck.hasDecision('custody'), true);
    doc.dispatch('keydown', { key: '7', code: 'Digit7' });
    assert.deepEqual(chosen, [{ id: 'help', source: 'keyboard' }],
      'the cancel choice old key 7 stays empty and does nothing');
    doc.dispatch('keydown', { key: '0', code: 'Digit0' });
    assert.deepEqual(chosen, [{ id: 'help', source: 'keyboard' }, { id: 'decline', source: 'keyboard' }],
      'the cancel choice answers on the last answer key, 0');
    deck.clearAll();
    assert.equal(doc.body.classList.contains('sf-flight-decision-open'), false);
  } finally { deck.destroy(); }
});

test('Counterweight page changes keep the registrar ahead of an unsolicited Workshop offer', () => {
  const previousDocument = globalThis.document;
  const doc = promptDeckDocument(1500, 900);
  globalThis.document = doc;
  const state = { mode: 'flight', simTime: 10, ui: {} };
  const bus = createBus();
  const deck = createPromptDeck({ document: doc, state, bus });
  const workshop = createRigWorkshopPresentation({ state, bus, getDeck: () => deck });
  const circuit = createCounterweightCircuitPromptSystem();
  const choices = [];
  bus.on('counterweightCircuit:action', intent => choices.push(intent));
  setPromptDeck(deck);
  try {
    circuit.init({ bus });
    bus.emit('counterweightCircuit:offer', { id: 'counterweight:registrar', generation: 3, headline: 'COUNTERWEIGHT CIRCUIT',
      choices: [{ id: 'events', label: 'Course list & previews' }] });
    const registrar = deck.el.children[0];
    bus.emit('rigWorkshop:prompt', { id: 'rig-workshop', revision: 1, title: 'RATCHET · A workshop, two loan machines',
      options: [{ id: 'visit', label: 'Plot route to the workshop' }, { id: 'later', label: 'Not now' }] });
    assert.equal(deck.raisedId, CIRCUIT_PROMPT_ID);
    doc.dispatch('keydown', { key: '6' });
    assert.ok(deck.el.children[0] === registrar, 'the same registrar card holds its place while the simulation replies');
    doc.dispatch('keydown', { key: '6' });
    assert.deepEqual(choices.map(({ action }) => action), ['events'], 'repeat input cannot send a second in-flight choice');

    bus.emit('counterweightCircuit:offer', { id: 'counterweight:events', generation: 4, headline: 'COURSES',
      choices: [{ id: 'preview:long_arm', label: '2. THE LONG ARM' }] });
    assert.ok(deck.el.children[0] === registrar);
    doc.dispatch('keydown', { key: '6' });
    assert.equal(choices.at(-1).eventId, 'long_arm');
    bus.emit('counterweightCircuit:offer', { id: 'counterweight:preview:long_arm', generation: 5, headline: '2. THE LONG ARM',
      choices: [{ id: 'attempt:long_arm', label: 'Ranked attempt' }] });
    assert.ok(deck.el.children[0] === registrar, 'the Long Arm preview is still the expanded card');
    assert.equal(deck.el.children[1].dataset.deckId, 'rig-workshop:rig-workshop');
    assert.ok(deck.el.children[1].classList.contains('sf-prompt-chip'), 'Workshop remains reachable');

    deck.offerDecision({ id: 'safety', headline: 'Urgent call', deadlineAt: 15, choices: [{ id: 'answer', label: 'Answer' }] });
    assert.equal(deck.raisedId, 'safety', 'a genuine deadline may interrupt the registrar');
    deck.resolveDecision('safety');
    bus.emit('counterweightCircuit:close');
    assert.equal(deck.hasDecision(CIRCUIT_PROMPT_ID), false);
    assert.equal(deck.raisedId, 'rig-workshop:rig-workshop', 'the optional offer expands after leaving the registrar');
  } finally {
    circuit.destroy();
    workshop.destroy();
    deck.destroy();
    setPromptDeck(null);
    globalThis.document = previousDocument;
  }
});


test('observed aftermath yields to real timed recovery and retires off-field without losing its choice', () => {
  const previousDocument = globalThis.document, doc = promptDeckDocument(1460,900);
  globalThis.document = doc;
  const player={id:1,pos:{x:0,z:0}}, distant={id:2,occupantGeneration:4,pos:{x:1600,z:0}};
  const state={mode:'flight',simTime:10,world:{currentSectorId:'sector_ceres_belt'},ui:{},playerId:1,entities:new Map([[1,player],[2,distant]])};
  const bus=createBus(), deck=createPromptDeck({document:doc,state,bus});
  const aftermath=createAftermathChoicePrompt({state,bus,deck});
  const recovery=createRecoveryEncounterPrompt({state,bus,document:doc});
  try {
    const offer={sectorId:'sector_ceres_belt',choices:[{id:'salvage',label:'Salvage'},{id:'escape',label:'Leave'}]};
    bus.emit('combat:aftermathChoices',offer);
    assert.equal(deck.size,0,'unwitnessed sector debris does not mount a decision');
    bus.emit('combat:outcome',{sectorId:'sector_ceres_belt',entityId:2,occupantGeneration:4});
    bus.emit('combat:aftermathChoices',offer);
    assert.equal(deck.size,0,'a remote NPC outcome is not a witnessed encounter');
    distant.pos.x=200;bus.emit('combat:outcome',{sectorId:'sector_ceres_belt',entityId:2,occupantGeneration:4});
    bus.emit('combat:aftermathChoices',offer);
    assert.equal(deck.size,0,'a nearby but unselected NPC outcome does not claim the pilot was involved');
    bus.emit('combat:outcome',{sectorId:'sector_ceres_belt',entityId:2,occupantGeneration:4,killerId:1});
    bus.emit('combat:aftermathChoices',offer);
    assert.equal(deck.raisedId,'aftermath:field','the player-caused field is actionable');
    bus.emit('surrender:option',{id:'civilian-1',recoveryKind:'civilian_disabled',phase:'awaiting_tether',deadlineAt:78,label:'Jorah',remainingQty:16});
    assert.equal(deck.raisedId,'custody','the real civilian deadline outranks the untimed field');
    assert.equal(deck.el.children[0].dataset.deckId,'custody');
    assert.equal(deck.el.children[1].classList.contains('sf-prompt-chip'),true,'the other decision stays accessible');
    deck.el.children[1].click();
    assert.equal(deck.raisedId,'aftermath:field');
    state.simTime=11;deck.tick();
    assert.equal(deck.raisedId,'aftermath:field','refreshing the recovery countdown cannot undo a deliberate raise');
    player.pos.x=1000;deck.tick();
    assert.equal(deck.el.children.length,1,'an abandoned field no longer covers flight or claims a digit');
    assert.equal(deck.hasDecision('aftermath:field'),true,'the unresolved choice remains retained');
    assert.equal(deck.choose('aftermath:field','salvage','keyboard'),false,'a hidden field cannot intercept a power key');
    player.pos.x=0;deck.tick();
    assert.equal(deck.el.children.length,2,'returning to the same field restores the choice');
    assert.equal(deck.el.children[1].dataset.deckId,'aftermath:field');
    bus.emit('sector:exit');assert.equal(deck.size,0,'sector exit clears stale choices and their input claims');
  } finally { recovery.destroy();aftermath.destroy();deck.destroy();globalThis.document=previousDocument; }
});

test('a newly arriving real deadline preempts a manually raised untimed field', () => {
  const previousDocument=globalThis.document,doc=promptDeckDocument(1460,900);globalThis.document=doc;
  const deck=createPromptDeck({document:doc,state:{mode:'flight',simTime:10,ui:{}},bus:{emit(){},on(){return()=>{};}}});
  try {
    deck.offerDecision({id:'old',headline:'FIELD',choices:[{id:'leave',label:'Leave'}]});
    deck.raise('old');
    deck.offerDecision({id:'new',headline:'CIVILIAN',deadlineAt:78,choices:[]});
    assert.equal(deck.raisedId,'new');
    assert.equal(deck.el.children[1].dataset.deckId,'old');
  } finally {deck.destroy();globalThis.document=previousDocument;}
});

test('digits are global display-line slots: every printed keycap fires, chips claim the rest', () => {
  const entries = [
    entry('parley', 20, 1, [{ id: 'comply' }, { id: 'refuse' }, { id: 'run' }]),
    entry('law', 30, 2, [{ id: 'comply' }]),
    entry('encounter', 40, 0, [{ id: 'respond' }, { id: 'log' }]),
  ];
  // Display line: parley (raised) + law full; encounter is the one chip.
  // Walk: comply=1 refuse=2 run=3 law-comply=4, chip encounter=5.
  assert.deepEqual(routeDigit(entries, 'parley', '6'), { type: 'choose', id: 'parley', choiceId: 'comply' });
  assert.deepEqual(routeDigit(entries, 'parley', '8'), { type: 'choose', id: 'parley', choiceId: 'run' });
  assert.deepEqual(routeDigit(entries, 'parley', '9'), { type: 'choose', id: 'law', choiceId: 'comply' });
  assert.deepEqual(routeDigit(entries, 'parley', '0'), { type: 'raise', id: 'encounter' });
  assert.equal(routeDigit(entries, 'parley', '1'), null);
  // numpad and bare digit keys route identically
  assert.deepEqual(routeDigit(entries, 'parley', 'Digit7'), { type: 'choose', id: 'parley', choiceId: 'refuse' });
  assert.deepEqual(routeDigit(entries, 'parley', 'Numpad8'), { type: 'choose', id: 'parley', choiceId: 'run' });
});

test('a player raise re-orders the display line and the digit walk follows what is printed', () => {
  const entries = [
    entry('a', 20, 1, [{ id: 'x' }]),
    entry('b', 30, 2, [{ id: 'y' }]),
    entry('c', 40, 3, [{ id: 'z' }]),
  ];
  // 'c' was raised: display line c, a, b — full c+a, chip b. Walk: z=1, x=2, chip b=3.
  assert.deepEqual(routeDigit(entries, 'c', '6'), { type: 'choose', id: 'c', choiceId: 'z' });
  assert.deepEqual(routeDigit(entries, 'c', '7'), { type: 'choose', id: 'a', choiceId: 'x' });
  assert.deepEqual(routeDigit(entries, 'c', '8'), { type: 'raise', id: 'b' });
  assert.equal(routeDigit(entries, 'c', '9'), null);
  // a stale raised id falls back to the ladder head
  assert.deepEqual(routeDigit(entries, 'gone', '6'), { type: 'choose', id: 'a', choiceId: 'x' });
});

test('disabled choices never claim a digit — the key routes to the next visible thing', () => {
  const entries = [
    entry('law', 30, 1, [{ id: 'comply', disabled: true }, { id: 'flee' }]),
  ];
  // digit 1 targets the first NON-disabled choice (flee), digit 2 raises (no chips → null)
  assert.deepEqual(routeDigit(entries, 'law', '6'), { type: 'choose', id: 'law', choiceId: 'flee' });
  assert.equal(routeDigit(entries, 'law', '7'), null);
});

test('countdown grammar counts whole seconds and says nothing on an untimed card', () => {
  assert.equal(deadlineText(30, 18.4), 'Choose a response · 12 seconds');
  assert.equal(deadlineText(30, 29.2), 'Choose a response · 1 second');
  assert.equal(deadlineText(30, 40), 'Choose a response · 0 seconds');
  assert.equal(deadlineText(null, 10), '');
});

test('slot claim mirrors the digit walk — borrowed rail sockets show the printed answers', () => {
  const entries = [
    entry('parley', 20, 1, [{ id: 'comply', label: 'COMPLY' }, { id: 'refuse', label: 'REFUSE' }, { id: 'run', label: 'RUN' }]),
    entry('law', 30, 2, [{ id: 'comply', label: 'COMPLY' }], 'SECTOR LAW'),
    entry('encounter', 40, 0, [{ id: 'respond', label: 'RESPOND' }, { id: 'log', label: 'LOG' }], 'STRANGE SIGNAL'),
  ];
  // Same walk as routeDigit: parley choices 1-3, law comply 4, chip raise 5.
  assert.deepEqual(planSlotClaim(entries, 'parley'), {
    slots: [1, 2, 3, 4, 5],
    answers: ['COMPLY', 'REFUSE', 'RUN', 'COMPLY', 'RAISE STRANGE SIGNAL'],
  });
  // A player raise re-orders the claim exactly like the keys: encounter's two choices,
  // parley's three, then the collapsed law chip.
  assert.deepEqual(planSlotClaim(entries, 'encounter'), {
    slots: [1, 2, 3, 4, 5, 6],
    answers: ['RESPOND', 'LOG', 'COMPLY', 'REFUSE', 'RUN', 'RAISE SECTOR LAW'],
  });
});

test('slot claim releases when nothing routes — disabled choices and empty ladders claim nothing', () => {
  assert.equal(planSlotClaim([], null), null);
  assert.equal(planSlotClaim([entry('bare', null, 0)], null), null,
    'a status frame with no choices captures no digits');
  const disabledOnly = [entry('law', 30, 1, [{ id: 'comply', disabled: true }])];
  assert.equal(planSlotClaim(disabledOnly, 'law'), null,
    'an all-disabled frame routes no digit, so the rail stays unclaimed');
  // Disabled choices never claim a slot: only 'flee' borrows digit 1.
  const mixed = [entry('law', 30, 1, [{ id: 'comply', label: 'COMPLY', disabled: true }, { id: 'flee', label: 'FLEE' }])];
  assert.deepEqual(planSlotClaim(mixed, 'law'), { slots: [1], answers: ['FLEE'] });
});

test('digit parsing covers bare keys and both keypad code families — answers ride 6–9 and 0 (R17)', () => {
  assert.equal(digitIndex('6'), 0);
  assert.equal(digitIndex('Digit9'), 3);
  assert.equal(digitIndex('Numpad7'), 1);
  assert.equal(digitIndex('Digit0'), 4);
  for (const power of ['1', 'Digit2', 'Numpad3', 'Digit4', '5']) {
    assert.equal(digitIndex(power), -1, `R17: "Nothing may steal keys 1–5 in flight" (${power})`);
  }
  assert.equal(digitIndex('Tab'), -1);
});

test('a live Ratchet bench card pages its 8 choices three at a time: 6-8 answer, 9 is MORE, 0 cancels', () => {
  const doc = promptDeckDocument(1500, 900);
  const state = { mode: 'flight', simTime: 10, ui: {} };
  const bus = createBus();
  const deck = createPromptDeck({ document: doc, state, bus });
  const workshop = createRigWorkshopPresentation({ state, bus, getDeck: () => deck });
  const answers = [];
  bus.on('rigWorkshop:choose', (intent) => answers.push(intent));
  const payload = (revision) => ({
    id: 'bench', revision,
    title: 'Little Mule · 6 real parts',
    detail: 'Mass unladen · 8 reclaimed parts on the bench',
    options: [
      { id: 'edit', label: 'Build · six parts' },
      { id: 'couple', label: 'Couple ship' },
      { id: 'release', label: 'Release tow' },
      { id: 'power', label: 'Enable movers' },
      { id: 'care', label: 'Repair · undo · name' },
      { id: 'rigs', label: 'Choose machine' },
      { id: 'jobs', label: 'Outside jobs' },
      { id: 'close', label: 'Take a test pull', cancel: true },
    ],
  });
  const offer = (revision) => bus.emit('rigWorkshop:prompt', payload(revision));
  const nodes = () => {
    const found = [];
    const visit = (node) => {
      if (node.classList?.contains('sf-prompt__choice')) found.push(node);
      for (const child of node.children || []) visit(child);
    };
    visit(deck.el);
    return found;
  };
  const choiceButtons = () => nodes().filter((node) => node.dataset?.choiceId);
  const keys = () => Object.fromEntries(choiceButtons()
    .map((btn) => [btn.dataset.choiceId, btn.firstElementChild.textContent]));
  const moreButton = () => nodes().find((node) => node.classList.contains('sf-prompt__choice--more'));
  const liveText = () => doc.getElementById('sf-prompt-deck-live').textContent;
  const press = (key) => doc.dispatch('keydown', { key, code: `Digit${key}` });
  try {
    offer(1);
    assert.equal(deck.hasDecision('rig-workshop:bench'), true);
    assert.deepEqual(choiceButtons().map((btn) => btn.lastElementChild.textContent),
      ['Build · six parts', 'Couple ship', 'Release tow', 'Take a test pull'],
      'page 1 shows its three choices and the cancel choice; the rest are paged away');
    assert.deepEqual(keys(), {
      edit: '6', couple: '7', release: '8', close: '0',
    }, 'page 1 keys Build, Couple and Release; 0 stays the cancel choice');
    assert.equal(keys().power, undefined, 'page 2 choices are not on the glass yet');
    assert.equal(moreButton().firstElementChild.textContent, '9');
    assert.equal(moreButton().lastElementChild.textContent, 'MORE');
    assert.match(liveText(), /6 Build · six parts, 7 Couple ship, 8 Release tow, 9 MORE · page 1 of 3, 0 Take a test pull/);
    assert.doesNotMatch(liveText(), /Enable movers|Repair · undo|Choose machine|Outside jobs/,
      'an announcement reads only the current page');

    press('9');
    assert.deepEqual(answers, [], 'MORE pages the card and answers nothing');
    assert.deepEqual(keys(), {
      power: '6', care: '7', rigs: '8', close: '0',
    }, 'page 2 keys Power, Repair and Choose machine');
    assert.equal(moreButton().firstElementChild.textContent, '9');
    assert.match(liveText(), /6 Enable movers, 7 Repair · undo · name, 8 Choose machine, 9 MORE · page 2 of 3, 0 Take a test pull/);
    assert.doesNotMatch(liveText(), /Build · six parts|Outside jobs/);

    press('9');
    assert.deepEqual(keys(), {
      jobs: '6', close: '0',
    }, 'page 3 keys Outside jobs');
    assert.match(liveText(), /6 Outside jobs, 9 MORE · page 3 of 3, 0 Take a test pull/);
    assert.doesNotMatch(liveText(), /Build · six parts|Enable movers/);

    press('9');
    assert.equal(keys().edit, '6', 'MORE wraps back to the first page');

    press('9');
    assert.equal(keys().care, '7');
    offer(2);
    assert.deepEqual(keys(), {
      power: '6', care: '7', rigs: '8', close: '0',
    }, 'TIDY-3F rule 2: a same-id re-offer keeps the page the player is on, not page 1');
    assert.match(liveText(), /MORE · page 2 of 3/);
    assert.match(liveText(), /6 Enable movers, 7 Repair · undo · name, 8 Choose machine/);
    press('7');
    assert.deepEqual(answers.map(({ choiceId }) => choiceId), ['care'], 'page 2 key 7 answers Repair');
    assert.equal(answers.at(-1).source, 'keyboard');

    offer(3);
    assert.deepEqual(keys(), {
      edit: '6', couple: '7', release: '8', close: '0',
    }, 'TIDY-3F rule 2: only a new card starts on page 1');
    assert.match(liveText(), /MORE · page 1 of 3/);

    press('0');
    assert.equal(answers.at(-1).choiceId, 'close', 'the cancel choice still prints and answers 0 on every page');
    assert.equal(deck.hasDecision('rig-workshop:bench'), false);

    // CONTROLLER-1 + TIDY-3F: the pad walks every choice with nav; the page follows the cursor so
    // the printed A slot and the announcement read the row the highlight is on.
    setPromptDevice('gamepad');
    offer(4);
    assert.equal(keys().edit, 'A', 'the pad prints A on the first choice of page 1');
    assert.equal(keys().close, 'B');
    assert.equal(moreButton().firstElementChild.textContent, '', 'the pad prints no digit key it cannot press');
    deck.gamepadNav('down');
    deck.gamepadNav('down');
    deck.gamepadNav('down');
    assert.equal(keys().power, 'A', 'nav past Release flips to page 2 and the A slot follows');
    assert.deepEqual(keys(), {
      power: 'A', care: '', rigs: '', close: 'B',
    });
    assert.match(liveText(), /A Enable movers, Repair · undo · name, Choose machine, MORE · page 2 of 3, B Take a test pull/);
    assert.equal(deck.gamepadCapture({ accept: { pressed: true } }), true);
    assert.equal(answers.at(-1).choiceId, 'power');
    assert.equal(answers.at(-1).source, 'gamepad');
    offer(5);
    deck.gamepadNav('down');
    deck.gamepadNav('down');
    deck.gamepadCapture({ cancel: { pressed: true } });
    assert.equal(answers.at(-1).choiceId, 'close', 'B still answers the cancel choice on a pad');
  } finally {
    setPromptDevice('kbm');
    workshop.destroy();
    deck.destroy();
  }
});

const liveCardState = () => {
  const hailer = { id: 'raider-1', factionId: 'faction_reach', data: { callsign: 'CUTLASS-7' } };
  return {
    mode: 'flight', simTime: 10, ui: {},
    world: { currentSectorId: 'sector_tethys_junction' },
    playerId: 1,
    player: { cargo: { items: { cmdty_refined_metals: 12 } } },
    entities: new Map([[1, { id: 1, pos: { x: 0, z: 0 } }], [hailer.id, hailer]]),
  };
};

const liveCardButtons = (deck) => {
  const buttons = [];
  const visit = (node) => {
    if (node.classList?.contains('sf-prompt__choice')) buttons.push(node);
    for (const child of node.children || []) visit(child);
  };
  visit(deck.el);
  return buttons;
};

const printedKeys = (buttons) => buttons.map((btn) => btn.firstElementChild.textContent);

// Pre-TIDY-3B key walk (git show 3bb93b6a1a9^:src/ui/promptDeck.js): every usable choice
// takes the next answer slot 0..4 in order (keys 6-9, 0); disabled choices take none.
const preTidyKeys = (choices) => {
  let slot = 0;
  return choices.map((choice) => {
    if (choice.disabled) return '';
    const key = promptAnswerKey(slot);
    slot += 1;
    return key;
  });
};

test('the live wreck recovery card keeps non-cancel keys, gives cancel 0 and leaves its old key dead', () => {
  const previousDocument = globalThis.document;
  const doc = promptDeckDocument(1500, 900);
  globalThis.document = doc;
  const state = liveCardState();
  const bus = createBus();
  const deck = createPromptDeck({ document: doc, state, bus });
  const recovery = createRecoveryEncounterPrompt({ state, bus, document: doc });
  const chosen = [];
  bus.on('recovery:choose', (payload) => chosen.push(payload));
  const readout = (hasSurvivor) => ({
    recoveryId: 'recovery:test-wreck', phase: 'decision', sectorId: state.world.currentSectorId,
    entityId: 2, pos: { x: 0, z: 0 }, classification: 'freighter',
    condition: hasSurvivor ? 'intact_hull' : 'no_life_signs',
    conditionLabel: 'DISABLED FREIGHTER', ownership: 'unclaimed', legalStatus: 'salvage',
    hasSurvivor, poweredSurprise: null, hazard: null, hazardRemaining_s: null,
    stabilization: 1, stabilizationMode: 'station_keeping', stabilizeRequired_s: 6,
    retryReason: null, committedChoice: null, towClear_wu: 260,
  });
  try {
    bus.emit('recovery:decisionReady', readout(false));
    let buttons = liveCardButtons(deck);
    assert.deepEqual(buttons.map((b) => b.lastElementChild.textContent), ['RESCUE', 'STRIP', 'BLACK BOX'],
      'TIDY-3G rule 3: the cancel choice is drawn last, after STRIP');
    // Pre-TIDY-3B (RESCUE disabled): BLACK BOX 6, STRIP 7. Now cancel BLACK BOX is 0 and is
    // drawn last, STRIP keeps 7, and BLACK BOX's old key 6 stays empty.
    const noSurvivorChoices = [
      { id: 'rescue', disabled: true }, { id: 'blackbox', cancel: true }, { id: 'strip' },
    ];
    assert.deepEqual(preTidyKeys(noSurvivorChoices), ['', '6', '7']);
    assert.deepEqual(printedKeys(buttons), ['', '7', '0'], 'TIDY-3G rule 3: printed keys read top-down 7, 0');
    doc.dispatch('keydown', { key: '6', code: 'Digit6' });
    assert.deepEqual(chosen, [], "the cancel choice's old key 6 does nothing");
    assert.equal(deck.hasDecision('recovery'), true);
    doc.dispatch('keydown', { key: '7', code: 'Digit7' });
    assert.deepEqual(chosen.map((p) => p.choice), ['strip'], 'STRIP keeps the key it had before TIDY-3B');
    chosen.length = 0;
    doc.dispatch('keydown', { key: '0', code: 'Digit0' });
    assert.deepEqual(chosen.map((p) => p.choice), ['blackbox'], 'the cancel choice answers 0');
    const liveText = doc.getElementById('sf-prompt-deck-live').textContent;
    assert.match(liveText, /0 BLACK BOX/, 'the screen-reader announcement reads the printed key');
    assert.match(liveText, /7 STRIP/);
    assert.doesNotMatch(liveText, /1 RESCUE|2 BLACK BOX|3 STRIP/);

    chosen.length = 0;
    bus.emit('recovery:decisionReady', readout(true));
    buttons = liveCardButtons(deck);
    const withSurvivorChoices = [
      { id: 'rescue' }, { id: 'blackbox', cancel: true }, { id: 'strip' },
    ];
    assert.deepEqual(preTidyKeys(withSurvivorChoices), ['6', '7', '8']);
    assert.deepEqual(printedKeys(buttons), ['6', '8', '0'],
      'TIDY-3G rule 3: RESCUE keeps 6, STRIP keeps 8, cancel BLACK BOX is 0 and drawn last');
    doc.dispatch('keydown', { key: '7', code: 'Digit7' });
    assert.deepEqual(chosen, [], "the cancel choice's old key 7 does nothing");
    doc.dispatch('keydown', { key: '8', code: 'Digit8' });
    assert.deepEqual(chosen.map((p) => p.choice), ['strip']);
    doc.dispatch('keydown', { key: '6', code: 'Digit6' });
    assert.deepEqual(chosen.map((p) => p.choice), ['strip', 'rescue']);
    doc.dispatch('keydown', { key: '0', code: 'Digit0' });
    assert.deepEqual(chosen.map((p) => p.choice), ['strip', 'rescue', 'blackbox']);
    const liveWithSurvivor = doc.getElementById('sf-prompt-deck-live').textContent;
    assert.match(liveWithSurvivor, /6 RESCUE, 8 STRIP, 0 BLACK BOX/,
      'TIDY-3G rule 3: the announcement reads the drawn rows with cancel last');
  } finally {
    recovery.destroy();
    deck.destroy();
    globalThis.document = previousDocument;
  }
});

test('the live pirate toll card keeps COMPLY on 6 and RUN on 8, puts cancel REFUSE on 0 and leaves 7 dead', () => {
  const previousDocument = globalThis.document;
  const doc = promptDeckDocument(1500, 900);
  globalThis.document = doc;
  const state = liveCardState();
  const bus = createBus();
  const deck = createPromptDeck({ document: doc, state, bus });
  const parley = createPirateParleyPrompt({ state, bus });
  const chosen = [];
  bus.on('pirateParley:choose', (payload) => chosen.push(payload));
  const demand = {
    squadId: 'sq-toll', hailerId: 'raider-1', memberIds: ['raider-1'], doctrineId: 'toll',
    factionId: 'faction_reach', phase: 'demand', startedAt: 5, demandAt: 10, deadlineAt: 18,
    demand: { kind: 'cargo', commodityId: 'cmdty_refined_metals', amount: 3, qty: 3 },
    choice: null, escapeRadius: 1200, tithe: { kind: 'cargo' }, recognized: false, grudged: false,
  };
  try {
    bus.emit('pirateParley:demand', demand);
    const buttons = liveCardButtons(deck);
    assert.deepEqual(buttons.map((b) => b.lastElementChild.textContent), ['COMPLY', 'RUN 1.2 KM', 'REFUSE'],
      'TIDY-3G rule 3: the cancel choice REFUSE is drawn last');
    const choices = [{ id: 'comply' }, { id: 'refuse', cancel: true }, { id: 'run' }];
    assert.deepEqual(preTidyKeys(choices), ['6', '7', '8']);
    assert.deepEqual(printedKeys(buttons), ['6', '8', '0'],
      'TIDY-3G rule 3: COMPLY 6, RUN 8, cancel REFUSE 0 drawn last');
    doc.dispatch('keydown', { key: '7', code: 'Digit7' });
    assert.deepEqual(chosen, [], "the cancel choice's old key 7 does nothing");
    assert.equal(deck.hasDecision('pirateParley'), true);
    doc.dispatch('keydown', { key: '6', code: 'Digit6' });
    assert.equal(chosen.at(-1).choice, 'comply');
    doc.dispatch('keydown', { key: '0', code: 'Digit0' });
    assert.equal(chosen.at(-1).choice, 'refuse');
    doc.dispatch('keydown', { key: '8', code: 'Digit8' });
    assert.equal(chosen.at(-1).choice, 'run');
    assert.deepEqual(chosen.map((p) => p.choice), ['comply', 'refuse', 'run']);
  } finally {
    parley.destroy();
    deck.destroy();
    globalThis.document = previousDocument;
  }
});

test('a collapsed chip announces only its own raise key, not the visible card answer keys (TIDY-3D)', () => {
  const previousDocument = globalThis.document;
  const doc = promptDeckDocument(1500, 900);
  globalThis.document = doc;
  const state = liveCardState();
  const bus = createBus();
  const deck = createPromptDeck({ document: doc, state, bus });
  const parley = createPirateParleyPrompt({ state, bus });
  const recovery = createRecoveryEncounterPrompt({ state, bus, document: doc });
  const chosen = [];
  bus.on('pirateParley:choose', (payload) => chosen.push({ deck: 'pirateParley', ...payload }));
  bus.on('recovery:choose', (payload) => chosen.push({ deck: 'recovery', ...payload }));
  const demand = {
    squadId: 'sq-toll', hailerId: 'raider-1', memberIds: ['raider-1'], doctrineId: 'toll',
    factionId: 'faction_reach', phase: 'demand', startedAt: 5, demandAt: 10, deadlineAt: 18,
    demand: { kind: 'cargo', commodityId: 'cmdty_refined_metals', amount: 3, qty: 3 },
    choice: null, escapeRadius: 1200, tithe: { kind: 'cargo' }, recognized: false, grudged: false,
  };
  const readout = {
    recoveryId: 'recovery:test-wreck', phase: 'decision', sectorId: state.world.currentSectorId,
    entityId: 2, pos: { x: 0, z: 0 }, classification: 'freighter',
    condition: 'intact_hull', conditionLabel: 'DISABLED FREIGHTER', ownership: 'unclaimed',
    legalStatus: 'salvage', hasSurvivor: true, poweredSurprise: null, hazard: null,
    hazardRemaining_s: null, stabilization: 1, stabilizationMode: 'station_keeping',
    stabilizeRequired_s: 6, retryReason: null, committedChoice: null, towClear_wu: 260,
  };
  try {
    bus.emit('pirateParley:demand', demand);
    assert.equal(deck.raisedId, 'pirateParley');
    assert.match(doc.getElementById('sf-prompt-deck-live').textContent, /6 COMPLY, 8 RUN 1\.2 KM, 0 REFUSE/,
      'the full toll card reads the keys it prints, in drawn order with cancel last');

    bus.emit('recovery:decisionReady', readout);
    assert.equal(deck.raisedId, 'pirateParley', 'the sooner deadline keeps the full card');
    const chip = deck.el.children[1];
    assert.equal(chip.dataset.deckId, 'recovery');
    assert.ok(chip.classList.contains('sf-prompt-chip'));
    const chipKey = chip.firstElementChild.textContent;
    assert.equal(chipKey, '9', 'the chip prints the raise key it actually routes');
    const chipLive = doc.getElementById('sf-prompt-deck-live').textContent;
    assert.match(chipLive, /DISABLED FREIGHTER waiting, press 9 to raise/,
      'the chip announces its own raise key');
    assert.doesNotMatch(chipLive, /6 RESCUE|0 BLACK BOX|8 STRIP/,
      "the chip must not read the toll card's answer keys as its own");
    assert.doesNotMatch(chipLive, /Choices:/);

    doc.dispatch('keydown', { key: '9', code: 'Digit9' });
    assert.deepEqual(chosen, [], 'the announced key raises the chip and answers nothing');
    assert.equal(deck.raisedId, 'recovery');
    assert.equal(deck.el.children[0].dataset.deckId, 'recovery', 'the chip is now the full card');
    assert.match(doc.getElementById('sf-prompt-deck-live').textContent, /6 RESCUE, 8 STRIP, 0 BLACK BOX/,
      'a raised card announces its choices with the keys it now prints, cancel last');

    // The toll card is now the chip; re-offered by its producer, it must announce its own raise
    // key and forget the full-card keys it printed before the demotion.
    bus.emit('pirateParley:demand', demand);
    const tollChip = deck.el.children[1];
    assert.equal(tollChip.dataset.deckId, 'pirateParley');
    assert.ok(tollChip.classList.contains('sf-prompt-chip'));
    assert.equal(tollChip.firstElementChild.textContent, '9');
    const tollChipLive = doc.getElementById('sf-prompt-deck-live').textContent;
    assert.match(tollChipLive, /press 9 to raise/);
    assert.doesNotMatch(tollChipLive, /6 RESCUE|0 BLACK BOX|8 STRIP/,
      'a card demoted to a chip forgets its old full-card keys');

    // CONTROLLER-1: on a pad a chip prints no key, so the announcement must not name one.
    setPromptDevice('gamepad');
    bus.emit('pirateParley:demand', demand);
    assert.equal(deck.el.children[1].firstElementChild.hidden, true);
    const padChipLive = doc.getElementById('sf-prompt-deck-live').textContent;
    assert.equal(padChipLive, 'JETTISON 3 METALS waiting.');
    assert.doesNotMatch(padChipLive, /press|to raise/, 'a pad chip announcement names no key');
  } finally {
    setPromptDevice('kbm');
    recovery.destroy();
    parley.destroy();
    deck.destroy();
    globalThis.document = previousDocument;
  }
});

// ── TIDY-3F: paging starts only past five keys, re-offers keep place, and the pad / buttons /
//    blocked rows always match what is drawn. All cases drive the real deck through its public
//    offerDecision / updateDecision / routeDigit / gamepadCapture routes (no hand-set fields). ──

const deckChoiceButtons = (deck) => {
  const buttons = [];
  const visit = (node) => {
    if (node.classList?.contains('sf-prompt__choice')) buttons.push(node);
    for (const child of node.children || []) visit(child);
  };
  visit(deck.el);
  return buttons;
};

const deckChoiceKeys = (deck) => deckChoiceButtons(deck)
  .filter((btn) => btn.dataset?.choiceId)
  .map((btn) => [btn.dataset.choiceId, btn.firstElementChild.textContent]);

const deckMoreButton = (deck) => deckChoiceButtons(deck)
  .find((btn) => btn.classList.contains('sf-prompt__choice--more'));

test('touch decisions drop the key column and restore it when the keyboard returns', () => {
  const deck = createPromptDeck({ document: promptDeckDocument(844, 390), state: { mode: 'flight', simTime: 10, ui: {} } });
  try {
    setPromptDevice('touch');
    deck.offerDecision({ id: 'tow', headline: 'Cargo', choices: [{ id: 'take', label: 'Take' }], onChoose() {} });
    deck.tick();
    const [button] = deckChoiceButtons(deck);
    assert.equal(button.firstElementChild.textContent, '');
    assert.ok(button.parentNode.classList.contains('is-touch'));
    setPromptDevice('kbm');
    deck.tick();
    assert.equal(button.firstElementChild.textContent, '6');
    assert.ok(!button.parentNode.classList.contains('is-touch'));
  } finally {
    setPromptDevice('kbm');
    deck.destroy();
  }
});

test('TIDY-3F rule 1: five plain choices keep keys 6-9 and 0 unpaged; cancel on 0 pages above four', () => {
  const doc = promptDeckDocument(1500, 900);
  const state = { mode: 'flight', simTime: 10, ui: {} };
  const deck = createPromptDeck({ document: doc, state });
  const chosen = [];
  try {
    const choices = [
      { id: 'scrap', label: 'Deliver scrap' },
      { id: 'supply', label: 'Recover supply' },
      { id: 'defend', label: 'Cover unload' },
      { id: 'fuel', label: 'Refuel' },
      { id: 'leave', label: 'Leave' },
    ];
    deck.offerDecision({
      id: 'berth', headline: 'Breakwater Spur — co-op berth', choices,
      onChoose: (choiceId, source) => chosen.push({ choiceId, source }),
    });
    assert.deepEqual(deckChoiceKeys(deck), [
      ['scrap', '6'], ['supply', '7'], ['defend', '8'], ['fuel', '9'], ['leave', '0'],
    ], 'TIDY-3F rule 1: five answerable choices with no cancel choice use 6, 7, 8, 9, 0 unpaged');
    assert.equal(deckMoreButton(deck), undefined, 'no MORE row when every choice fits the five keys');
    doc.dispatch('keydown', { key: '9', code: 'Digit9' });
    doc.dispatch('keydown', { key: '0', code: 'Digit0' });
    assert.deepEqual(chosen, [
      { choiceId: 'fuel', source: 'keyboard' },
      { choiceId: 'leave', source: 'keyboard' },
    ], 'TIDY-3F rule 1: key 9 answers the fourth choice (not MORE) and key 0 answers the fifth');
    assert.deepEqual(routeDigit([{ id: 'berth', headline: '', choices }], 'berth', '9'),
      { type: 'choose', id: 'berth', choiceId: 'fuel' },
      'TIDY-3F rule 1: routeDigit agrees that key 9 chooses on the unpaged five-choice card');

    deck.clearAll();
    const withCancel = [
      { id: 'a', label: 'A' }, { id: 'b', label: 'B' },
      { id: 'c', label: 'C' }, { id: 'd', label: 'D' },
      { id: 'no', label: 'Cancel', cancel: true },
    ];
    deck.offerDecision({
      id: 'four-cancel', headline: 'Four plus cancel', choices: withCancel,
      onChoose: (choiceId, source) => chosen.push({ choiceId, source }),
    });
    assert.deepEqual(deckChoiceKeys(deck), [
      ['a', '6'], ['b', '7'], ['c', '8'], ['d', '9'], ['no', '0'],
    ], 'TIDY-3F rule 1: four non-cancel choices plus cancel stay unpaged with cancel on 0');
    assert.equal(deckMoreButton(deck), undefined);

    deck.clearAll();
    const fiveAndCancel = [
      { id: 'a', label: 'A' }, { id: 'b', label: 'B' }, { id: 'c', label: 'C' },
      { id: 'd', label: 'D' }, { id: 'e', label: 'E' },
      { id: 'no', label: 'Cancel', cancel: true },
    ];
    deck.offerDecision({
      id: 'five-cancel', headline: 'Five plus cancel', choices: fiveAndCancel,
      onChoose: (choiceId, source) => chosen.push({ choiceId, source }),
    });
    assert.deepEqual(deckChoiceKeys(deck), [
      ['a', '6'], ['b', '7'], ['c', '8'], ['no', '0'],
    ], 'TIDY-3F rule 1: paging starts above four non-cancel choices when a cancel row owns 0');
    assert.equal(deckMoreButton(deck).firstElementChild.textContent, '9', '9 becomes MORE on the paged card');
    assert.deepEqual(routeDigit([{ id: 'five-cancel', choices: fiveAndCancel }], 'five-cancel', '9'),
      { type: 'page', id: 'five-cancel' },
      'TIDY-3F rule 1: routeDigit pages on 9 once the card overflows the five keys');
  } finally { deck.destroy(); }
});

test('TIDY-3F rule 2 and 3: a same-id pad re-offer keeps page and highlight, accept fires that row', () => {
  const doc = promptDeckDocument(1500, 900);
  const state = { mode: 'flight', simTime: 10, ui: {} };
  const deck = createPromptDeck({ document: doc, state });
  const chosen = [];
  const choiceButtons = () => deckChoiceButtons(deck).filter((btn) => btn.dataset?.choiceId);
  const keys = () => Object.fromEntries(choiceButtons()
    .map((btn) => [btn.dataset.choiceId, btn.firstElementChild.textContent]));
  const highlighted = () => choiceButtons()
    .find((btn) => btn.classList.contains('is-highlight'))?.dataset.choiceId;
  const benchOptions = () => [
    { id: 'edit', label: 'Build · six parts' },
    { id: 'couple', label: 'Couple ship' },
    { id: 'release', label: 'Release tow' },
    { id: 'power', label: 'Enable movers' },
    { id: 'care', label: 'Repair · undo · name' },
    { id: 'rigs', label: 'Choose machine' },
    { id: 'jobs', label: 'Outside jobs' },
    { id: 'close', label: 'Take a test pull', cancel: true },
  ];
  const offer = (revision, options, detail = 'Mass unladen') => deck.offerDecision({
    id: 'bench', headline: 'Little Mule · 6 real parts', detail, choices: options,
    onChoose: (choiceId, source) => chosen.push({ choiceId, source }),
  });
  setPromptDevice('gamepad');
  try {
    offer(1, benchOptions());
    deck.gamepadNav('down');
    deck.gamepadNav('down');
    deck.gamepadNav('down');
    assert.deepEqual(keys(), { power: 'A', care: '', rigs: '', close: 'B' },
      'pad nav to the fourth answerable choice flips the card to page 2');
    assert.equal(highlighted(), 'power', 'the page-2 row owns the highlight');
    offer(2, benchOptions(), 'Mass 18 t · stock 7');
    assert.deepEqual(keys(), { power: 'A', care: '', rigs: '', close: 'B' },
      'TIDY-3F rule 2: a same-id re-offer keeps the player on page 2');
    assert.equal(highlighted(), 'power',
      'TIDY-3F rule 2: a same-id re-offer keeps the highlighted choice by id');
    assert.equal(deck.gamepadCapture({ accept: { pressed: true } }), true);
    assert.deepEqual(chosen.at(-1), { choiceId: 'power', source: 'gamepad' },
      'TIDY-3F rule 2: accept after the re-offer fires the kept highlighted row');

    // Same-id re-offer shrinks the card while the player is on its last page: the page clamps to
    // the new last page and the vanished highlight lands on a drawn, answerable row.
    doc.dispatch('keydown', { key: '9', code: 'Digit9' });
    assert.equal(keys().jobs, 'A', 'keyboard MORE reaches page 3 and the pad prints A on its first row');
    offer(3, benchOptions().slice(0, 5).concat({ id: 'close', label: 'Take a test pull', cancel: true }), 'shorter');
    assert.deepEqual(keys(), { power: 'A', care: '', close: 'B' },
      'TIDY-3F rule 2: the page clamps to the last page when a re-offer shrinks the card');
    assert.equal(highlighted(), 'power',
      'TIDY-3F rule 3: a vanished highlight lands on the shown page first drawn row');
  } finally {
    setPromptDevice('kbm');
    deck.destroy();
  }
});

test('TIDY-3F rule 3: press 9 then pad accept fires the first drawn row of the shown page', () => {
  const doc = promptDeckDocument(1500, 900);
  const state = { mode: 'flight', simTime: 10, ui: {} };
  const deck = createPromptDeck({ document: doc, state });
  const chosen = [];
  const options = [
    { id: 'edit', label: 'Build · six parts' },
    { id: 'couple', label: 'Couple ship' },
    { id: 'release', label: 'Release tow' },
    { id: 'power', label: 'Enable movers' },
    { id: 'care', label: 'Repair · undo · name' },
    { id: 'rigs', label: 'Choose machine' },
    { id: 'jobs', label: 'Outside jobs' },
    { id: 'close', label: 'Take a test pull', cancel: true },
  ];
  setPromptDevice('gamepad');
  try {
    deck.offerDecision({
      id: 'bench', headline: 'Little Mule · 6 real parts', choices: options,
      onChoose: (choiceId, source) => chosen.push({ choiceId, source }),
    });
    doc.dispatch('keydown', { key: '9', code: 'Digit9' });
    assert.deepEqual(Object.fromEntries(deckChoiceButtons(deck)
      .filter((btn) => btn.dataset?.choiceId)
      .map((btn) => [btn.dataset.choiceId, btn.firstElementChild.textContent])),
    { power: 'A', care: '', rigs: '', close: 'B' },
    '9 turns to page 2 and A prints on Enable movers (the first drawn row), not page 1');
    assert.equal(deck.gamepadCapture({ accept: { pressed: true } }), true);
    assert.deepEqual(chosen.at(-1), { choiceId: 'power', source: 'gamepad' },
      'TIDY-3F rule 3: pad accept with no prior highlight fires the shown page first row, never usable[0] from page 1');
  } finally {
    setPromptDevice('kbm');
    deck.destroy();
  }
});

test('TIDY-3F rule 4: updateDecision enabling a row draws its button and key, and a row moving off loses both', () => {
  const doc = promptDeckDocument(1500, 900);
  const state = { mode: 'flight', simTime: 10, ui: {} };
  const deck = createPromptDeck({ document: doc, state });
  const chosen = [];
  const choices = (claimDisabled) => [
    { id: 'claim', label: 'Claim lot', disabled: claimDisabled, reason: claimDisabled ? 'Not enough credits' : undefined },
    { id: 'a', label: 'Inspect engine' },
    { id: 'b', label: 'Inspect relay' },
    { id: 'c', label: 'Inspect cradle' },
    { id: 'd', label: 'Inspect hull' },
    { id: 'e', label: 'Inspect drive' },
    { id: 'leave', label: 'Leave open', cancel: true },
  ];
  try {
    deck.offerDecision({
      id: 'yard', headline: 'LARK · work ticket', detail: 'Condition 80% intact', choices: choices(true),
      onChoose: (choiceId, source) => chosen.push({ choiceId, source }),
    });
    assert.deepEqual(deckChoiceKeys(deck), [
      ['claim', ''], ['a', '6'], ['b', '7'], ['c', '8'], ['leave', '0'],
    ], 'TIDY-3F rule 5: the disabled row is drawn greyed on page 1 without a key');
    assert.equal(deck.updateDecision('yard', { detail: 'Condition 79% intact', choices: choices(false) }), true);
    assert.deepEqual(deckChoiceKeys(deck), [
      ['claim', '6'], ['a', '7'], ['b', '8'], ['leave', '0'],
    ], 'TIDY-3F rule 4: updateDecision enabling a row on a card that stays paged draws its button with a key');
    assert.equal(deckChoiceButtons(deck).some((btn) => btn.dataset?.choiceId === 'c'), false,
      'TIDY-3F rule 4: Inspect cradle moved off page 1 and lost its button');
    doc.dispatch('keydown', { key: '6', code: 'Digit6' });
    assert.deepEqual(chosen.at(-1), { choiceId: 'claim', source: 'keyboard' },
      'TIDY-3F rule 4: the newly drawn button key fires the enabled row');
    doc.dispatch('keydown', { key: '9', code: 'Digit9' });
    assert.deepEqual(deckChoiceKeys(deck), [
      ['c', '6'], ['d', '7'], ['e', '8'], ['leave', '0'],
    ], 'TIDY-3F rule 4: the row that moved off page 1 is drawn with its key on page 2');
  } finally { deck.destroy(); }
});

test('TIDY-3F rule 5: blocked rows stay visible greyed without a key on their assigned page', () => {
  const doc = promptDeckDocument(1500, 900);
  const state = { mode: 'flight', simTime: 10, ui: {} };
  const deck = createPromptDeck({ document: doc, state });
  const choices = [
    { id: 'top', label: 'Blocked first', disabled: true, reason: 'No power' },
    { id: 'a', label: 'A' },
    { id: 'b', label: 'B' },
    { id: 'c', label: 'C' },
    { id: 'd', label: 'D' },
    { id: 'bottom', label: 'Blocked second', disabled: true, title: 'Needs a free clamp' },
    { id: 'e', label: 'E' },
    { id: 'leave', label: 'Leave', cancel: true },
  ];
  const button = (id) => deckChoiceButtons(deck).find((btn) => btn.dataset?.choiceId === id);
  try {
    deck.offerDecision({ id: 'yard', headline: 'LARK · work ticket', choices });
    assert.deepEqual(deckChoiceKeys(deck), [
      ['top', ''], ['a', '6'], ['b', '7'], ['c', '8'], ['leave', '0'],
    ], 'TIDY-3F rule 5: a blocked row with no answerable choice before it stays on page 1 greyed with no key');
    assert.equal(button('top').disabled, true, 'the blocked row is a disabled button');
    assert.equal(button('top').title, 'No power', 'the blocked row keeps its reason tooltip');
    assert.match(button('top').getAttribute('aria-label'), /Unavailable/);
    assert.equal(button('bottom'), undefined, 'a blocked row after page 1 answerable choices belongs to page 2');
    doc.dispatch('keydown', { key: '9', code: 'Digit9' });
    assert.deepEqual(deckChoiceKeys(deck), [
      ['d', '6'], ['bottom', ''], ['e', '7'], ['leave', '0'],
    ], 'TIDY-3F rule 5: the blocked row sits in authored order on the page of the answerable choice before it');
    assert.equal(button('bottom').disabled, true, 'page 2 blocked row is drawn greyed');
    assert.equal(button('bottom').title, 'Needs a free clamp', 'title maps to the reason tooltip');
  } finally { deck.destroy(); }
});

// ── TIDY-3G: the pad's A glyph sits on the highlighted row, keyboard/mouse paging lights no ring,
//    and the exit choice is drawn last. All through the real deck (offerDecision / gamepadNav /
//    gamepadCapture / routeDigit / keydown), no hand-set fields. ──

test('TIDY-3G rule 1: a pad nav move keeps A and the ring on the highlighted row, and accept fires it', () => {
  const doc = promptDeckDocument(1500, 900);
  const state = { mode: 'flight', simTime: 10, ui: {} };
  const deck = createPromptDeck({ document: doc, state });
  const chosen = [];
  const choiceButtons = () => deckChoiceButtons(deck).filter((btn) => btn.dataset?.choiceId);
  const keyOf = (id) => choiceButtons().find((btn) => btn.dataset.choiceId === id)?.firstElementChild.textContent;
  const ringOf = () => choiceButtons().find((btn) => btn.classList.contains('is-highlight'))?.dataset.choiceId;
  const liveText = () => doc.getElementById('sf-prompt-deck-live').textContent;
  setPromptDevice('gamepad');
  try {
    deck.offerDecision({
      id: 'toll', headline: 'Toll', choices: [
        { id: 'pay', label: 'Pay' }, { id: 'run', label: 'Run' },
        { id: 'back', label: 'Back off', cancel: true },
      ],
      onChoose: (choiceId, source) => chosen.push({ choiceId, source }),
    });
    assert.equal(keyOf('pay'), 'A', 'before any move A sits on the first drawn row');
    assert.equal(ringOf(), undefined, 'no ring before the first nav move');
    deck.gamepadNav('down');
    assert.equal(ringOf(), 'run', 'the ring sits on row 2 after one d-pad move');
    assert.equal(keyOf('run'), 'A', 'TIDY-3G rule 1: A is printed on the highlighted row 2');
    assert.equal(keyOf('pay'), '', 'A left row 1 with the ring');
    assert.match(liveText(), /A Run, B Back off/,
      'TIDY-3G rule 1: the live region names A on the highlighted row on every move');
    assert.equal(deck.gamepadCapture({ accept: { pressed: true } }), true);
    assert.deepEqual(chosen.at(-1), { choiceId: 'run', source: 'gamepad' },
      'TIDY-3G rule 1: accept fires the highlighted row 2');

    // Paged card: A follows the cursor across a page flip as well.
    deck.clearAll();
    deck.offerDecision({
      id: 'bench', headline: 'Bench', choices: [
        { id: 'a', label: 'A' }, { id: 'b', label: 'B' }, { id: 'c', label: 'C' },
        { id: 'd', label: 'D' }, { id: 'e', label: 'E' }, { id: 'close', label: 'Close', cancel: true },
      ],
      onChoose: (choiceId, source) => chosen.push({ choiceId, source }),
    });
    deck.gamepadNav('down');
    assert.equal(ringOf(), 'b');
    assert.equal(keyOf('b'), 'A', 'TIDY-3G rule 1: paged card prints A on the highlighted row 2');
    deck.gamepadNav('down');
    deck.gamepadNav('down');
    assert.equal(ringOf(), 'd', 'nav past page 1 flips to page 2');
    assert.equal(keyOf('d'), 'A', 'TIDY-3G rule 1: A prints on the page-2 highlighted row');
    assert.match(liveText(), /A D, E, MORE · page 2 of 2, B Close/);
  } finally {
    setPromptDevice('kbm');
    deck.destroy();
  }
});

test('TIDY-3G rule 2: mouse and keyboard paging leaves the pad ring off, and capture still seats it', () => {
  const doc = promptDeckDocument(1500, 900);
  const state = { mode: 'flight', simTime: 10, ui: {} };
  const deck = createPromptDeck({ document: doc, state });
  const chosen = [];
  const options = [
    { id: 'a', label: 'A' }, { id: 'b', label: 'B' }, { id: 'c', label: 'C' },
    { id: 'd', label: 'D' }, { id: 'e', label: 'E' }, { id: 'f', label: 'F' },
    { id: 'close', label: 'Close', cancel: true },
  ];
  const choiceButtons = () => deckChoiceButtons(deck).filter((btn) => btn.dataset?.choiceId);
  const ringed = () => choiceButtons().filter((btn) => btn.classList.contains('is-highlight'))
    .map((btn) => btn.dataset.choiceId);
  const keyOf = (id) => choiceButtons().find((btn) => btn.dataset.choiceId === id)?.firstElementChild.textContent;
  setPromptDevice('kbm');
  try {
    const offer = () => deck.offerDecision({
      id: 'bench', headline: 'Bench', choices: options,
      onChoose: (choiceId, source) => chosen.push({ choiceId, source }),
    });
    offer();
    doc.dispatch('keydown', { key: '9', code: 'Digit9' });
    assert.equal(keyOf('d'), '6', 'keyboard MORE turns to page 2');
    assert.deepEqual(ringed(), [], 'TIDY-3G rule 2: keyboard paging leaves the highlight null — no pad ring');
    assert.deepEqual(keyOf('a'), undefined, 'page 1 rows left the glass');

    deck.clearAll();
    offer();
    deckMoreButton(deck).click();
    assert.equal(keyOf('d'), '6', 'clicking MORE turns to page 2');
    assert.deepEqual(ringed(), [], 'TIDY-3G rule 2: mouse paging leaves the highlight null — no pad ring');
    assert.equal(deck.gamepadCapture({ accept: { pressed: true } }), true);
    assert.deepEqual(chosen.at(-1), { choiceId: 'd', source: 'gamepad' },
      'TIDY-3F rule 3 holds: capture re-seats a null highlight on the shown page first row before firing');

    // On a pad, paging does move the cursor to the new page's first row.
    deck.clearAll();
    setPromptDevice('gamepad');
    offer();
    doc.dispatch('keydown', { key: '9', code: 'Digit9' });
    assert.deepEqual(ringed(), ['d'], 'TIDY-3G rule 2: on a pad page 9 seats the highlight on page 2 row 1');
    assert.equal(keyOf('d'), 'A');
  } finally {
    setPromptDevice('kbm');
    deck.destroy();
  }
});

test('TIDY-3G rule 3: a cancel choice authored first is drawn last on every page, keys unchanged', () => {
  const doc = promptDeckDocument(1500, 900);
  const state = { mode: 'flight', simTime: 10, ui: {} };
  const deck = createPromptDeck({ document: doc, state });
  const rows = () => deckChoiceButtons(deck).map((btn) => [
    btn.dataset.choiceId || 'more', btn.firstElementChild.textContent, btn.lastElementChild.textContent,
  ]);
  const liveText = () => doc.getElementById('sf-prompt-deck-live').textContent;
  try {
    deck.offerDecision({
      id: 'recovery', headline: 'Wreck', choices: [
        { id: 'blackbox', label: 'BLACK BOX', cancel: true },
        { id: 'strip', label: 'STRIP' },
      ],
    });
    assert.deepEqual(rows(), [
      ['strip', '7', 'STRIP'], ['blackbox', '0', 'BLACK BOX'],
    ], 'TIDY-3G rule 3: an unpaged cancel choice authored first is drawn last; STRIP keeps key 7');
    assert.match(liveText(), /7 STRIP, 0 BLACK BOX/, 'the announcement reads the drawn order');

    deck.clearAll();
    deck.offerDecision({
      id: 'bench', headline: 'Bench', choices: [
        { id: 'close', label: 'Close', cancel: true },
        { id: 'a', label: 'A' }, { id: 'b', label: 'B' }, { id: 'c', label: 'C' },
        { id: 'd', label: 'D' }, { id: 'e', label: 'E' },
      ],
    });
    assert.deepEqual(rows(), [
      ['a', '6', 'A'], ['b', '7', 'B'], ['c', '8', 'C'], ['more', '9', 'MORE'], ['close', '0', 'Close'],
    ], 'TIDY-3G rule 3: page 1 reads top-down 6, 7, 8, 9 MORE, 0 with cancel last');
    doc.dispatch('keydown', { key: '9', code: 'Digit9' });
    assert.deepEqual(rows(), [
      ['d', '6', 'D'], ['e', '7', 'E'], ['more', '9', 'MORE'], ['close', '0', 'Close'],
    ], 'TIDY-3G rule 3: page 2 keeps cancel last after MORE');
    assert.match(liveText(), /6 D, 7 E, 9 MORE · page 2 of 2, 0 Close/);
    assert.deepEqual(routeDigit([{
      id: 'bench', choices: [
        { id: 'close', cancel: true }, { id: 'a' }, { id: 'b' }, { id: 'c' },
        { id: 'd' }, { id: 'e' },
      ],
    }], 'bench', '0'), { type: 'choose', id: 'bench', choiceId: 'close' },
    'TIDY-3G rule 3: the cancel choice still answers key 0');
  } finally { deck.destroy(); }
});
