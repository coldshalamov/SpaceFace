// Rope kills say Rope. A rock the pilot swung and let go is released through the live
// masslineImpacts producer (it stamps the throw on the rock), strikes a hull through the live
// collisionConsequences -> combat path, and the entity:killed receipt it publishes must read as
// the Rope in the kill feed, the room's slung word, and the outcome line. The physical cause in
// the receipt stays terrain_collision. Controls: a rock nobody touched, another pilot's throw,
// telekinesis, a rock still on the Rope, the pilot's own death, and credit owned by someone else.
//
// Where the harness stops: physics is not stepped (the contact is the physics:impact the solver
// publishes, emitted by hand at the moment of contact); the still-on-Rope and telekinesis cases
// stamp the rock with the same provenance record their producers write (tetherGameplay's
// constraint root and telekinesis.js) instead of running those systems.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { ensureCombatState } from '../src/combat/runtime.js';
import { readAssistChain, recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { playerThrowKind } from '../src/combat/killCausality.js';
import { combat } from '../src/systems/combat.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { rateRelease, tetherGameplay } from '../src/systems/tetherGameplay.js';
import { masslineImpacts } from '../src/systems/masslineImpacts.js';
import { combatOutcome } from '../src/systems/combatOutcome.js';
import { createRunState } from '../src/core/runState.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';
import { SURVIVAL_COHORT_TAG } from '../src/systems/waveMaterialization.js';
import { formatKillFeedEntry, killFeedSentence, resolveKillCauseLabel } from '../src/ui/killFeed.js';
import { SWARM_ARENA_KILL_WORDS } from '../src/data/swarmJuice.js';
import { primeCoreRows } from './helpers/primeCoreRows.js';

const DT = 1 / 60;
const PLAYER = 1;
const NPC = 50;

function ship(id, team, x, extra = {}) {
  return {
    id, occupantGeneration: id, type: 'ship', alive: true, collides: true, team,
    factionId: team === 0 ? 'faction_player' : 'faction_reach',
    pos: { x, z: 0 }, prevPos: { x, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    radius: 8, mass: 20, hull: extra.hull ?? 1, hullMax: extra.hull ?? 1,
    armorHp: 0, armorMax: 0, armorFlat: 0, shield: 0, shieldMax: 0,
    cap: 100, capMax: 100, capRegen: 5, lastDamageT: -1e9, flags: {},
    data: {
      combatProfileId: 'combat_profile_standard_ship',
      derived: { damageReductionMult: 1, ramDamageDealtMult: 0 },
      ...(extra.data || {}),
    },
  };
}

function harness({ friendly = false } = {}) {
  const state = createGameState(4242);
  const bus = createBus();
  const player = ship(PLAYER, 0, -200, { hull: 200, data: { name: 'You' } });
  const npc = ship(NPC, 2, -400, { hull: 200 });
  const victim = ship(9, friendly ? 0 : 1, 10, {
    data: friendly
      ? { name: 'Dock Tender', shipClass: 'hauler' }
      : { name: 'Reach Raider', shipClass: 'fighter', ai: { hostileTeams: [0], archetype: 'pirate' } },
  });
  if (friendly) victim.factionId = 'faction_independent';
  const rock = {
    id: 77, occupantGeneration: 77, type: 'asteroid', alive: true, collides: true,
    pos: { x: 600, z: 300 }, prevPos: { x: 600, z: 300 }, vel: { x: -100, z: 0 },
    radius: 20, mass: 400, data: {},
  };
  const bodies = [player, npc, victim, rock];
  state.playerId = PLAYER;
  state.mode = 'flight';
  state.tick = 120;
  state.simTime = 2;
  state.entities = new Map(bodies.map((e) => [e.id, e]));
  state.entityList = bodies;
  state.player = state.player || {};
  primeCoreRows(state);
  ensureCombatState(state);

  const kills = [];
  const voices = [];
  bus.on('entity:killed', (payload) => kills.push(payload));
  const combatSys = Object.create(combat);
  combatSys.init({ state, bus, helpers: {}, registry: { get() { return null; } } });
  const registry = { get(name) { return name === 'combat' ? combatSys : null; } };
  const collision = Object.create(collisionConsequences);
  collision.init({ state, bus, registry, helpers: {} });
  const line = Object.create(tetherGameplay);
  line.init({ state, bus, registry, helpers: {} });
  const impacts = Object.create(masslineImpacts);
  impacts.init({ state, bus, registry: { get() { return null; } } });
  const outcomes = Object.create(combatOutcome);
  outcomes.init({ state, bus, helpers: { voice: { say(line) { voices.push(line); return true; } } } });
  const destroy = () => {
    for (const sys of [outcomes, impacts, line, collision, combatSys]) sys.destroy?.();
    bus.clear?.();
  };
  return { state, bus, player, npc, victim, rock, kills, voices, impacts, destroy };
}

function step(h) {
  h.state.tick += 1;
  h.state.simTime += DT;
}

// Replay the attachment transition the impact owner receives, without synthesizing a kill.
function ropeAndLetGo(h) {
  h.state.player.tether = { active: true, targetId: h.rock.id, attachmentId: null };
  h.impacts.update(DT, h.state);
  step(h);
  h.bus.emit('tether:releaseRated', rateRelease(h.state, h.rock.id, { deliberate: true }));
  h.state.player.tether = { active: false, targetId: null, attachmentId: null };
  h.impacts.update(DT, h.state);
}

// The solver's contact report for the rock reaching the hull.
function strike(h) {
  step(h);
  h.rock.pos = { x: h.victim.pos.x + 27, z: 0 };
  h.rock.prevPos = { x: h.victim.pos.x + 29, z: 0 };
  h.bus.emit('physics:impact', {
    consequenceKernelVersion: 1,
    tick: h.state.tick,
    aId: h.victim.id,
    bId: h.rock.id,
    impulse: 5000,
    preSolveClosingSpeed: 100,
    pos: { x: h.victim.pos.x + 8, z: 0 },
    normal: { x: -1, z: 0 },
  });
  h.bus.flush?.();
  return h.kills.find((payload) => payload.id === h.victim.id) || null;
}

function said(h) {
  return h.voices.filter((line) => String(line.id || '').startsWith('combatOutcome:')).map((line) => line.text);
}

test('a rock swung on the Rope and let go kills a raider: the receipt reads Rope everywhere the player looks', () => {
  const h = harness();
  try {
    ropeAndLetGo(h);
    const chain = readAssistChain(h.rock, h.state);
    assert.equal(chain?.rootVerb, 'tether_throw', 'the release stamped the throw on the rock');
    assert.equal(chain?.rootActorId, PLAYER);

    const kill = strike(h);
    assert.ok(kill, 'the released rock kills the raider');
    assert.equal(kill.killerId, PLAYER, 'combat credits the pilot');
    // Raw physical cause is unchanged.
    assert.equal(kill.presentation.cause, 'terrain_collision');
    assert.equal(kill.presentation.surface, 'terrain');
    assert.equal(kill.presentation.impactLink?.actorId, PLAYER);
    assert.equal(kill.presentation.impactLink?.tag, 'massline_throw');

    assert.equal(playerThrowKind(kill, PLAYER), 'rope');

    // Kill feed.
    assert.equal(resolveKillCauseLabel(kill), 'Wall crush', 'without a pilot the physical label stands');
    assert.equal(resolveKillCauseLabel(kill, PLAYER), 'Rope');
    const entry = formatKillFeedEntry(kill, h.state);
    assert.equal(entry.cause, 'Rope');
    assert.equal(entry.playerCaused, true);
    assert.equal(killFeedSentence(entry), 'You wrecked the Reach Raider with the Rope');

    // Outcome line.
    assert.deepEqual(said(h), ['Reach Raider smashed against terrain, wrecked by your thrown mass.']);
  } finally {
    h.destroy();
  }
});

test('a thrown rock earns the real room popup even when the solver reports terrain', () => {
  const h = harness();
  const juice = Object.create(swarmJuice);
  try {
    h.state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4242 });
    Object.assign(h.state.run, { phase: 'active', wave: 3, arenaId: 'asteroid_mill' });
    noteSwarmPilotAction(h.state);
    h.victim.data.runCohort = SURVIVAL_COHORT_TAG;
    const popups = [];
    h.bus.on('swarm:killPopup', popup => popups.push(popup));
    juice.init({ state: h.state, bus: h.bus, helpers: {} });
    ropeAndLetGo(h);
    const kill = strike(h);
    assert.equal(kill.presentation.cause, 'terrain_collision');
    assert.deepEqual(popups.map(p => p.word), [SWARM_ARENA_KILL_WORDS.asteroid_mill.slung]);
  } finally {
    juice.destroy();
    h.destroy();
  }
});

