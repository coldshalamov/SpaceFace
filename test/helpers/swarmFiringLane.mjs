import assert from 'node:assert/strict';

// Paired ordinary Hornets. The first wave is deliberately the same shot.
// A stationary gun should need to turn in R2. A ship stuck out of reach
// or an empty room that won't pay is a failed encounter, not pressure.
export function checkFiringLane(row) {
  assert.ok(row.waveShots > 0, 'the Hornet must fire');
  const tracking = row.turnAfter != null && row.wave > 1;
  if (row.wave === 1 || tracking) {
    assert.ok(row.alive && row.phase === 'cleanup', 'the shared opening and tracked rounds must clear');
    if (tracking) assert.ok(row.trackingStarted?.targetId != null, 'record the first actual target');
    return;
  }
  assert.equal(row.wave, 2, 'hold ends at the second encounter');
  assert.ok(row.waveHits > 0 && row.waveDamage > 0 && row.waveEnemyFire > 0, 'holding the lane must draw real fire and cost shield or hull');
  if (!row.alive) return;
  assert.equal(row.phase, 'active', 'the unturned gun cleared the second wave');
  assert.ok(row.remaining?.some(e => e.hull > 0 && Math.hypot(e.dx, e.dz) <= 400),
    'a live attacker must still be within reach, not stranded at a door');
}
