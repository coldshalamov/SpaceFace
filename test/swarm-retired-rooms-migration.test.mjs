// fh2-x-swarm-rooms-cut — Swarm keeps its three physical rooms (ruling 12-08). The four law-only
// rooms and the folded Gauntlet ('scored') no longer launch, and everything a player saved before
// the cut still loads. The fixture was minted from the pre-cut build's own writers (share encoder,
// resume writer, profile writer), so these checks read exactly what an old install holds.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  CRUCIBLE_RESUME_STORAGE_KEY,
  caseFilesFor,
  parseCrucibleMeta,
  recordRulesFor,
  swarmResumeFor,
} from '../src/systems/survivalRecords.js';
import {
  SWARM_ARENA_STAR_GATES,
  SWARM_LADDER_ARENA_ORDER,
  SWARM_RETIRED_ROOMS,
  isSwarmLadderRun,
  swarmLadderStarTotal,
} from '../src/data/swarmLadder.js';
import { decodeRunShareCode, encodeRunShareCode } from '../src/core/runShareCode.js';
import { applyRunShareCode } from '../src/ui/screens/shareCode.js';
import {
  SWARM_DOOR_PICK_KEY,
  doorSwarmRoundForecast,
  rememberedSwarmArenaId,
} from '../src/data/swarmDoorRound.js';
import {
  CIRCUIT_STAGE_COUNT,
  circuitChoicesFor,
  createCircuitState,
} from '../src/systems/survivalCircuit.js';
import { SURVIVAL_BOSS_CIRCUIT, SURVIVAL_WAVES } from '../src/data/survivalWaves.js';
import { ARENA_LAWS } from '../src/data/survivalArenas.js';
import { ARENA_MODULE_LIBRARY } from '../src/data/arenaModuleLibrary.js';
import { crucibleSetupFor } from '../src/ui/crucibleLaunch.js';
import {
  ARENA_FIELD_SLOT_IDS,
  LAW_ARENA_IDS,
  SURVIVAL_ARENA_PHASES,
  planArenaInstall,
} from '../src/systems/survivalArena.js';
import {
  challengeFromRun,
  clearQueuedChallenge,
  compileChallenge,
  queueSurvivalChallenge,
  takeQueuedChallenge,
} from '../src/systems/survivalMutators.js';

const FIXTURE = JSON.parse(readFileSync(new URL('./fixtures/swarm-retired-rooms-old-saves.json', import.meta.url), 'utf8'));
const LIVE_ROOMS = ['helios_core', 'lagrange_crucible', 'cryo_drift'];

function memoryStorage(entries = {}) {
  const map = new Map(Object.entries(entries));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: (key) => { map.delete(key); },
  };
}

test('the course is the three physical rooms, every one open', () => {
  assert.deepEqual([...SWARM_LADDER_ARENA_ORDER], LIVE_ROOMS);
  assert.deepEqual(Object.values(SWARM_ARENA_STAR_GATES), [0, 0, 0]);
  assert.deepEqual([...new Set(SURVIVAL_WAVES.map((recipe) => recipe.arenaId))], LIVE_ROOMS);
  assert.deepEqual(Object.keys(ARENA_LAWS).sort(), [...LIVE_ROOMS].sort());
  assert.deepEqual(ARENA_MODULE_LIBRARY.map((mod) => mod.id).sort(), ['cryo_drift', 'lagrange_crucible']);
  for (const room of SWARM_RETIRED_ROOMS) {
    assert.equal(isSwarmLadderRun({ ruleset: 'swarm', arenaId: room, seed: 73313 }), false, `${room} pays no ladder`);
  }
  // The boss circuit keeps five champions, all drawn from the live rooms.
  assert.equal(SURVIVAL_BOSS_CIRCUIT.length, 5);
  for (const step of SURVIVAL_BOSS_CIRCUIT) assert.ok(LIVE_ROOMS.includes(step.arenaId), step.arenaId);
});

