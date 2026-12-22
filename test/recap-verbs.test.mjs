// FX-R-RECAP-VERBS: the run recap names the three actions that made the mess.
// Chains are read from the compact causality record and the stunt records — never
// inferred from cause strings. Verbs use Rope/Pull/Shove tool names, never "Line".
// The kill feed obeys one voice at HERO grade only: a pri-1 narrator line never
// suppresses its rows; a first-beat/relay hero beat (live priority >= BASE+3) does.
import test from 'node:test';
import assert from 'node:assert/strict';

import { compactKillCausality } from '../src/combat/killCausality.js';
import { stuntRelay, createStuntDetector } from '../src/combat/stuntRecognition.js';
import {
  EVIDENCE_REVISION, bindStuntEvidence, unbindStuntEvidence, observeConstraint,
  observeRelease, observeAppliedImpulse, observeContact, closeFieldIntervals,
  evidenceForConsequenceLive, bodyLife,
} from '../src/combat/stuntEvidence.js';
import {
  resolveKillCauseLabel, formatKillFeedEntry, createKillFeed,
} from '../src/ui/killFeed.js';
import {
  bindCalloutVoice, unbindCalloutVoice, resetCalloutVoice, claimCalloutVoice,
} from '../src/ui/calloutVoice.js';
import { createStuntCallout, calloutTextFor } from '../src/ui/stuntCallout.js';
import { makeCalloutMount } from './helpers/calloutSeam.mjs';

const PLAYER = 1;

// A thrown body: the receipt's impact link proves the pilot's Rope set it flying.
function thrownPayload(over = {}) {
  return {
    id: 7, type: 'ship', killerId: null, tick: 150,
    presentation: {
      cause: 'terrain_collision', surface: 'terrain', playerCaused: false,
      impactLink: { actorId: PLAYER, tag: 'massline_throw', appliedTick: 100, holdUntilTick: null },
    },
    ...over,
  };
}

test('compact causality carries the verified throw kind only; a gun kill carries none', () => {
  const compact = compactKillCausality(thrownPayload(), PLAYER);
  assert.equal(compact.throwKind, 'rope', 'the verified link names the Rope');
  // No impactLink copy rides the compact record: readers that need the link call
  // impactLinkFromPresentation on the live receipt instead.
  assert.equal(Object.hasOwn(compact, 'impactLink'), false);

  // The same gun fired into a wall: no link on the receipt, so no throw verb is
  // ever inferred — the compact record stays silent.
  const gun = compactKillCausality({
    id: 7, type: 'ship', killerId: PLAYER, tick: 150, cause: 'kinetic',
    presentation: { cause: 'terrain_collision', surface: 'terrain', playerCaused: true },
  }, PLAYER);
  assert.equal(gun.throwKind, null);
  assert.equal(Object.hasOwn(gun, 'impactLink'), false);

  // A stale link (applied past the provenance window, no hold) is omitted, not claimed.
  const stale = compactKillCausality(thrownPayload({
    tick: 300,
    presentation: {
      cause: 'terrain_collision', surface: 'terrain', playerCaused: false,
      impactLink: { actorId: PLAYER, tag: 'massline_throw', appliedTick: 10, holdUntilTick: null },
    },
  }), PLAYER);
  assert.equal(stale.throwKind, null, 'a lapsed throw window earns no verb');
});

test('the kill feed reads its Rope verdict from the compact record', () => {
  assert.equal(resolveKillCauseLabel(thrownPayload(), PLAYER), 'Rope');
  // Same wall, no verified throw: the feed says wall crush, never Rope.
  assert.equal(resolveKillCauseLabel({
    id: 7, killerId: PLAYER, tick: 150, cause: 'terrain_collision',
    presentation: { cause: 'terrain_collision', surface: 'terrain' },
  }, PLAYER), 'Wall crush');
  // No pilot context: no throw verdict can be read at all.
  assert.equal(resolveKillCauseLabel(thrownPayload()), 'Wall crush');
});

