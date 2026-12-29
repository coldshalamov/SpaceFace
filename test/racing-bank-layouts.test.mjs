import test from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32 } from '../src/core/rng.js';
import { asteroidColliderRadius } from '../src/data/asteroidColliders.js';
import { LINE_TRIALS, LINE_TRIAL_PIN_RADIUS_WU } from '../src/data/lineTrials.js';
import { MASS_SEED_DEF } from '../src/data/massSeed.js';
import { ASTEROIDS, FIELDS } from '../src/data/mining.js';
import { RACING_CIRCUITS, practiceContractForLevel, racingOfferFor, racingSeedFor } from '../src/data/raceLevels.js';
import { RACING_SET_PIECES } from '../src/data/racingSetPieces.js';
import { SECTOR_BY_ID } from '../src/data/sectors.js';
import { createRacingSetPieces } from '../src/missions/racingSetPieces.js';
import { segmentProjection } from '../src/systems/racingGeometry.js';
import {
  clearsRacingCorridor, configureRacingCorridorSession, createRacingCorridorArranger, racingCorridorPlan,
} from '../src/world/racingCorridor.js';

// Feed controlled scatter into the real arranger with a fresh field budget.
// These streams isolate layout changes from unrelated draws in world generation.
function banksFor(level, seed) {
  const sector = { ...SECTOR_BY_ID.get(level.sectorId) };
  const rocks = [];
  const state = { world: { sectors: { [sector.id]: sector }, asteroidField: { rocks } },
    entityList: [], entities: new Map(), meta: { seed }, simTime: 0 };
  assert.equal(createRacingCorridorArranger(sector), null, 'ordinary Adventure keeps its own layout');
  configureRacingCorridorSession(state, true);
  const plan = racingCorridorPlan(sector.id);
  const global = p => ({ x: plan.origin.x + p.x, z: plan.origin.z + p.z });
  const active = { stations: sector.stations.map(row => ({ pos: global(row.pos) })) };
  const arranger = createRacingCorridorArranger(sector, { active });
  const tier = FIELDS[sector.tier] || FIELDS[3], rng = mulberry32(seed);
  const weight = sector.fields.reduce((sum, f) => sum + (f.countWeight || 1), 0);
  for (const field of sector.fields) {
    const legs = plan.layout.fields[field.id];
    assert.ok(legs?.length && legs.every(i => plan.segments[i]), field.id);
    const bank = arranger.createField(field);
    const count = field.count ?? Math.max(4, Math.round(tier.astCount * (field.countWeight || 1) / weight));
    const [lo, hi] = ASTEROIDS.find(row => row.id === field.type).sizeRange;
    const centre = global(field.center || { x: 0, z: 0 });
    for (let i = 0; i < count; i++) {
      const angle = rng() * Math.PI * 2, r = (field.clusterRadius || tier.clusterRadius) * Math.sqrt(rng());
      const input = { x: centre.x + r * Math.cos(angle), z: centre.z + r * Math.sin(angle) };
      const size = lo + rng() * (hi - lo), radius = asteroidColliderRadius(field.type, size);
      const pos = bank.place(input, size, i);
      assert.ok(clearsRacingCorridor(plan, pos, radius), field.id + ' blocks the grid or a leg');
      rocks.push({ pos, radius });
    }
  }
  assert.equal(arranger.summary().placed, rocks.length);
  return { plan, state, rocks, global };
}

function nearBankMarks(plan, rocks) {
  const marks = [];
  for (const rock of rocks) {
    let start = 0, nearest = Infinity, along = 0, leg;
    for (const [i, { a, b }] of plan.segments.entries()) {
      const { t, length, distance } = segmentProjection(rock.pos, a, b);
      if (distance < nearest) {
        nearest = distance;
        along = start + length * t;
        leg = i;
      }
      start += length;
    }
    if (nearest - rock.radius <= plan.halfWidthWU + 175) marks.push({ along, leg });
  }
  return marks.sort((a, b) => a.along - b.along);
}

for (const level of RACING_CIRCUITS) test(level.name + ' frames its hazards and return without blocking the course', () => {
  const defs = RACING_SET_PIECES[level.course.courseId];
  const approaches = (level.sectorHazards || []).map(row => row.gateIndex - 1);
  for (const event of [defs.crossing, defs.wave, defs.shutter]) if (event) approaches.push(event.legIndex);
  for (const seed of [racingSeedFor(practiceContractForLevel(level.id).id), 4242]) {
    const { plan, state, rocks } = banksFor(level, seed);
    const marks = nearBankMarks(plan, rocks);
    for (const leg of approaches) assert.ok(marks.some(row => row.leg === leg), 'unmarked hazard leg ' + leg);
    // Include the gap crossing the grid. Allow intentional acceleration straights,
    // but catch whole missing returns like the old 4,500+ WU Haumea gap.
    const lap = level.course.courseLengthWU;
    let previous = marks.at(-1).along - lap;
    for (const { along } of marks) {
      assert.ok(along - previous < lap / 5, 'unmarked stretch of ' + Math.round(along - previous) + ' WU');
      previous = along;
    }
    configureRacingCorridorSession(state, false);
    assert.equal(createRacingCorridorArranger(state.world.sectors[level.sectorId]), null);
  }
});

for (const trial of LINE_TRIALS) test(trial.name + ' leaves all three Pin centres clear of banks and named swing rocks', () => {
  const level = RACING_CIRCUITS.find(row => row.id === trial.levelId);
  const { state, rocks, global } = banksFor(level, racingSeedFor(trial.contractId));
  const helpers = { spawnEntity(spec) {
    const body = { ...spec, id: state.entityList.length + 1 };
    state.entityList.push(body);
    state.entities.set(body.id, body);
    return body;
  } };
  const mission = racingOfferFor(trial.contractId);
  mission.status = 'active';
  mission.params.raceMode = 'time-trial';
  const cues = createRacingSetPieces({ state, helpers }).update(mission);
  const anchors = cues.filter(cue => cue.kind === 'anchor');
  assert.equal(anchors.length, RACING_SET_PIECES[trial.courseId].anchors.length);
  for (const cue of anchors) {
    const rock = state.entities.get(cue.entityIds[0]);
    const gate = global(trial.gates[cue.gateIndex]);
    const pin = global(trial.anchors.find(row => row.gateIndex === cue.gateIndex));
    assert.ok((pin.x - gate.x) * (rock.pos.x - gate.x) + (pin.z - gate.z) * (rock.pos.z - gate.z) > 0,
      cue.name + ' should stay inside the swing');
  }
  for (const anchor of trial.anchors) {
    const pin = global(anchor);
    for (const body of [...rocks, ...state.entityList]) {
      const distance = Math.hypot(pin.x - body.pos.x, pin.z - body.pos.z);
      const radius = body.physicsBody?.radius ?? body.radius;
      assert.ok(distance - radius > MASS_SEED_DEF.stake.pickPad + LINE_TRIAL_PIN_RADIUS_WU,
        'a cast inside the ring would stake a body at gate ' + (anchor.gateIndex + 1));
    }
  }
});
