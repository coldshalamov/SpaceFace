import test from 'node:test';
import assert from 'node:assert/strict';
import { createYardLayout } from '../src/features/shipbreakingYard/layouts.js';
import { freshYardState, createYardJob } from '../src/features/shipbreakingYard/model.js';

import { yardSortingShiftCloseout } from '../src/features/shipbreakingYard/guidance.js';
import { copy, okay, fixture } from './helpers/shipbreakingYardFixture.mjs';

test('two original sorting loads lead to a paid stopping point, not a compulsory heavy tow', async () => {
  const f = await fixture();
  try {
    okay(f.accept()); const job = f.job(), paid = job.paidCr;
    const deliverCommand = id => {
      const entity = f.body(id); f.receiver(entity); f.tow(entity);
      return f.owner.command({ actionId: 'deliver', moduleId: id, jobId: job.id, revision: f.s.shipbreakingYard.revision });
    };
    okay(f.disconnect()); okay(deliverCommand('engine'));
    let offer = f.offers.at(-1);
    assert.equal(offer.title, 'LARK · SORTING REFIT · WORK TICKET');
    assert.equal(offer.actions[0].moduleId, 'cargo');
    assert.doesNotMatch(offer.detail, /Sorting shift settled/);
    okay(f.disconnect('cargo-clamp')); okay(deliverCommand('cargo'));
    offer = f.offers.at(-1);
    assert.match(offer.detail, /Sorting shift settled/);
    assert.match(offer.detail, new RegExp(`${job.recoveredCr} cr earned against your ${paid} cr claim`));
    assert.equal(offer.actions[0].id, 'park');
    assert.equal(offer.actions.filter(a => a.id === 'park').length, 1);
    assert.deepEqual(offer.actions.filter(a => a.id === 'inspect-part').map(a => a.moduleId), ['frame', 'spar']);
    assert.equal(job.status, 'working'); assert.equal(f.s.shipbreakingYard.stats.completedJobs, 0);
    const credits = f.s.player.credits, earned = job.recoveredCr;
    okay(f.owner.command({actionId:'park', jobId:job.id, revision:f.s.shipbreakingYard.revision}));
    assert.equal(job.status, 'parked'); assert.equal(job.recoveredCr, earned); assert.equal(f.s.player.credits, credits);
    const restored = copy(job), layout = createYardLayout('lark', job.variant);
    assert.ok(yardSortingShiftCloseout(restored, layout), 'receipt-only closeout survives serialization without a new flag');
    okay(f.owner.resume(job.id, f.s.shipbreakingYard.revision));
    okay(f.owner.workTicket(job.id)); assert.match(f.offers.at(-1).detail, /Sorting shift settled/);
    assert.equal(f.s.player.credits, credits);
    okay(f.owner.inspectPart('spar', job.id));
    assert.ok(f.offers.at(-1).actions.some(a => a.id === 'disconnect'), 'heavier work remains available');
    const revision = f.s.shipbreakingYard.revision;
    assert.equal(f.owner.command({actionId:'deliver', moduleId:'cargo',jobId:job.id,revision}).ok, false);
    assert.equal(f.s.player.credits, credits);
  } finally { f.close(); }
});

test('closeout never equates lost parts, foreign receipts or historical heavy claims with a paid sorting shift', () => {
  const layout = createYardLayout('lark', 6), row = freshYardState(); row.anchor = {x:0,z:0};
  const job = createYardJob(row, 'lark'); job.status = 'working'; job.paidCr = 80;
  for (const id of ['engine','cargo']) Object.assign(job.modules[id], {status:'delivered',receipt:{jobId:job.id,moduleId:id,credits:50}});
  assert.ok(yardSortingShiftCloseout(job, layout));
  assert.equal(yardSortingShiftCloseout(job, createYardLayout('lark',0)), null);
  job.modules.cargo.status = 'lost'; assert.equal(yardSortingShiftCloseout(job,layout),null);
  job.modules.cargo.status = 'delivered'; job.modules.cargo.receipt.jobId = 'other'; assert.equal(yardSortingShiftCloseout(job,layout),null);
  job.modules.cargo.receipt.jobId = job.id; job.status = 'abandoned'; assert.equal(yardSortingShiftCloseout(job,layout),null);
});
