// Adventure save/load custody for the Helios–Tethys chain, through the production save owner,
// entity allocator and lane owner. The lane's live beacons and haulers are saved rows, so a
// Continue hands back the chain as it was instead of an empty lane that only re-materializes at
// the calendar owner's next 30-tick run, one beacon per run, under new ids.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';
import { buildLaneGeometry, LANE_HELIOS_TETHYS } from '../src/data/travelLaneRoutes.js';
import { placeEntity } from '../src/sim/runtime/simScenarioDriver.js';

const SEED = 73311;
const GEOMETRY = buildLaneGeometry(LANE_HELIOS_TETHYS);
// The lane owner runs on the calendar clock, once every 30 ticks. Two periods cover a run on
// either side of a load, which is where a lost body or a twin would show.
const TWO_CALENDAR_RUNS = 62;
const round = (v) => Math.round(v * 1e4) / 1e4;

// The chain's own bodies, by the identity the lane owner stamps on them: a beacon or hauler of
// the Helios–Tethys lane. Numeric ids are allocator state the sector rebuild may consume first,
// so they are not what "the same chain" means.
const isLaneBody = (e) => e.alive !== false && e.data?.laneId === LANE_HELIOS_TETHYS.id
  && (e.type === 'beacon' ? Number.isInteger(e.data.laneBeaconIndex)
    : e.type === 'freighter' && Number.isInteger(e.data.laneTrafficIndex));

function laneBodies(state) {
  return state.entityList
    .filter(isLaneBody)
    .map((e) => ({
      kind: e.type, index: e.data.laneBeaconIndex ?? e.data.laneTrafficIndex,
      x: round(e.pos.x), z: round(e.pos.z), rot: round(e.rot || 0),
      persistent: e.flags?.persistent === true,
    }))
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.index - b.index);
}

test('the lane chain survives Continue like uninterrupted play, on a first and a repeat load', async (t) => {
  process.env.SPACEFACE_PLAYER_STORE_DIR = '';
  const host = await bootSimHost({ seed: SEED, boot: { kind: 'adventure', opts: { seed: SEED } } });
  t.after(() => host.dispose());
  await host.enterFlight({ steps: 0 });
  // Put the pilot between the first two chain beacons: inside materialization range, clear of
  // every body, so nothing here depends on a contact resolving the same way twice.
  const [first, second] = GEOMETRY.beacons;
  placeEntity(host.state.entities.get(host.state.playerId),
    (first.pos.x + second.pos.x) / 2, (first.pos.z + second.pos.z) / 2, 0);
  await host.step(TWO_CALENDAR_RUNS);

  const save = host.registry.get('save');
  const atSave = laneBodies(host.state);
  assert.ok(atSave.some((b) => b.kind === 'beacon'), 'no chain beacon materialized to save');
  assert.ok(atSave.some((b) => b.kind === 'freighter'), 'no lane hauler materialized to save');
  const envelope = save.serialize('quick');
  assert.equal(envelope.data.entities.persistent.filter(isLaneBody).length, atSave.length,
    'lane bodies are saved rows');

  // Uninterrupted play from the save instant: what a correct Continue must reproduce.
  await host.step(TWO_CALENDAR_RUNS);
  const straightLater = laneBodies(host.state);
  assert.ok(straightLater.length > atSave.length, 'the chain never grew, so this proves nothing about twins');

  for (const continuation of ['first Continue', 'repeat Continue']) {
    const reload = await host.reload(envelope, 'test');
    assert.equal(reload.ok, true, `${continuation}: the envelope was refused`);
    assert.deepEqual(laneBodies(host.state), atSave, `${continuation}: the chain is not handed back as saved`);
    await host.step(TWO_CALENDAR_RUNS);
    assert.deepEqual(laneBodies(host.state), straightLater, `${continuation}: the chain parted from uninterrupted play`);
  }
  // Lane furniture stays transient: it must not outlive the sector the way a durable actor does.
  assert.ok(laneBodies(host.state).every((b) => b.persistent === false), 'a lane body was restored persistent');
});