// The detector's own trick shape: causeChain entries carry kind/entityId/sourceId/
// targetId/tick (stuntRecognition maps journal nodes into exactly this).
function trickWithChain(chain, over = {}) {
  return {
    actorId: PLAYER, targetId: 7, secondaryIds: [5], episodeId: 'ep:recap',
    tick: 200, consequence: { killed: true }, metrics: { projectileOnly: false },
    causeChain: chain, name: 'Bolas', trickId: 'bolas', ...over,
  };
}

test('relay composes Roped. Released. Crushed. from the recorded chain, repeats collapsed', () => {
  const chain = [
    { kind: 'constraint', entityId: 5, tick: 110 },
    { kind: 'constraint', entityId: 5, tick: 115 },
    { kind: 'weapon_hit', entityId: 5, tick: 112 },
    { kind: 'release', entityId: 5, reason: 'tether_cut', tick: 120 },
    { kind: 'contact', sourceId: 5, targetId: 6, tick: 150 },
    { kind: 'contact', sourceId: 6, targetId: 7, tick: 180 },
  ];
  const relay = stuntRelay(trickWithChain(chain));
  assert.equal(relay.line, 'Roped. Released. Crushed.');
});

test('relay verbs use the Pull tool name for a well exit, never the old Line word', () => {
  const chain = [
    { kind: 'field_exit', entityId: 5, tick: 110, fieldOwnerId: PLAYER },
    { kind: 'contact', sourceId: 5, targetId: 6, tick: 150 },
    { kind: 'contact', sourceId: 6, targetId: 7, tick: 180 },
  ];
  const relay = stuntRelay(trickWithChain(chain));
  assert.equal(relay.line, 'Pulled. Crushed.');
  assert.ok(!/\bLine\b/.test(relay.line) && !relay.line.includes('Slung'));
});

test('relay never claims the pilot pulled a body through someone else\'s field', () => {
  // The field's energy is never player impulse: only the pilot's OWN well earns
  // "Pulled". Any other owner (or none recorded) keeps the neutral "Slung".
  for (const fieldOwnerId of [99, null, undefined]) {
    const chain = [
      { kind: 'field_exit', entityId: 5, tick: 110, fieldOwnerId },
      { kind: 'contact', sourceId: 5, targetId: 6, tick: 150 },
      { kind: 'contact', sourceId: 6, targetId: 7, tick: 180 },
    ];
    const relay = stuntRelay(trickWithChain(chain));
    assert.equal(relay.line, 'Slung. Crushed.', `owner ${fieldOwnerId} stays neutral`);
  }
});

test('only the verified chain gets verbs: a plain gun chain earns none', () => {
  const gunChain = [
    { kind: 'weapon_hit', entityId: 5, tick: 110 },
    { kind: 'contact', sourceId: 5, targetId: 7, tick: 180 },
  ];
  assert.equal(stuntRelay(trickWithChain(gunChain, { metrics: { projectileOnly: true } })), null);
  // A chain that never walks back to the recorded source earns nothing either.
  const broken = [...gunChain, { kind: 'contact', sourceId: 9, targetId: 5, tick: 120 }];
  assert.equal(stuntRelay(trickWithChain(broken)), null);
});

