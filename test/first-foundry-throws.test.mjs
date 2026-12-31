// These same moves can be replayed without opening a game window.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openingFlight } from './helpers/swarmOpeningFlight.mjs';
import { flyCrucible } from './helpers/swarmCrucible.mjs';
import { INDUCTION_CRUCIBLE, SHIELD_BELL } from '../src/data/hazardTotems.js';
import { SWARM_DEFAULT_HULL_ID } from '../src/ui/crucibleLaunch.js';
import { CRUCIBLE_RUPTURE } from '../src/data/redBarrel.js';
import { PL66_TUNING } from '../src/systems/plants/pl66RedBarrels.js';

test('stand off and shoot: four hits can launch the idle Hornet without using the Rope', async () => {
  const { cut, cracks, burst, hurt, pilotSpeed } = await flyCrucible('shoot');
  assert.equal(cut, undefined);
  assert.equal(cracks, 1);
  assert.equal(burst.cause, 'shot');
  assert.equal(hurt, 0);
  assert.ok(pilotSpeed > 25);
});

test('one shot, swing, cut: the cracked pot flies loose and a hard impact pays for the pack', async () => {
  const { cut, burst, hurt, paid } = await flyCrucible('crack');
  assert.ok(cut && burst?.tick > cut + 12, 'there is time to see the throw travel');
  assert.equal(burst.cause, 'impact');
  assert.ok(burst.gap >= CRUCIBLE_RUPTURE.safeTow);
  assert.equal(hurt, 0);
  assert.ok(paid >= 2, 'the pilot earned several kills with a single shot');
});

test('boost with the caught length: the pot goes off under tow and the pilot clears the burn', async t => {
  const { cut, burst, hurt } = await flyCrucible('rush');
  t.diagnostic(JSON.stringify({ burst, hurt }));
  assert.equal(cut, undefined);
  assert.equal(burst.cause, 'impact');
  assert.ok(burst.gap >= CRUCIBLE_RUPTURE.safeTow);
  assert.equal(hurt, 0);
});

test('reel in during the same boost: the pilot is inside the blast and spends shield', async t => {
  const { cut, burst, hurt } = await flyCrucible('short');
  t.diagnostic(JSON.stringify({ burst, hurt }));
  assert.equal(cut, undefined);
  assert.equal(burst.cause, 'impact');
  assert.ok(burst.gap < CRUCIBLE_RUPTURE.safeTow);
  assert.ok(hurt > 0 && hurt <= PL66_TUNING.ownDamageCap);
});

test('an unprimed throw can miss and keep flying without an automatic hit or detonation', async () => {
  const { cut, burst, intact, paid } = await flyCrucible('miss');
  assert.ok(cut && intact);
  assert.equal(burst, undefined);
  assert.equal(paid, 0);
});

test('the loose crate gives the same directional release cues on the opposite swing', async () => {
  const { cut, speed } = await flyCrucible('crate');
  assert.ok(cut && speed > 80);
});

test('a straight tow through the pack sets ships burning without firing', async () => {
  const { cut, burst, burnHits } = await flyCrucible('tow');
  assert.equal(cut, undefined);
  assert.equal(burst, undefined);
  assert.ok(burnHits > 0);
});

for (const play of ['throw', 'big']) test(`a straight fling keeps burning after the cut in ${play === 'big' ? 'Big Swarm' : 'Swarm'}`, async () => {
  const { cut, lastWake, firstBurn, burnHits, lightBurnKills } = await flyCrucible(play);
  assert.ok(lastWake > cut + 20 && lastWake <= cut + INDUCTION_CRUCIBLE.charged.pointLifetimeTicks);
  assert.ok(firstBurn > cut);
  assert.ok((play === 'big' ? lightBurnKills : burnHits) > 0, 'the pilot gets the fire damage even after the throw');
});

for (const [wave, spot] of [[2, 'bell_apron'], [3, 'gravity_apron']]) {
  for (const hullId of [SWARM_DEFAULT_HULL_ID, 'ship_hornet']) test(`round ${wave} puts ${spot} within one F of ${hullId}`, async t => {
    const { state, pilot, hold, up, step, close } = await openingFlight({ production: true, wave, hullId });
    t.after(close);
    const body = state.entityList.find(e => e.alive && e.data?.hazardTotemSpot === spot);
    const gap = Math.hypot(body.pos.x - pilot.pos.x, body.pos.z - pilot.pos.z);
    assert.ok(gap > pilot.radius + body.radius && gap < 150);
    if (wave === 2) {
      assert.ok(gap - pilot.radius > SHIELD_BELL.dormant.reachWu, 'no free cover at rest');
      assert.ok(gap + pilot.radius <= SHIELD_BELL.charged.reachWu, 'one catch covers the whole starter');
    }
    hold('KeyF', body.pos);
    step();
    up('KeyF');
    step();
    assert.equal(state.player.tether?.targetId, body.id);
  });
}
