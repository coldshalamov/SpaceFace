// content.swarm-rounds-1-5 — the teaching ladder, walked as data. Rounds 1-5 each teach one verb
// by needing it: shoot + telekinesis, Tab-lock, rope, throw, then the boss. The course cast is the
// one debut clock; the room hands the player a latchable rock inside rope reach of the spawn.
import test from 'node:test';
import assert from 'node:assert/strict';

import { SWARM_COURSE_CAST, swarmCastFirstWaveFor, swarmCastIdsFor } from '../src/data/swarmCourseCast.js';
import { swarmCastDebutWaveFor } from '../src/data/swarmMode.js';
import { SWARM_CHARACTER_SHEET } from '../src/data/swarmCharacter.js';
import { SWARM_TEACHING_LADDER_ROUNDS } from '../src/data/swarmTeaching.js';
import { planFoundryHall, FOUNDRY_HALL_START } from '../src/data/foundryHall.js';
import { planFoundryRockStockpiles } from '../src/data/foundryArenaPlan.js';
import { planSwarmLessonObjects } from '../src/data/swarmOpeningTerrain.js';
import {
  OPENING_POCKET_FLY_WU, SWARM_ARENA_LADDER, planOpeningThrowables,
} from '../src/data/swarmArenaLadder.js';

// Rope plus the fly-to: the same 300 WU pocket the opening-throwable guarantee is written in.
const ROPE_REACH_WU = OPENING_POCKET_FLY_WU;
const ROUNDS = [1, 2, 3, 4, 5];
const ROUND_VERBS = ['telekinesis', 'lock', 'rope', 'throw'];
const NEW_KIND_BY_ROUND = { 1: ['wasp_swarmer'], 2: ['lancer_sniper'], 3: ['detonator_dart'], 4: ['bruiser_brawler'], 5: [] };

test('the ladder is five rounds long', () => {
  assert.equal(SWARM_TEACHING_LADDER_ROUNDS, ROUNDS.length);
});

test('rounds 1-4 each teach a different verb; round 5 is the boss and teaches nothing new', () => {
  const verbs = ROUNDS.slice(0, 4).map((r) => SWARM_COURSE_CAST[r - 1].answerVerb);
  assert.deepEqual(verbs, ROUND_VERBS);
  assert.equal(new Set(verbs).size, verbs.length, 'a verb is taught once');
  const seen = new Set(ROUNDS.slice(0, 4).flatMap((r) => swarmCastIdsFor(r)));
  for (const id of swarmCastIdsFor(5)) assert.ok(seen.has(id), `round 5 fields ${id}, a kind it has not been taught`);
});

test('one debut clock: the course cast debuts each kind, and the sheet carries no second clock', () => {
  for (const r of ROUNDS) {
    const fresh = swarmCastIdsFor(r).filter((id) => swarmCastFirstWaveFor(id) === r).sort();
    assert.deepEqual(fresh, NEW_KIND_BY_ROUND[r].slice().sort(), `round ${r} debuts exactly its own kinds`);
    for (const id of swarmCastIdsFor(r)) {
      assert.ok(swarmCastFirstWaveFor(id) <= r, `${id} fielded in round ${r} before its debut`);
      assert.equal(swarmCastDebutWaveFor(id), swarmCastFirstWaveFor(id), `${id}: swarmMode and the cast agree`);
    }
  }
  for (const row of SWARM_CHARACTER_SHEET) {
    assert.ok(!('debutWave' in row), `${row.enemyId} still carries its own debut wave`);
  }
});

function dist(a, b) { return Math.hypot(a.x - b.x, a.z - b.z); }

test('Foundry: a latchable rock sits inside rope reach of the spawn in every round 1-5', () => {
  const hall = planFoundryHall({ at: { x: 720, z: -980 } });
  const gate = planFoundryRockStockpiles(hall).find((p) => p.id === 'gate_court');
  const near = gate.spots.filter((s) => dist(s, hall.start) <= ROPE_REACH_WU);
  assert.ok(near.length >= 3, `only ${near.length} gate-court rocks within ${ROPE_REACH_WU} WU of the start`);
  assert.equal(hall.start.x - hall.at.x, FOUNDRY_HALL_START.x);
  // Rounds 3 and 4 also place the rock their verb needs: round 3's heavy rope target sits in reach.
  const heavy = planSwarmLessonObjects({ wave: 3, anchor: hall.start, layout: null });
  assert.ok(heavy.length > 0 && heavy.every((s) => dist(s, hall.start) <= ROPE_REACH_WU), 'round 3 rope rock is in reach');
});

test('space rooms: every arena tier a round 1-5 can open in places three or more rocks inside reach', () => {
  const tiers = SWARM_ARENA_LADDER.filter((t) => t.waveMin <= 5);
  assert.ok(tiers.length >= 2, 'both space rooms are on the ladder');
  for (const tier of tiers) {
    const rocks = planOpeningThrowables({ anchor: { x: 0, z: 0 }, headingRad: 0, tier });
    assert.ok(rocks.length >= 3, `${tier.id}: ${rocks.length} opening rocks`);
    for (const rock of rocks) assert.ok(dist(rock, { x: 0, z: 0 }) <= ROPE_REACH_WU + 1e-6, `${tier.id} rock out of reach`);
  }
});