test('a credited Rope kill of a neutral hauler on the pilot team still names the Rope', () => {
  const h = harness({ friendly: true });
  try {
    ropeAndLetGo(h);
    const kill = strike(h);
    assert.ok(kill, 'the released rock kills the neutral hull');
    assert.equal(kill.killerId, PLAYER);
    assert.equal(playerThrowKind(kill, PLAYER), 'rope');
    const entry = formatKillFeedEntry(kill, h.state);
    assert.equal(killFeedSentence(entry), 'You wrecked the Dock Tender with the Rope');
  } finally {
    h.destroy();
  }
});

test('control: a rock nobody touched never reads as the Rope', () => {
  const h = harness();
  try {
    const kill = strike(h);
    assert.equal(kill, null, 'a passive bump cannot kill this intact hull');
    assert.equal(h.victim.alive, true);
    assert.ok(!said(h).some((line) => /Rope|telekinesis/.test(line)));
  } finally {
    h.destroy();
  }
});

test('control: another pilot\'s Rope throw is not the player\'s', () => {
  const h = harness();
  try {
    recordImpulseProvenance(h.rock, {
      actorId: NPC, weaponId: 'massline', tag: 'massline_throw', appliedTick: h.state.tick + 1, magnitude: 5000,
    });
    const kill = strike(h);
    assert.ok(kill, 'the other pilot\'s rock kills the raider');
    assert.notEqual(kill.killerId, PLAYER);
    assert.equal(playerThrowKind(kill, PLAYER), null);
    assert.notEqual(resolveKillCauseLabel(kill, PLAYER), 'Rope');
    assert.ok(!said(h).some((line) => /Rope|telekinesis/.test(line)));
  } finally {
    h.destroy();
  }
});

