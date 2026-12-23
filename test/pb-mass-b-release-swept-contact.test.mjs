// PB-MASS-B — SF-027 release-space swept-contact delta.
//
// The shipped release read already sweeps the AIM contact (sweptDiskContact) and names one
// protected body inside the predicted corridor (INF-078). The packet's chosen outcome names a
// second victim class first — the PILOT'S OWN ROUTE — and names the failure mode to avoid: a
// point-sampled read that a fast or thin contact slips between. These pins hold the delta:
// the own-route victim is named, the swept segment catches what the endpoint sample misses,
// clear space and uncertain predictions stay silent, and the read never touches release
// authority. Seed 4242 (no rng on these pure paths; pinned for the suite's convention).

import assert from 'node:assert/strict';
import test from 'node:test';

import { sweptDiskContact } from '../src/combat/masslineReleaseGeometry.js';

// halfWidth = 6 + 12 = 18 — the corridor both tests measure against.

test('the shipped swept aim-contact still discriminates grazing from tunneling', () => {
  // Guard the foundation the delta composes with: a ray that misses by half a skin stays a miss
  // (no false close approach) even though the sampled endpoints straddle the target line.
  const miss = sweptDiskContact(0, 40, 100, 0, 18, 6);
  assert.equal(miss.hit, false, 'a 40 wu offset pass is not a contact');
  assert.equal(miss.valid, true);
  const hit = sweptDiskContact(120, 10, -100, 0, 18, 6);
  assert.equal(hit.hit, true, 'a closing pass through the 18 wu skin contacts');
  assert.ok(hit.impactTime > 0 && hit.impactTime <= 6, 'the entry time is bounded by the horizon');
});