test('an old profile keeps its stars, bank, hull and history through the migration', () => {
  const profile = parseCrucibleMeta(FIXTURE.profile);
  // Stars earned in Cinder Sluice and the Hive stay on the record and on the player's total.
  assert.equal(profile.ladder.arenas.cinder_sluice.zones['1'].stars, 2);
  assert.equal(profile.ladder.arenas.the_hive.zones['0'].stars, 1);
  assert.equal(swarmLadderStarTotal(profile.ladder), 3 + 3 + 2 + 1);
  assert.equal(profile.hangar.bounty, 1450);
  assert.deepEqual(profile.hangar.ownedHulls, ['ship_hornet']);
  assert.equal(profile.history.length, 2);
  assert.equal(profile.history[0].ruleset, 'scored', 'a Gauntlet row stays in history as it was flown');
  // A Circuit journey filed through retired rooms still files its four champions and its rules.
  const files = caseFilesFor(profile);
  assert.equal(files.length, CIRCUIT_STAGE_COUNT);
  const rules = recordRulesFor({ circuit: profile.history[1].circuit, ruleset: 'swarm', arenaId: 'helios_core' });
  assert.notEqual(rules.circuit, 'invalid');
  assert.equal(rules.circuit.route[1].arenaId, 'cinder_sluice');
});

test('a resume slot in a retired room plays on in the Foundry at the same round', () => {
  const storage = memoryStorage({ [CRUCIBLE_RESUME_STORAGE_KEY]: FIXTURE.resumes.retiredRoom });
  const resume = swarmResumeFor(null, storage);
  assert.ok(resume, 'the door still offers Resume');
  assert.equal(resume.arenaId, 'helios_core');
  assert.equal(resume.ruleset, 'swarm');
  assert.equal(resume.wave, 8);
  assert.equal(resume.seed, 73316, 'the player keeps the seed they were flying');
  assert.equal(resume.run.credits, 215);
  assert.equal(resume.run.xp, 340);
  assert.deepEqual(resume.run.modifiers, ['twin_barrel']);
  assert.deepEqual(resume.run.pilot.points, { gunnery: 2 });
  assert.deepEqual(resume.ship.loadout, [{ slotIndex: 0, defId: 'pulse_cannon' }]);
});

test('a resume slot mid-Circuit through retired rooms flies on as ordinary Swarm', () => {
  const storage = memoryStorage({ [CRUCIBLE_RESUME_STORAGE_KEY]: FIXTURE.resumes.circuitThroughRetired });
  const resume = swarmResumeFor(null, storage);
  assert.ok(resume);
  assert.equal(resume.arenaId, 'helios_core');
  assert.equal(resume.run.telemetry.circuit, undefined, 'the retired route is discarded');
  assert.equal(resume.run.telemetry.swarmStake, 'exhibition', 'the rest of the run stamp survives');
  assert.equal(resume.wave, 9);
});

test('a Gauntlet resume slot plays on as Swarm, also from the profile bag', () => {
  const storage = memoryStorage({ [CRUCIBLE_RESUME_STORAGE_KEY]: FIXTURE.resumes.scored });
  const resume = swarmResumeFor(null, storage);
  assert.equal(resume.ruleset, 'swarm');
  assert.equal(resume.arenaId, 'helios_core');
  assert.equal(resume.wave, 12);
  assert.equal(resume.seed, 4242);
  // The legacy slot inside an old profile bag goes through the same normalizer.
  const legacy = JSON.parse(FIXTURE.resumes.retiredRoom).data;
  const bagged = parseCrucibleMeta({ ...JSON.parse(FIXTURE.profile).data, resume: legacy });
  assert.equal(bagged.resume.arenaId, 'helios_core');
});

test('old share codes naming a retired room or the Gauntlet are refused by name', () => {
  const cinder = decodeRunShareCode(FIXTURE.share.v1RetiredRoom);
  assert.equal(cinder.ok, false);
  assert.match(cinder.error, /Cinder Sluice/);
  const storm = decodeRunShareCode(FIXTURE.share.v2RetiredRoom);
  assert.equal(storm.ok, false);
  assert.match(storm.error, /Storm Lattice/);
  const gauntlet = decodeRunShareCode(FIXTURE.share.v1Scored);
  assert.equal(gauntlet.ok, false);
  assert.match(gauntlet.error, /Gauntlet/);
  assert.equal(decodeRunShareCode(FIXTURE.share.v1Foundry).ok, true, 'a Foundry code still reads');
  // The share screen shows the named refusal, not the generic unreadable line.
  const applied = applyRunShareCode(FIXTURE.share.v1RetiredRoom);
  assert.equal(applied.ok, false);
  assert.match(applied.error, /Cinder Sluice/);
  // No build writes one again.
  assert.equal(encodeRunShareCode({ s: 73313, r: 'swarm', a: 'cinder_sluice', k: 'ricochet_runner', h: 'ship_hornet' }), null);
  assert.equal(encodeRunShareCode({ s: 4242, r: 'scored', a: 'helios_core', k: 'ricochet_runner', h: 'ship_hornet' }), null);
});

