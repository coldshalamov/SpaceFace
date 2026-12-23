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
  evidenceForConsequenceLive, bodyLife, serializeStuntEvidence, restoreStuntEvidence,
} from '../src/combat/stuntEvidence.js';
import { remapStuntReferences } from '../src/combat/stuntSaveReferences.js';
import { createBus } from '../src/core/eventBus.js';
import { IRON_MAW } from '../src/data/encounters/capital-boss/iron-maw.js';
import {
  resolveKillCauseLabel, formatKillFeedEntry, createKillFeed, killFeedSentence,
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

test('the kill feed names the pilot\'s own ball by its tag, and a wall that breaks a ship is still a wall', () => {
  const kill = (provenance) => ({ id: 7, killerId: PLAYER, tick: 150, provenance: { kind: 'collision', ...provenance },
    presentation: { cause: 'terrain_collision', surface: 'terrain', playerCaused: true } });
  for (const [tag, cause, said] of [
    ['haul_ball', 'Wrecking ball', 'You wrecked the Wasp with the wrecking ball'],
    ['haul_throw', 'Thrown mass', 'You wrecked the Wasp with a thrown mass'],
    [undefined, 'Wall crush', 'You smashed the Wasp into the wall'],
  ]) {
    assert.equal(resolveKillCauseLabel(kill({ tag }), PLAYER), cause);
    assert.equal(killFeedSentence({ victim: 'Wasp', playerCaused: true, cause }), said);
  }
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

test('relay verbs use the Pull tool name for the pilot\'s own well exit, never the old Line word', () => {
  const chain = [
    { kind: 'field_exit', entityId: 5, tick: 110, fieldOwnerId: PLAYER, fieldKind: 'well' },
    { kind: 'contact', sourceId: 5, targetId: 6, tick: 150 },
    { kind: 'contact', sourceId: 6, targetId: 7, tick: 180 },
  ];
  const relay = stuntRelay(trickWithChain(chain));
  assert.equal(relay.line, 'Pulled. Crushed.');
  assert.ok(!/\bLine\b/.test(relay.line) && !relay.line.includes('Slung'));
});

test('relay names the pilot\'s own repulsor exit "Shoved", never "Pulled"', () => {
  const chain = [
    { kind: 'field_exit', entityId: 5, tick: 110, fieldOwnerId: PLAYER, fieldKind: 'repulsor' },
    { kind: 'contact', sourceId: 5, targetId: 6, tick: 150 },
    { kind: 'contact', sourceId: 6, targetId: 7, tick: 180 },
  ];
  const relay = stuntRelay(trickWithChain(chain));
  assert.equal(relay.line, 'Shoved. Crushed.');
});

test('relay never claims the pilot pulled or shoved a body through someone else\'s field', () => {
  // The field's energy is never player impulse: only the pilot's OWN well earns
  // "Pulled" and only their OWN repulsor earns "Shoved". Any other owner, no owner,
  // or an exit whose verified kind was never recorded keeps the neutral "Slung" —
  // an owned exit of unknown kind must not borrow the Pull verb.
  for (const fieldOwnerId of [99, null, undefined]) {
    for (const fieldKind of ['well', 'repulsor']) {
      const chain = [
        { kind: 'field_exit', entityId: 5, tick: 110, fieldOwnerId, fieldKind },
        { kind: 'contact', sourceId: 5, targetId: 6, tick: 150 },
        { kind: 'contact', sourceId: 6, targetId: 7, tick: 180 },
      ];
      const relay = stuntRelay(trickWithChain(chain));
      assert.equal(relay.line, 'Slung. Crushed.', `owner ${fieldOwnerId} ${fieldKind} stays neutral`);
    }
  }
  for (const fieldKind of [null, undefined, 'cone']) {
    const chain = [
      { kind: 'field_exit', entityId: 5, tick: 110, fieldOwnerId: PLAYER, fieldKind },
      { kind: 'contact', sourceId: 5, targetId: 6, tick: 150 },
      { kind: 'contact', sourceId: 6, targetId: 7, tick: 180 },
    ];
    const relay = stuntRelay(trickWithChain(chain));
    assert.equal(relay.line, 'Slung. Crushed.', `owned exit of kind ${fieldKind} stays neutral`);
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
function detectRelayWithFieldOwner(fieldOwnerId, fieldKind = 'well') {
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
    // Producer-shaped provenance: the field row carries its verified kind and the
    // `field_<kind>` tag both production sites stamp.
    const wellField = { id: `field:${fieldKind}:recap`, ownerId: fieldOwnerId, kind: fieldKind, x: 100, z: 50, radius: 40 };
    observeAppliedImpulse(hostile, { x: 0, z: 100 }, { x: 70, z: 70 },
      { actorId: fieldOwnerId, tag: `field_${fieldKind}`, field: wellField }, 25, 'field', state);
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
  assert.equal(exit.fieldKind, 'well', 'the producer recorded the verified field kind');
  const relay = stuntRelay(trick);
  assert.ok(relay, 'the detector-emitted chain verifies a relay');
  assert.match(relay.line, /Pulled\./);
});

test('live detector: the pilot\'s own repulsor earns "Shoved" through the real producer chain, never "Pulled"', () => {
  const trick = detectRelayWithFieldOwner(PLAYER, 'repulsor');
  const exit = trick.causeChain.find((n) => n.kind === 'field_exit');
  assert.ok(exit, 'the journal recorded the field exit');
  assert.equal(exit.fieldOwnerId, PLAYER, 'the producer recorded the field owner');
  assert.equal(exit.fieldKind, 'repulsor', 'the producer recorded the verified repulsor kind');
  const relay = stuntRelay(trick);
  assert.ok(relay, 'the detector-emitted chain verifies a relay');
  assert.match(relay.line, /Shoved\./);
  assert.doesNotMatch(relay.line, /Pulled/);
});

test('live detector: a foreign field stays neutral — "Slung", never "Pulled"', () => {
  for (const fieldKind of ['well', 'repulsor']) {
    const trick = detectRelayWithFieldOwner(99, fieldKind);
    const exit = trick.causeChain.find((n) => n.kind === 'field_exit');
    assert.ok(exit, 'the journal recorded the field exit');
    assert.equal(exit.fieldOwnerId, 99, 'the producer recorded the foreign owner');
    assert.equal(exit.fieldKind, fieldKind, 'the producer recorded the verified field kind');
    const relay = stuntRelay(trick);
    assert.ok(relay, 'the detector-emitted chain verifies a relay');
    assert.match(relay.line, /Slung\./);
    assert.doesNotMatch(relay.line, /Pulled|Shoved/);
  }
});

test('Continue mid-chain: pilot and body ids both reassigned on restore still earn "Pulled"', () => {
  const ship = (id, name, team, pos) => ({
    id, name, type: 'ship', team, alive: true, pos: { ...pos }, vel: { x: 0, z: 100 },
    mass: 16, radius: 6, hull: 100, hullMax: 100,
    data: { defId: 'ship_kestrel', ai: { huntPlayer: true } },
  });
  // Session A: rope -> release -> the pilot's own well impulse. The field interval is
  // still ACTIVE (not yet closed) when the save is taken — exactly the Continue seam.
  const stateA = { playerId: PLAYER, tick: 0, simTime: 0, entities: new Map(), meta: { seed: 4242 } };
  const playerA = { ...ship(PLAYER, 'Player', 0, { x: 0, z: 0 }), vel: { x: 0, z: 0 }, mass: 18 };
  const hostileA = ship(5, 'Pirate Alpha', 1, { x: 20, z: 0 });
  const targetA = ship(7, 'Pirate Beta', 1, { x: 105, z: 105 });
  targetA.vel = { x: 0, z: 0 };
  stateA.entities.set(PLAYER, playerA).set(5, hostileA).set(7, targetA);
  bindStuntEvidence(stateA);
  const raw = (() => {
    const attachment = {
      id: 'tether:continue-field', ownerId: PLAYER, defId: 'tether_standard',
      owner: { entity: playerA }, target: { entity: hostileA }, springState: { lastTension: 60 },
    };
    for (let t = 1; t <= 20; t++) {
      stateA.tick = t; stateA.simTime = t / 60;
      const angle = (t / 20) * (Math.PI / 2);
      hostileA.pos = { x: 20 * Math.cos(angle), z: 20 * Math.sin(angle) };
      observeConstraint(attachment, { x: 0, z: 100 }, { x: 10, z: 100 }, t, stateA);
    }
    observeRelease('tether:continue-field', 20, 'tether_cut', stateA);
    stateA.tick = 25;
    hostileA.pos = { x: 80, z: 50 };
    const wellField = { id: 'field:well:continue', ownerId: PLAYER, kind: 'well', x: 100, z: 50, radius: 40 };
    observeAppliedImpulse(hostileA, { x: 0, z: 100 }, { x: 70, z: 70 },
      { actorId: PLAYER, tag: 'field_well', field: wellField }, 25, 'field', stateA);
    return serializeStuntEvidence(stateA);
  })();
  unbindStuntEvidence(stateA);
  const savedRoot = raw.roots.find(([, r]) => r.fieldActive)?.[1];
  assert.ok(savedRoot?.fieldActive, 'the save carries the still-active field interval');
  assert.equal(savedRoot.fieldActive.entityId, 5);
  assert.equal(savedRoot.fieldActive.fieldOwnerId, PLAYER);

  // Session B (Continue): BOTH the pilot id and the thrown body's id were reassigned;
  // positions and velocities are the saved ones, so the saved lives rebind.
  const stateB = { playerId: 101, tick: 25, simTime: 25 / 60, entities: new Map(), meta: { seed: 4242 } };
  const playerB = { ...ship(101, 'Player', 0, { x: 0, z: 0 }), vel: { x: 0, z: 0 }, mass: 18 };
  const hostileB = ship(505, 'Pirate Alpha', 1, { x: 80, z: 50 });
  const targetB = ship(707, 'Pirate Beta', 1, { x: 105, z: 105 });
  targetB.vel = { x: 0, z: 0 };
  stateB.entities.set(101, playerB).set(505, hostileB).set(707, targetB);
  bindStuntEvidence(stateB);
  try {
    const remap = new Map([['1', 101], ['5', 505], ['7', 707]]);
    restoreStuntEvidence(stateB, raw, remap);
    // The deferred/live-record remap lane carries fieldOwnerId too (kind stays a word).
    const refs = { fieldOwnerId: 1, fieldKind: 'well', nested: { fieldOwnerId: 5 } };
    remapStuntReferences(refs, remap);
    assert.equal(refs.fieldOwnerId, 101, 'live-record remap rewrites the field owner');
    assert.equal(refs.nested.fieldOwnerId, 505);
    assert.equal(refs.fieldKind, 'well', 'the verified kind is a word, never remapped');

    stateB.tick = 30;
    closeFieldIntervals(stateB, 30);
    stateB.tick = 45;
    hostileB.pos = { x: 50, z: 80 };
    observeAppliedImpulse(hostileB, { x: 70, z: 70 }, { x: 150, z: -40 },
      { actorId: 101, weaponId: 'wpn_concussion_cannon_m' }, 45, 'impulse', stateB);
    stateB.tick = 55;
    hostileB.pos = { x: 195, z: -40 };
    targetB.pos = { x: 200, z: -40 };
    observeContact(hostileB, targetB, {
      beforeA: { x: 150, z: -40 }, beforeB: { x: 0, z: 0 }, normal: { x: 1, z: 0 },
      preSolveClosingSpeed: 150, positionA: { ...hostileB.pos }, positionB: { ...targetB.pos },
    }, stateB);
    const evidence = evidenceForConsequenceLive(
      { tick: 55, targetId: targetB.id, otherId: hostileB.id, surface: 'craft' }, stateB);
    assert.ok(evidence, 'evidence must be found for the lethal contact after Continue');
    const receipt = {
      tick: 55, targetId: targetB.id, targetName: targetB.name, targetHostile: true,
      damageApplied: true, targetKilled: true, hullDamage: 100, targetHullMax: 100,
      helmLossSeconds: 0, surface: 'craft', otherMass: 16,
      victimLife: { lifeId: bodyLife(targetB, stateB).id, threatClass: 'fodder', dead: true },
      stuntEvidence: evidence,
    };
    const [trick] = createStuntDetector({ playerId: 101 })
      .processEvent('combat:collisionConsequence', receipt);
    assert.ok(trick, 'the detector recognised the kill after Continue');
    assert.equal(trick.actorId, 101, 'the restored root speaks for the reassigned pilot');
    const exit = trick.causeChain.find((n) => n.kind === 'field_exit');
    assert.ok(exit, 'the journal recorded the field exit under the new ids');
    assert.equal(exit.fieldOwnerId, 101, 'the active interval published the remapped owner');
    assert.equal(exit.entityId, 505, 'the active interval published the remapped body');
    assert.equal(exit.fieldKind, 'well');
    const relay = stuntRelay(trick);
    assert.ok(relay, 'the restored chain verifies a relay');
    assert.match(relay.line, /Pulled\./, 'Pull survives Continue with both ids changed');
  } finally {
    unbindStuntEvidence(stateB);
  }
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

// Kill-first ordering (batch-4): the lethal damage routes entity:killed BEFORE the
// collision consequence that lets the detector claim the hero beat. In the live game
// the kill feed rides the bus presentation tier, so its presentation runs on the next
// frame drain — after the same batch's stunt claim — and yields to it. These mounts
// use the real bus with the drain claimed, exactly as the presentation runner wires it.
function killFirstMount(sink) {
  const bus = createBus();
  const doc = stubDocument();
  const state = {
    playerId: PLAYER, mode: 'flight', simTime: 10,
    entities: new Map([
      [PLAYER, { id: PLAYER, type: 'ship', pos: { x: 0, z: 0 }, data: {} }],
      [7, { id: 7, type: 'ship', pos: { x: 100, z: 0 }, data: { name: 'Redhand Voss' } }],
    ]),
  };
  const callout = createStuntCallout({ state, bus, doc });
  bindCalloutVoice({ bus, state });
  resetCalloutVoice();
  bus.claimPresentationDrain();
  const feed = createKillFeed({ bus, state, root: doc.body, ...(sink ? { sink } : {}) });
  const relayTrick = (episodeId) => trickWithChain([
    { kind: 'constraint', entityId: 5, tick: 110 },
    { kind: 'release', entityId: 5, reason: 'tether_cut', tick: 120 },
    { kind: 'contact', sourceId: 5, targetId: 7, tick: 180 },
  ], { episodeId });
  return { bus, doc, state, callout, feed, relayTrick };
}

test('kill-first ordering: a kill arriving before its hero claim shows only the hero line (Adventure rows)', () => {
  const { bus, state, callout, feed, relayTrick } = killFirstMount(null);
  try {
    const kill = { id: 7, killerId: PLAYER, cause: 'kinetic' };
    bus.emit('entity:killed', kill);
    assert.equal(feed.el.children.length, 0, 'kill presentation waits for the batch to settle');
    bus.emit('stunt:trickDetected', relayTrick('ep:kill-first'));
    assert.match(calloutTextFor(callout.root), /Bolas/, 'the hero line claimed the centre');
    bus.drainPresentationTail(8);
    assert.equal(feed.el.children.length, 0, 'the row yields to the hero beat, never layers under it');
    // Breath after the beat expires: the same kill earns its row again.
    state.simTime = 1000;
    bus.emit('entity:killed', kill);
    bus.drainPresentationTail(8);
    assert.equal(feed.el.children.length, 1, 'a non-hero kill still earns its row');
    feed.destroy();
  } finally {
    callout.destroy();
    unbindCalloutVoice(); resetCalloutVoice();
  }
});

test('kill-first ordering: the Swarm sink lane yields to the hero beat, then speaks unchanged', () => {
  const lines = [];
  const { bus, state, callout, feed, relayTrick } = killFirstMount((entry) => {
    lines.push(killFeedSentence(entry));
    return true;
  });
  try {
    bus.emit('entity:killed', { id: 7, killerId: PLAYER, cause: 'kinetic' });
    bus.emit('stunt:trickDetected', relayTrick('ep:kill-first-swarm'));
    assert.match(calloutTextFor(callout.root), /Bolas/, 'the hero line claimed the centre');
    bus.drainPresentationTail(8);
    assert.deepEqual(lines, [], 'the sink lane is silenced by the hero beat, not just DOM rows');
    const entry = formatKillFeedEntry({ id: 7, killerId: PLAYER, cause: 'kinetic' }, state);
    assert.ok(entry, 'the kill itself earns an entry');
    assert.equal(feed.push(entry), null, 'a direct push during the hero beat never reaches the sink');
    assert.deepEqual(lines, []);
    state.simTime = 1000;
    assert.equal(feed.push(entry), null, 'the sink took the line');
    assert.deepEqual(lines, ['You shot down the Redhand Voss'], 'non-hero kills reach the sink lane unchanged');
    bus.emit('entity:killed', { id: 7, killerId: PLAYER, cause: 'kinetic' });
    bus.drainPresentationTail(8);
    assert.equal(lines.length, 2, 'a bus-routed non-hero kill still reaches the sink');
    feed.destroy();
  } finally {
    callout.destroy();
    unbindCalloutVoice(); resetCalloutVoice();
  }
});

// Snapshot-at-emit (D1): the lifetime sweep deletes the corpse from state.entities in
// the same sim step the kill emits, before the claimed presentation drain runs on the
// frame tail. The deferred row must still name the victim it actually killed.
function feedRowText(feed) {
  assert.equal(feed.el.children.length, 1, 'exactly one row reached the glass');
  return feed.el.children[0].children.map((c) => c.textContent).join(' ');
}

test('snapshot-at-emit: a victim deleted before the drain still names the ace it killed', () => {
  const { bus, state, callout, feed } = killFirstMount(null);
  try {
    bus.emit('entity:killed', { id: 7, killerId: PLAYER, cause: 'kinetic' });
    assert.equal(feed.el.children.length, 0, 'presentation still waits for the drain');
    state.entities.delete(7);
    bus.drainPresentationTail(8);
    assert.equal(feedRowText(feed), 'You shot down the Redhand Voss');
    feed.destroy();
  } finally {
    callout.destroy();
    unbindCalloutVoice(); resetCalloutVoice();
  }
});

test('snapshot-at-emit: an id recycled before the drain never lends the row the new occupant', () => {
  const { bus, state, callout, feed } = killFirstMount(null);
  try {
    bus.emit('entity:killed', { id: 7, killerId: PLAYER, cause: 'kinetic' });
    state.entities.set(7, { id: 7, type: 'ship', pos: { x: 40, z: 0 }, data: { name: 'Wrong Occupant' } });
    bus.drainPresentationTail(8);
    const text = feedRowText(feed);
    assert.equal(text, 'You shot down the Redhand Voss');
    assert.doesNotMatch(text, /Wrong Occupant/);
    feed.destroy();
  } finally {
    callout.destroy();
    unbindCalloutVoice(); resetCalloutVoice();
  }
});

test('snapshot-at-emit: the Iron Maw line survives its hull being deleted before the drain', () => {
  const { bus, state, callout, feed } = killFirstMount(null);
  try {
    state.entities.get(7).data = { name: 'Iron Maw', lootTableId: 'dreadnought_boss' };
    bus.emit('entity:killed', { id: 7, killerId: PLAYER, cause: 'kinetic' });
    state.entities.delete(7);
    bus.drainPresentationTail(8);
    assert.equal(feedRowText(feed), IRON_MAW.swarmMouth.death.killFeedLine);
    feed.destroy();
  } finally {
    callout.destroy();
    unbindCalloutVoice(); resetCalloutVoice();
  }
});
