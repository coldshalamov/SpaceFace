import test from 'node:test';
import assert from 'node:assert/strict';
import { ContactKind, ObjectiveKind } from '../src/ai/contracts.js';
import { ActivityKind, RulesOfEngagement } from '../src/ai/doctrine.js';
import {
  CombatDoctrineId, CombatDoctrineRuntime, DOCTRINE_TELEGRAPH_TICKS,
} from '../src/ai/combatDoctrine.js';

// Bruiser (bruiser_brawler) flies brawler_commit: ingress -> engine_flare (cue, stamped
// firing corridor) -> commit (close burst). The corridor escape check runs only during
// the cue, so a side slip on the last cue tick must wave the run off before commit,
// while a straight held course reaches commit with the burst allowed. Geometry is fed
// to production doctrine; this test copies no corridor math.
const directive = {
  objective: { kind: ObjectiveKind.FOCUS, targetId: 1, reason: 'fixture', targetObserved: true },
  formation: { kind: 'wedge', slot: { x: 0, z: 0 }, velocity: { x: 0, z: 0 }, bound: 170, breakFormation: false },
};

function frame(x, z, vx = 0, vz = 0) {
  return {
    self: {
      id: 2, team: 1, pos: { x: 0, z: 0 }, vel: { x: 90, z: 0 }, rot: 0,
      activity: { kind: ActivityKind.ATTACK_RUN, reason: 'fixture', anchor: { x: 0, z: 0 }, leashRadius: 2600, startedTick: 0 },
      roe: RulesOfEngagement.WEAPONS_FREE,
    },
    contacts: [{
      id: 1, kind: ContactKind.SHIP, alive: true, valid: true, visible: true, ageTicks: 0,
      hostile: true, confidence: 1, threat: 0.9,
      pos: { x, z }, vel: { x: vx, z: vz },
      operationalMassBand: 'medium', mobilityBand: 'low', cargoBand: 'empty',
      tetherabilityBand: 'good', tags: [],
    }],
    events: [],
  };
}

const straight = () => frame(400, 0, -40, 0);
const slipped = () => frame(340, 340, 0, 60);

function bruiserRun(slip) {
  const runtime = new CombatDoctrineRuntime({ seed: 424 });
  const update = (tick, perception) => runtime.update({
    tick, entityId: 2, doctrineId: CombatDoctrineId.BRAWLER_COMMIT, perception, directive,
  });

  const cue = update(0, straight());
  assert.equal(cue.phase, 'engine_flare', 'bruiser telegraphs inside the run-in band');
  assert.equal(cue.fireWindow, false, 'no burst during the cue');
  const stamped = cue.aimCommit;
  assert.ok(stamped && Number.isFinite(stamped.bearing) && Number.isFinite(stamped.capRad),
    'engine_flare stamps the committed firing corridor');

  const lastCueTick = DOCTRINE_TELEGRAPH_TICKS - 1;
  const late = update(lastCueTick, slip ? slipped() : straight());
  if (slip) {
    assert.equal(late.phase, 'breakaway', 'side slip past the stamped arc waves the run off');
    assert.equal(late.outcome, 'corridor_escaped');
    assert.equal(late.fireWindow, false, 'cancelled run opens no close burst');
    assert.notEqual(late.allowedActionId, 'action_burst');
    assert.equal(late.aimCommit, null, 'egress drops the stamped corridor');
  } else {
    assert.equal(late.phase, 'engine_flare', 'held straight course is still on the cue at the last tick');
  }

  const settled = update(DOCTRINE_TELEGRAPH_TICKS, slip ? slipped() : straight());
  return settled;
}

test('bruiser: late side slip cancels the close burst, straight approach allows it', () => {
  const slippedRun = bruiserRun(true);
  assert.notEqual(slippedRun.phase, 'commit', 'slipped run never reaches commit');
  assert.equal(slippedRun.fireWindow, false);
  assert.notEqual(slippedRun.allowedActionId, 'action_burst');

  const straightRun = bruiserRun(false);
  assert.equal(straightRun.phase, 'commit', 'straight approach commits');
  assert.equal(straightRun.fireWindow, true, 'commit opens the gun window');
  assert.equal(straightRun.allowedActionId, 'action_burst', 'commit allows the close burst');
});