test('the detector path still emits a relay-ready trick (live producer)', () => {
  const root = {
    id: 'root:recap', actorId: PLAYER, sourceId: 5, sourceLife: 'life:1', tick: 100,
    kind: 'weapon_hit', truncated: false, sourceType: 'ship', sourceHostile: true,
    sourceDeathTick: null, sourceName: 'Body', nodes: [
      { kind: 'constraint', entityId: 5, tick: 110 },
      { kind: 'release', entityId: 5, reason: 'tether_cut', tick: 120 },
      { kind: 'contact', sourceId: 5, targetId: 7, tick: 180 },
    ],
    reference: { cruise: 100, mass: 16, hull: 100, radius: 6, length: 12 },
    playerMass: 18, playerLength: 12, sceneReferenceMass: 18,
    before: { x: 0, z: 100 }, after: { x: 100, z: 0 }, dv: { x: 100, z: -100 },
    constraint: { loadedTicks: 30, sweep: 90, attached: true },
    release: { tick: 120, reason: 'tether_cut' },
  };
  const receipt = {
    tick: 200, targetId: 7, targetName: 'Victim', targetHostile: true,
    damageApplied: true, targetKilled: true, hullDamage: 100, targetHullMax: 100,
    helmLossSeconds: 0, surface: 'terrain', otherMass: 16,
    victimLife: { lifeId: 'life:2', threatClass: 'fodder', dead: true },
    stuntEvidence: {
      revision: EVIDENCE_REVISION, root, previousRoot: null,
      path: {
        rootId: 'root:recap', sourceId: 5, targetId: 7, sourceLife: 'life:1',
        targetLife: 'life:2', tick: 200, edges: 1, closingSpeed: 80, usefulDeltaV: 140, momentum: 640,
      },
      contact: {
        aId: 5, bId: 7, aPos: { x: 0, z: 0 }, bPos: { x: 10, z: 0 },
        aRef: { cruise: 100, mass: 16, hull: 100 }, bRef: { cruise: 100, mass: 16, hull: 100 },
        beforeA: { x: 0, z: 100 }, beforeB: { x: 0, z: 0 }, normal: { x: 1, z: 0 },
      },
    },
  };
  const [trick] = createStuntDetector({ playerId: PLAYER })
    .processEvent('combat:collisionConsequence', receipt);
  assert.ok(trick, 'the detector recognised the kill');
  const relay = stuntRelay(trick);
  assert.ok(relay, 'the detector-emitted chain verifies a relay');
  assert.match(relay.line, /Roped\./);
  assert.match(relay.line, /Crushed\.$/);
});

// Live producer chain (sfq-b030 scene shape): rope -> release -> field impulse ->
// closeFieldIntervals -> concussion impulse -> contact -> evidence -> detector.
// The field owner is set on the real field provenance the journal records from.
function detectRelayWithFieldOwner(fieldOwnerId) {
  const ship = (id, name, team, pos) => ({
    id, name, type: 'ship', team, alive: true, pos: { ...pos }, vel: { x: 0, z: 100 },
    mass: 16, radius: 6, hull: 100, hullMax: 100,
    data: { defId: 'ship_kestrel', ai: { huntPlayer: true } },
  });
  const state = { playerId: PLAYER, tick: 0, simTime: 0, entities: new Map(), meta: { seed: 4242 } };
  const player = { ...ship(PLAYER, 'Player', 0, { x: 0, z: 0 }), vel: { x: 0, z: 0 }, mass: 18 };
  const hostile = ship(5, 'Pirate Alpha', 1, { x: 20, z: 0 });
  const target = ship(7, 'Pirate Beta', 1, { x: 105, z: 105 });
  target.vel = { x: 0, z: 0 };
  state.entities.set(PLAYER, player).set(5, hostile).set(7, target);
  bindStuntEvidence(state);
  try {
    const attachment = {
      id: 'tether:recap-field', ownerId: PLAYER, defId: 'tether_standard',
      owner: { entity: player }, target: { entity: hostile }, springState: { lastTension: 60 },
    };
    for (let t = 1; t <= 20; t++) {
      state.tick = t; state.simTime = t / 60;
      const angle = (t / 20) * (Math.PI / 2);
      hostile.pos = { x: 20 * Math.cos(angle), z: 20 * Math.sin(angle) };
      observeConstraint(attachment, { x: 0, z: 100 }, { x: 10, z: 100 }, t, state);
    }
    observeRelease('tether:recap-field', 20, 'tether_cut', state);
    state.tick = 25;
    hostile.pos = { x: 80, z: 50 };
    const wellField = { id: 'field:well:recap', ownerId: fieldOwnerId, x: 100, z: 50, radius: 40 };
    observeAppliedImpulse(hostile, { x: 0, z: 100 }, { x: 70, z: 70 },
      { actorId: fieldOwnerId, field: wellField }, 25, 'field', state);
    state.tick = 30;
    closeFieldIntervals(state, 30);
    state.tick = 45;
    hostile.pos = { x: 50, z: 80 };
    observeAppliedImpulse(hostile, { x: 70, z: 70 }, { x: 150, z: -40 },
      { actorId: PLAYER, weaponId: 'wpn_concussion_cannon_m' }, 45, 'impulse', state);
    state.tick = 55;
    hostile.pos = { x: 195, z: -40 };
    target.pos = { x: 200, z: -40 };
    observeContact(hostile, target, {
      beforeA: { x: 150, z: -40 }, beforeB: { x: 0, z: 0 }, normal: { x: 1, z: 0 },
      preSolveClosingSpeed: 150, positionA: { ...hostile.pos }, positionB: { ...target.pos },
    }, state);
    const evidence = evidenceForConsequenceLive(
      { tick: 55, targetId: target.id, otherId: hostile.id, surface: 'craft' }, state);
    assert.ok(evidence, 'evidence must be found for the lethal contact');
    const receipt = {
      tick: 55, targetId: target.id, targetName: target.name, targetHostile: true,
      damageApplied: true, targetKilled: true, hullDamage: 100, targetHullMax: 100,
      helmLossSeconds: 0, surface: 'craft', otherMass: 16,
      victimLife: { lifeId: bodyLife(target, state).id, threatClass: 'fodder', dead: true },
      stuntEvidence: evidence,
    };
    const [trick] = createStuntDetector({ playerId: PLAYER })
      .processEvent('combat:collisionConsequence', receipt);
    assert.ok(trick, 'the detector recognised the kill');
    return trick;
  } finally {
    unbindStuntEvidence(state);
  }
}

