import test from 'node:test';
import assert from 'node:assert/strict';
import { PALLAS_SEAM as seam } from '../src/data/pallasSeamWork.js';
import { RECORD_KIND, stableRecordId } from '../src/world/worldRecordIdentity.js';
import {
  captureFieldResourceBody, createEmptyResourceBodyBag, resourceBodyHasActiveBooking, retireResourceBody,
} from '../src/world/resourceBodyRecords.js';

function booking(sourceSeed = null) {
  const seed = 4242;
  const bag = createEmptyResourceBodyBag();
  const rock = captureFieldResourceBody({ simTime: 30 }, {
    type: 'asteroid', homeSectorId: seam.sector, pos: { x: -20789.5, z: 19690.4 }, radius: 14,
    data: { fieldId: seam.field, asteroidSlotId: '9', oreHP: 404, oreHPMax: 404, sourceSeed },
  }, bag);
  bag.byId[rock.recordId] = rock;
  const worldRecordId = stableRecordId(seed, seam.sector, RECORD_KIND.CONVOY, 'pallas:activity:' + seam.miner);
  const job = { id: 'job:' + worldRecordId, kind: 'miner', phase: 'transit',
    payload: { pallasSeamSource: rock.recordId, pallasSeamSourceSeed: sourceSeed, pallasSeamWaiting: false } };
  const entry = { job, kind: job.kind, worldRecordId, sectorId: seam.sector };
  const opts = { seed, npcJobs: { byId: { [job.id]: entry } }, authoritativeRetirement: true };
  return { bag, rock, opts, job, entry };
}

test('an untouched Independent Seam booking survives compaction only while the saved miner holds it', () => {
  for (const sourceSeed of [null, 873]) {
    const { bag, rock, opts, job } = booking(sourceSeed);
    const before = structuredClone(rock);
    for (const phase of ['commission', 'transit', 'approach', 'work', 'flee']) {
      job.phase = phase;
      assert.equal(resourceBodyHasActiveBooking(bag, rock, opts), true, phase);
      assert.equal(retireResourceBody(bag, rock.recordId, opts).retired, false);
    }
    assert.deepEqual(rock, before, 'the booking must not become a permanent rock flag');
    delete opts.npcJobs.byId[job.id];
    assert.equal(resourceBodyHasActiveBooking(bag, rock, opts), false);
    assert.equal(retireResourceBody(bag, rock.recordId, opts).retired, true);
  }
});

test('a retired, mismatched or replayed Pallas job cannot pin a fresh stock body', () => {
  for (const change of [
    ({ opts }) => { opts.seed++; },
    ({ opts }) => { delete opts.seed; },
    ({ job }) => { job.phase = 'complete'; },
    ({ job }) => { job.corrupt = true; },
    ({ job }) => { job.kind = 'surveyor'; },
    ({ job }) => { job.payload.pallasSeamUnavailable = true; },
    ({ job }) => { job.payload.pallasSeamFinished = true; },
    ({ job }) => { job.payload.pallasSeamWaiting = true; },
    ({ job }) => { job.payload.pallasSeamSource = 'rb_retired'; },
    ({ job }) => { job.payload.pallasSeamSourceSeed = 13; },
    ({ job }) => { delete job.payload.pallasSeamSourceSeed; },
    ({ entry }) => { entry.transient = true; },
    ({ entry }) => { entry.sectorId = 'sector_ceres_belt'; },
    ({ entry, job, opts }) => {
      entry.worldRecordId = stableRecordId(opts.seed, seam.sector, RECORD_KIND.CONVOY, 'pallas:activity:' + seam.surveyor);
      job.id = 'job:' + entry.worldRecordId;
      opts.npcJobs.byId = { [job.id]: entry };
    },
    ({ rock }) => { rock.fieldId = 'f_pallas_2'; },
    ({ rock }) => { rock.slotId = '8'; },
    ({ rock }) => { rock.outcome = 'depleted'; },
    ({ rock }) => { rock.outcome = 'destroyed'; },
  ]) {
    const fixture = booking();
    change(fixture);
    const { bag, rock, opts } = fixture;
    assert.equal(resourceBodyHasActiveBooking(bag, rock, opts), false, String(change));
  }
});
