import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameState } from '../src/core/gameState.js';
import { resolveMapOpenTarget, commitCoursePayload, missionMapGeometry } from '../src/ui/chart/chartScreen.js';

// The towable 47-A sample body (fh2-content-47a-sample-body) replaced the mined field rock:
// the chart's 47-A marker and selection point sit on the body being towed, not on the rock
// it was cut from. The intent below is the shape the Mission Log producer sends (its pos is
// still the live rock fix); the resolver must answer with the body regardless.

function fixture() {
  const state = createGameState(4242);
  state.world.currentSectorId = 'sector_helios_prime';
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, data: {} };
  state.playerId = player.id;
  const rock = { id: 901, type: 'asteroid', alive: true, pos: { x: 658, z: -236 },
    data: { fieldId: 'f_helios_starter', asteroidSlotId: 'rim-slot', activityObjectSlotId: 'rim-slot' } };
  const body = { id: 902, type: 'wreck', alive: true, pos: { x: 1240, z: -480 },
    data: { contract47aSample: true, missionTag: 'm-47a', tetherable: true, scanLabel: '47-A sample' } };
  for (const e of [player, rock, body]) state.entities.set(e.id, e);
  state.entityList = [player, rock, body];
  const mission = { id: 'm-47a', status: 'active', type: 'salvage_retrieval',
    storyTag: 'campaign47a:b0:recovery', destSectorId: 'sector_helios_prime', destStationId: 'station_helios',
    params: { contractId: '47-A', sampleRecovered: false,
      samplePos: { ...rock.pos },
      sampleSource: { sectorId: 'sector_helios_prime', fieldId: 'f_helios_starter',
        slotId: 'rim-slot', resourceSlotId: 'rim-slot' },
      sampleBodyPos: { ...body.pos } } };
  state.missions.active = [mission];
  state.ui.trackedMissionId = mission.id;
  const intent = { focus: 'local', selectionTarget: '47a-recovery-fix', missionId: mission.id,
    sectorId: mission.destSectorId, pos: { ...rock.pos } };
  return { state, mission, rock, body, intent };
}

test('the 47-A chart selection and sample mark sit on the towable body, not the field rock', () => {
  const { state, mission, rock, body, intent } = fixture();
  const selected = resolveMapOpenTarget(state, intent);
  assert.equal(selected.missionFix, true);
  assert.deepEqual({ x: selected.x, z: selected.z }, body.pos, 'selection point is the live sample body');
  assert.notDeepEqual({ x: selected.x, z: selected.z }, rock.pos, 'never the rock the sample was cut from');
  assert.equal(selected.targetEntityId, body.id, 'the mark binds the body itself');
  assert.equal(selected.recoverySource, undefined, 'no rock recovery binding rides a body-bound mark');

  const sampleMark = missionMapGeometry(state, mission).find((p) => p.kind === 'sample');
  assert.deepEqual({ x: sampleMark.x, z: sampleMark.z }, body.pos, 'the secondary sample mark is on the body too');

  const payload = commitCoursePayload(state, selected);
  assert.ok(payload, 'a course can be plotted to the body-bound mark');
  assert.deepEqual(payload.pos, body.pos);
  assert.equal(payload.targetEntityId, body.id);
  assert.equal(payload.missionId, mission.id);
  assert.equal(payload.contract47aSample, true);
});

test('Track refreshes the selected sample before committing and rejects a stale tow', () => {
  const { state, mission, body, intent } = fixture();
  const selected = resolveMapOpenTarget(state, intent);
  body.pos.x += 200;
  const sample = missionMapGeometry(state, mission).find(p => p.kind === 'sample');
  assert.equal(sample.x, body.pos.x, 'the moving mark and the course point at the same hull');
  assert.deepEqual(commitCoursePayload(state, selected).pos, body.pos);
  mission.params.sampleRecovered = true;
  assert.equal(commitCoursePayload(state, selected), null, 'hand-in ends the recovery action');
  mission.params.sampleRecovered = false;
  mission.params.blackLineTug = { phase: 'lost' };
  assert.equal(commitCoursePayload(state, selected), null, 'a lost sample cannot be tracked');
  delete mission.params.blackLineTug;
  body.data.missionTag = 'other-job';
  assert.equal(commitCoursePayload(state, selected), null, 'a different mission cannot inherit the mark');
  body.data.missionTag = mission.id;
  body.alive = false;
  assert.equal(commitCoursePayload(state, selected), null, 'the old live mark cannot become a stale coordinate');
});

test('without the live body in view, the mark stays at the saved sample-body fix', () => {
  const { state, rock, body, intent } = fixture();
  state.entities.delete(body.id);
  state.entityList = state.entityList.filter((e) => e.id !== body.id);
  const selected = resolveMapOpenTarget(state, intent);
  assert.equal(selected.missionFix, true);
  assert.deepEqual({ x: selected.x, z: selected.z }, body.pos,
    'the owner-saved body location (refreshed as it is towed) is the mark');
  assert.notDeepEqual({ x: selected.x, z: selected.z }, rock.pos);
  assert.ok(selected.targetEntityId == null, 'no live body, no entity bind');
  assert.deepEqual(commitCoursePayload(state, selected).pos, body.pos, 'an explicitly selected saved fix remains usable');
});