test('live detector: the pilot\'s own well earns "Pulled" through the real producer chain', () => {
  const trick = detectRelayWithFieldOwner(PLAYER);
  const exit = trick.causeChain.find((n) => n.kind === 'field_exit');
  assert.ok(exit, 'the journal recorded the field exit');
  assert.equal(exit.fieldOwnerId, PLAYER, 'the producer recorded the field owner');
  const relay = stuntRelay(trick);
  assert.ok(relay, 'the detector-emitted chain verifies a relay');
  assert.match(relay.line, /Pulled\./);
});

test('live detector: a foreign field stays neutral — "Slung", never "Pulled"', () => {
  const trick = detectRelayWithFieldOwner(99);
  const exit = trick.causeChain.find((n) => n.kind === 'field_exit');
  assert.ok(exit, 'the journal recorded the field exit');
  assert.equal(exit.fieldOwnerId, 99, 'the producer recorded the foreign owner');
  const relay = stuntRelay(trick);
  assert.ok(relay, 'the detector-emitted chain verifies a relay');
  assert.match(relay.line, /Slung\./);
  assert.doesNotMatch(relay.line, /Pulled/);
});

// Minimal DOM stub — enough for the presenter without a browser (wsa harness shape).
function stubDocument() {
  const nodes = [];
  function makeNode(tag) {
    const node = {
      tagName: tag, children: [], style: {}, dataset: {}, textContent: '',
      className: '', id: '', parentNode: null, isConnected: true,
      classList: {
        _set: new Set(),
        add(...cs) { cs.forEach((c) => this._set.add(c)); },
        remove(...cs) { cs.forEach((c) => this._set.delete(c)); },
        contains(c) { return this._set.has(c); },
      },
      appendChild(child) { child.parentNode = node; node.children.push(child); return child; },
      removeChild(child) { node.children = node.children.filter((c) => c !== child); child.parentNode = null; },
      setAttribute() {},
    };
    nodes.push(node);
    return node;
  }
  const doc = {
    head: makeNode('head'), body: makeNode('body'), documentElement: makeNode('html'),
    createElement: (tag) => makeNode(tag),
    getElementById: (id) => nodes.find((n) => n.id === id) || null,
    defaultView: null,
  };
  doc.body.ownerDocument = doc;
  return doc;
}

