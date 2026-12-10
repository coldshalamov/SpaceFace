// fh2-converge-tumbler-gun-in-the-hand — the Tumbler gun is on the Swarm shelf from wave 4:
// an authored verb card in the level-up hand, and the first time a hull it knocked loose
// kills another hull the game says so once ("A tumbling hull is a bowling ball...").
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { WEAPONS } from '../src/data/weapons.js';
import { MODULES } from '../src/data/modules.js';
import { SWARM_DRAFT_OFFERS } from '../src/data/swarmDraft.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { RUN_MODIFIER_VERBS } from '../src/data/runModifiers.js';
import { auditDraftShapes, offerDraft } from '../src/data/survivalDraft.js';
import { onboarding } from '../src/systems/onboarding.js';

const TUMBLER_ID = 'wpn_tumbler_m';
const FITTING_BY_ID = new Map([...WEAPONS, ...MODULES].map((def) => [def.id, def]));

test('the tumbler card is the authored verb row exactly as dealt from wave 4', () => {
  const rows = SWARM_DRAFT_OFFERS.filter((offer) => offer.defId === TUMBLER_ID);
  assert.equal(rows.length, 1, 'exactly one authored card owns the Tumbler');
  const card = rows[0];
  assert.equal(card.id, 'tumbler');
  assert.equal(card.verb, 'Tumble');
  assert.equal(card.kind, 'verb');
  assert.equal(card.shape, null);
  assert.equal(card.fromWave, 4);
  assert.equal(card.blurb, 'Hits spin enemies into the pack behind them.');

  // The draft validators: the verb is a known display verb, the defId is the live gun,
  // and the combined catalog keeps its verb shape law with the new card in it.
  assert.ok(RUN_MODIFIER_VERBS.includes(card.verb), `${card.verb} validates`);
  const def = WEAPONS.find((row) => row.id === TUMBLER_ID);
  assert.ok(def, 'wpn_tumbler_m is a live weapon');
  assert.equal(def.impulseProvenance, 'tumbler_gravity_bolt');
  for (const offer of SWARM_DRAFT_OFFERS) {
    assert.ok(FITTING_BY_ID.has(offer.defId), `${offer.id}: ${offer.defId} is a live fitting`);
  }
  const audit = auditDraftShapes(SWARM_RULESET);
  assert.equal(audit.ok, true, audit.issues.join('; '));
});

test('offerDraft never deals the Tumbler before wave 4 and deals the authored card at wave 4', () => {
  const draftArgs = {
    seed: 4242, hullId: 'ship_hornet', fittings: [null, null, null],
    pickCount: 0, ruleset: SWARM_RULESET, count: 1000,
  };
  for (let wave = 0; wave < 4; wave += 1) {
    const result = offerDraft({ ...draftArgs, wave });
    assert.equal(result.ok, true, `wave ${wave} draft resolves`);
    assert.ok(!result.offers.some((offer) => offer.defId === TUMBLER_ID),
      `wave ${wave}: the Tumbler is not on the shelf before its debut`);
  }
  const atDebut = offerDraft({ ...draftArgs, wave: 4 });
  assert.equal(atDebut.ok, true);
  const offer = atDebut.offers.find((row) => row.defId === TUMBLER_ID);
  assert.ok(offer, 'wave 4: the Tumbler is offered in the hand');
  assert.equal(offer.id, 'tumbler', 'the authored card is the row, not a generated shelf row');
  assert.equal(offer.kind, 'verb');
  assert.ok(Number.isInteger(offer.slotIndex) && offer.slotIndex >= 0,
    'the Tumbler resolves to a legal hardpoint');
});

function bootOnboardingInSwarm() {
  const state = createGameState(7);
  state.onboarding = { active: false, finished: true };
  if (!state.player.hints) state.player.hints = {};
  state.tick = 100;
  state.simTime = 100 / 60;
  // The cue must reach a Swarm player: the run is live survival when the kill lands.
  state.run = { kind: 'survival', phase: 'combat', wave: 5 };
  const bus = createBus();
  const seen = [];
  bus.on('hud:firstUse', (p) => seen.push(p));
  const system = Object.create(onboarding);
  system.init({ state, bus, helpers: {} });
  return { state, bus, seen };
}

function putEntity(state, entity) {
  if (state.entities instanceof Map) state.entities.set(entity.id, entity);
  else state.entities[entity.id] = entity;
  if (Array.isArray(state.entityList)) state.entityList.push(entity);
  return entity;
}

// The kill receipt combat.js actually emits (systems/combat.js entity:killed): killerId is
// the credited player, impactorId the body the victim struck, and presentation.impactLink
// the frozen provenance of that body.
function flungKill(state, { victimId, flung, tag }) {
  return {
    id: victimId, killerId: state.playerId, type: 'ship',
    pos: { x: 120, z: 0 }, mass: 16, radius: 12, capital: false,
    factionId: null, factionLawful: false, bountyCr: 0, lootTableId: null,
    victimClass: 'ship', targetHostileToPlayer: true, baseKind: null,
    impactorId: flung.id, impactorGeneration: null,
    presentation: {
      version: 1, cause: 'ship_collision', playerCaused: true,
      impactLink: { actorId: state.playerId, tag, appliedTick: 90, holdUntilTick: null },
    },
  };
}

test('the first Tumbler-flung hull kill speaks the bowling-ball line once per save', () => {
  const { state, bus, seen } = bootOnboardingInSwarm();
  const flungByTumbler = putEntity(state, {
    id: 901, type: 'ship', alive: true, pos: { x: 60, z: 0 }, vel: { x: 180, z: 0 }, data: {},
  });
  recordImpulseProvenance(flungByTumbler, {
    actorId: state.playerId, weaponId: TUMBLER_ID, tag: 'tumbler_gravity_bolt',
    appliedTick: 90, magnitude: 900,
  });
  const flungByConcussion = putEntity(state, {
    id: 902, type: 'ship', alive: true, pos: { x: -60, z: 0 }, vel: { x: 180, z: 0 }, data: {},
  });
  recordImpulseProvenance(flungByConcussion, {
    actorId: state.playerId, weaponId: 'wpn_concussion_cannon_m', tag: 'concussion_slug',
    appliedTick: 90, magnitude: 600,
  });

  // A concussion-flung kill is not the Tumbler's lesson and must not spend it.
  bus.emit('entity:killed', flungKill(state, { victimId: 801, flung: flungByConcussion, tag: 'concussion_slug' }));
  assert.equal(seen.length, 0, 'a non-Tumbler fling stays quiet');
  assert.equal(state.player.hints.firstTumblerKill || false, false);

  bus.emit('entity:killed', flungKill(state, { victimId: 802, flung: flungByTumbler, tag: 'tumbler_gravity_bolt' }));
  assert.equal(seen.length, 1);
  assert.equal(seen[0].verbId, 'firstTumblerKill');
  assert.equal(seen[0].text, 'A tumbling hull is a bowling ball. Aim the knock at the pack.');
  assert.equal(state.player.hints.firstTumblerKill, true);

  bus.emit('entity:killed', flungKill(state, { victimId: 803, flung: flungByTumbler, tag: 'tumbler_gravity_bolt' }));
  assert.equal(seen.length, 1, 'the lesson fires once per save');
});