test('a door pick remembered in a retired room opens the Foundry round', () => {
  const prior = globalThis.localStorage;
  globalThis.localStorage = memoryStorage({ [SWARM_DOOR_PICK_KEY]: JSON.stringify({ arenaId: 'the_hive', hullId: 'ship_hornet' }) });
  try {
    assert.equal(rememberedSwarmArenaId(), 'helios_core');
    const forecast = doorSwarmRoundForecast();
    assert.equal(forecast.arenaId, 'helios_core');
    assert.equal(forecast.seed, 73311);
    assert.equal(forecast.deterministic, true);
  } finally {
    if (prior === undefined) delete globalThis.localStorage; else globalThis.localStorage = prior;
  }
});

test('every Circuit stage after the first offers the two space levels and no retired room', () => {
  const run = { kind: 'survival', ruleset: 'swarm', arenaId: 'helios_core', phase: 'draft', wave: 4,
    telemetry: { circuit: createCircuitState('helios_core') } };
  for (let cleared = 1; cleared < CIRCUIT_STAGE_COUNT; cleared++) {
    const circuit = run.telemetry.circuit;
    circuit.status = 'route';
    circuit.clearedStages = cleared;
    circuit.route = circuit.route.filter((entry) => entry.stage <= cleared);
    while (circuit.route.length < cleared) {
      circuit.route.push({ stage: circuit.route.length + 1, arenaId: 'lagrange_crucible', nodeId: 'lagrange_crucible' });
    }
    const rooms = new Set(circuitChoicesFor(run).filter((choice) => choice.kind === 'route' && choice.node !== 'mystery')
      .map((choice) => choice.arenaId));
    assert.deepEqual([...rooms].sort(), ['cryo_drift', 'lagrange_crucible'], `stage ${cleared + 1}`);
  }
});

// fh2-x-billet-one-blow deleted the four retired rooms' law code. An old record that still names
// one goes through the live launch builder onto the Foundry, and the room owner, if a hand-made
// run ever reached it, knows no law for that id and still builds a bounded room.
test('an old record naming a retired room launches the Foundry, and no retired law is left to install', () => {
  const stored = JSON.parse(FIXTURE.resumes.retiredRoom).data;
  assert.ok(SWARM_RETIRED_ROOMS.includes(stored.arenaId), 'the fixture names a retired room');
  assert.deepEqual([...LAW_ARENA_IDS].sort(), ['cryo_drift', 'lagrange_crucible']);
  for (const arenaId of new Set([stored.arenaId, ...SWARM_RETIRED_ROOMS])) {
    const setup = crucibleSetupFor({ starterId: 'ricochet_runner', seed: stored.seed, arenaId });
    assert.equal(setup.ok, true, `${arenaId} still builds a launch`);
    assert.equal(setup.value.arenaId, 'helios_core', `${arenaId} launches the Foundry`);
    for (const arenaPhase of SURVIVAL_ARENA_PHASES) {
      const install = planArenaInstall({ arenaPhase, arenaId, seed: stored.seed, wave: stored.wave, anchor: { x: 0, z: 0 } });
      assert.ok(install.fields.length <= ARENA_FIELD_SLOT_IDS.length, `${arenaId} ${arenaPhase} stays inside the slots`);
      assert.equal(install.relays, undefined, `${arenaId} ${arenaPhase} grows no Storm relays`);
    }
  }
});

test('an old challenge or retry record with no ruleset, or the Gauntlet\'s, compiles as Swarm', () => {
  assert.equal(compileChallenge(4242, []).ruleset, 'swarm');
  assert.equal(compileChallenge(4242, [], 'scored').ruleset, 'swarm');
  assert.equal(compileChallenge(4242, [], 'scored').fingerprint, compileChallenge(4242, [], 'swarm').fingerprint);
  assert.equal(challengeFromRun({ seed: 4242 }).ruleset, 'swarm');
  assert.equal(challengeFromRun({ seed: 4242, ruleset: 'scored' }).ruleset, 'swarm');
  try {
    queueSurvivalChallenge({ seed: 4242 });
    assert.equal(takeQueuedChallenge().ruleset, 'swarm', 'a queued ruleset-less retry never starts a Gauntlet');
  } finally {
    clearQueuedChallenge();
  }
});