test('one voice at hero grade only: a pri-1 narrator claim never suppresses the feed; a live relay emit (pri 3) does', () => {
  const doc = stubDocument();
  const mount = makeCalloutMount({ createStuntCallout, seed: 4242 });
  const { bus, callout } = mount();
  const state = {
    playerId: PLAYER, mode: 'flight', simTime: 10,
    entities: new Map([
      [PLAYER, { id: PLAYER, type: 'ship', pos: { x: 0, z: 0 }, data: {} }],
      [7, { id: 7, type: 'ship', pos: { x: 100, z: 0 }, data: { name: 'Redhand Voss' } }],
    ]),
  };
  bindCalloutVoice({ bus, state });
  resetCalloutVoice();
  try {
    const feed = createKillFeed({ bus, state, root: doc.body });
    const entry = formatKillFeedEntry({ id: 7, killerId: PLAYER, cause: 'kinetic' }, state);
    assert.ok(entry, 'the kill itself earns a row');
    // Pri-1 physics-narrator claim live (the claim stuntCallout's narrator lane makes,
    // refreshed every line): the feed must NOT yield — rows land under narrator chatter.
    assert.equal(claimCalloutVoice('stunt:physics-narrator', 1, 60000), true);
    assert.ok(feed.push(entry), 'a pri-1 claim does not suppress the feed');
    assert.equal(feed.el.children.length, 1);
    feed.clear();
    assert.equal(feed.el.children.length, 0);
    // Hero beat via the LIVE emit path: a relay trickDetected makes stuntCallout claim
    // pri 3 — that hero grade replaces the chatter, not layered under it.
    bus.emit('stunt:trickDetected', trickWithChain([
      { kind: 'constraint', entityId: 5, tick: 110 },
      { kind: 'release', entityId: 5, reason: 'tether_cut', tick: 120 },
      { kind: 'contact', sourceId: 5, targetId: 7, tick: 180 },
    ], { episodeId: 'ep:hero-feed' }));
    assert.match(calloutTextFor(callout.root), /Bolas/, 'the relay emit reached the centre lane');
    assert.equal(feed.push(entry), null, 'row replaced during the live hero beat');
    assert.equal(feed.el.children.length, 0);
    // Breath after the beat expires: the feed speaks again.
    state.simTime = 1000;
    assert.ok(feed.push(entry), 'row lands once the hero beat expires');
    assert.equal(feed.el.children.length, 1);
    feed.destroy();
  } finally {
    callout.destroy();
    unbindCalloutVoice(); resetCalloutVoice();
  }
});

test('one voice: a relay trick claims the centre; a higher live voice refuses it', () => {
  const mount = makeCalloutMount({ createStuntCallout, seed: 4242 });
  const { bus, callout } = mount();
  const simState = { simTime: 0 };
  bindCalloutVoice({ bus, state: simState });
  resetCalloutVoice();
  try {
    const relayTrick = trickWithChain([
      { kind: 'constraint', entityId: 5, tick: 110 },
      { kind: 'release', entityId: 5, reason: 'tether_cut', tick: 120 },
      { kind: 'contact', sourceId: 5, targetId: 7, tick: 180 },
    ]);
    // A higher voice already holds the centre: the trick line waits its turn.
    assert.equal(claimCalloutVoice('sj:hero', 5, 60000), true);
    bus.emit('stunt:trickDetected', relayTrick);
    assert.doesNotMatch(calloutTextFor(callout.root), /Bolas/, 'refused line stays off the glass');
    // Voice frees: the same relay speaks its verbs and holds the centre against chatter.
    simState.simTime = 100;
    bus.emit('stunt:trickDetected', { ...relayTrick, episodeId: 'ep:recap2' });
    assert.match(calloutTextFor(callout.root), /Bolas/);
    assert.match(calloutTextFor(callout.root), /Roped\. Released\. Crushed\./);
    assert.equal(claimCalloutVoice('sj:chatter', 1, 1000), false, 'kill-feed grade chatter waits');
  } finally {
    callout.destroy();
    unbindCalloutVoice(); resetCalloutVoice();
  }
});