test('telekinesis and a rock still on the Rope read as their own verbs', () => {
  for (const [tag, verb, label, line] of [
    ['telekinesis', 'telekinesis', 'Telekinesis', 'You wrecked the Reach Raider with telekinesis'],
    ['massline', 'rope', 'Rope', 'You wrecked the Reach Raider with the Rope'],
  ]) {
    const h = harness();
    try {
      recordImpulseProvenance(h.rock, {
        actorId: PLAYER, weaponId: tag === 'massline' ? 'massline' : null, tag,
        appliedTick: h.state.tick + 1, magnitude: 5000,
      });
      const kill = strike(h);
      assert.ok(kill, `${tag}: the rock kills the raider`);
      assert.equal(kill.presentation.cause, 'terrain_collision', `${tag}: physical cause kept`);
      const reading = playerThrowKind(kill, PLAYER);
      assert.equal(reading, verb, tag);
      const entry = formatKillFeedEntry(kill, h.state);
      assert.equal(entry.cause, label, tag);
      assert.equal(killFeedSentence(entry), line, tag);
      assert.deepEqual(said(h), [verb === 'telekinesis'
        ? 'Reach Raider smashed against terrain, wrecked by your telekinesis.'
        : 'Reach Raider smashed against terrain, wrecked by your thrown mass.'], tag);
    } finally {
      h.destroy();
    }
  }
});

test('control: the pilot\'s own death, credit owned elsewhere, a stale link and a knocked hull are not Rope kills', () => {
  const link = (tag, extra = {}) => ({ actorId: PLAYER, tag, appliedTick: 100, holdUntilTick: null, ...extra });
  const base = { id: 9, type: 'ship', tick: 110, presentation: { cause: 'terrain_collision', surface: 'terrain', playerCaused: true } };
  const own = { ...base, id: PLAYER, killerId: PLAYER, presentation: { ...base.presentation, impactLink: link('massline_throw') } };
  const elsewhere = { ...base, killerId: NPC, presentation: { ...base.presentation, playerCaused: false, impactLink: link('massline_throw') } };
  const stale = { ...base, killerId: PLAYER, tick: 100000, presentation: { ...base.presentation, impactLink: link('massline_throw') } };
  const knocked = { ...base, killerId: PLAYER, presentation: { ...base.presentation, impactLink: link('chain_impact') } };
  const rammed = { ...base, killerId: PLAYER, presentation: { ...base.presentation, impactLink: link('direct_contact') } };
  for (const [name, payload] of Object.entries({ own, elsewhere, stale, knocked, rammed })) {
    assert.equal(playerThrowKind(payload, PLAYER), null, name);
    assert.notEqual(resolveKillCauseLabel(payload, PLAYER), 'Rope', name);
  }
  assert.equal(playerThrowKind({ ...knocked }, null), null, 'no pilot, no reading');
  // The Rope's whip end carries its own damage-owned cause.
  const whip = { id: 9, type: 'ship', killerId: PLAYER, cause: 'massline_whip', presentation: { cause: 'ship_collision' } };
  assert.equal(playerThrowKind(whip, PLAYER), 'rope');
  assert.equal(resolveKillCauseLabel(whip), 'Rope');
});
