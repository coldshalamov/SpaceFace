// Same stock Hornet, same full party, same court. Inputs and the flight clock
// are the only things this comparison moves.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openingFlight } from './helpers/swarmOpeningFlight.mjs';
import { INDUCTION_CRUCIBLE, SHIELD_BELL } from '../src/data/hazardTotems.js';
import { CRUCIBLE_RUPTURE, firePotDamage } from '../src/data/redBarrel.js';
import { PL66_DETONATED_EVENT, PL66_TUNING } from '../src/systems/plants/pl66RedBarrels.js';

async function swing(t, { crate = false, prime = false, boost = false } = {}) {
  const { state, bus, pilot, aimAt, hold, tap, up, send, step, close } = await openingFlight({ production: true });
  t.after(close);
  const target = state.entityList.find(e => e.alive && (crate
    ? e.data?.propRole === 'spill_crate' : e.data?.hazardTotemSpot === 'fire_wing_west'));
  const throws = [], cues = [], trails = [];
  let cut, burst, hurt = 0, paid = 0, cracks = 0;
  bus.on('massline:throw', e => throws.push(e));
  bus.on('tether:cut', e => {
    if (e.targetId === target.id) cut = { tick: state.tick, x: target.vel.x, z: target.vel.z };
  });
  bus.on('audio:cue', e => {
    if (e.id === 'massline.throw') cues.push(e);
    if (e.id === 'sfx_crucible_crack') cracks++;
  });
  bus.on('presentation:vfxCue', e => { if (e.id === 'massline.throw') trails.push(e); });
  bus.on('combat:damage', e => {
    if (e.targetId === pilot.id) hurt += (e.hullDamage || 0) + (e.shieldDamage || 0);
  });
  bus.on(PL66_DETONATED_EVENT, e => {
    if (e.barrelId !== target.id) return;
    burst = { tick: state.tick, cause: e.cause, gap: Math.hypot(e.pos.x - pilot.pos.x, e.pos.z - pilot.pos.z) };
  });
  bus.on('run:awarded', e => { if (e.reason === 'kill') paid++; });
  const driveAt = prime ? 27 : 0;
  const cutAt = crate ? 80 : prime ? 112 : 82;
  for (let i = 0; i < 220 && state.run.phase === 'active'; i++) {
    if (i === 0) hold('KeyF', target.pos);
    if (i === 1) {
      up('KeyF');
      assert.equal(state.player.tether?.targetId, target.id);
    }
    if (prime && (i === 2 || i === 6)) {
      send({ type: i === 2 ? 'mousedown' : 'mouseup', button: 0, cursorWorld: aimAt(target.pos) });
    }
    if (i === driveAt) {
      if (prime) {
        assert.equal(cracks, 1);
        assert.ok(firePotDamage(target) >= CRUCIBLE_RUPTURE.primeDamage);
        assert.ok(firePotDamage(target) < CRUCIBLE_RUPTURE.burstDamage);
      }
      hold('KeyW');
      hold(crate ? 'KeyA' : 'KeyD');
      if (boost) hold('ShiftLeft');
    }
    if (i === cutAt && target.alive) tap('KeyF', target.pos);
    step();
    if (burst && state.tick - burst.tick > 6) break;
    if (crate && cut) break;
  }
  if (cut) {
    assert.equal(throws.length, 1);
    assert.equal(cues.length, 1);
    assert.equal(trails.length, 1);
    const [fling] = throws;
    assert.equal(fling.payloadId, target.id);
    assert.equal(fling.physicsEarned, true);
    assert.deepEqual(fling.impulses, []);
    assert.equal(fling.exitSpeed, Math.hypot(cut.x, cut.z));
    assert.equal(trails[0].direction, Math.atan2(cut.z, cut.x));
  }
  t.diagnostic(JSON.stringify({ speed: throws[0]?.exitSpeed, freeTicks: burst && cut && burst.tick - cut.tick,
    burst, hurt, paid }));
  return { target, cut, burst, hurt, paid, throws };
}

test('one shot, swing, cut: the cracked pot flies loose and a hard impact pays for the pack', async t => {
  const { cut, burst, hurt, paid } = await swing(t, { prime: true });
  assert.ok(cut && burst?.tick > cut.tick + 12, 'there is time to see the throw travel');
  assert.equal(burst.cause, 'impact');
  assert.ok(burst.gap >= CRUCIBLE_RUPTURE.safeTow);
  assert.equal(hurt, 0);
  assert.ok(paid >= 2, 'the pilot earned several kills with a single shot');
});

test('an early boost breaks the same primed load short and costs shield before the cut', async t => {
  const { cut, burst, hurt, throws } = await swing(t, { prime: true, boost: true });
  assert.equal(cut, undefined);
  assert.equal(throws.length, 0);
  assert.equal(burst.cause, 'impact');
  assert.ok(burst.gap < CRUCIBLE_RUPTURE.safeTow);
  assert.ok(hurt > 0 && hurt <= PL66_TUNING.ownDamageCap);
});

test('an unprimed throw can miss and keep flying without an automatic hit or detonation', async t => {
  const { cut, burst, target, paid } = await swing(t);
  assert.ok(cut && target.alive);
  assert.equal(burst, undefined);
  assert.equal(paid, 0);
});

test('the loose crate gives the same directional release cues on the opposite swing', async t => {
  const { cut, throws } = await swing(t, { crate: true });
  assert.ok(cut && throws[0].exitSpeed > 80);
});

for (const big of [false, true]) test(`a straight fling keeps burning after the cut in ${big ? 'Big Swarm' : 'Swarm'}`, async t => {
  const { state, pilot, hold, up, tap, step, close, bus } = await openingFlight({ production: true, big });
  t.after(close);
  const pot = state.entityList.find(e => e.alive && e.data?.hazardTotemSpot === 'fire_wing_west');
  let cut, lastWake, firstBurn, hits = 0;
  bus.on('massline:throw', e => { if (e.payloadId === pot.id) cut = state.tick; });
  bus.on('hazard:fireWake', e => { if (e.entityId === pot.id && e.points.length) lastWake = e.points.at(-1).tick; });
  bus.on('combat:damage', e => {
    if (!big && cut && e.attackerId === pilot.id && e.origin?.kind === 'status' && e.hullDamage > 0) {
      firstBurn ??= state.tick;
      hits++;
    }
  });
  bus.on('light:killed', e => {
    for (const row of e.rows) if (big && cut && row.credited && row.cause === 'fire') {
      firstBurn ??= state.tick;
      hits++;
    }
  });
  hold('KeyF', pot.pos);
  hold('KeyW');
  for (let i = 0; i < 313 && state.run.phase === 'active'; i++) {
    if (i === 1) up('KeyF');
    if (i === 162) tap('KeyF', pot.pos);
    step();
  }
  t.diagnostic(JSON.stringify({ cut, lastWake, firstBurn, hits }));
  assert.ok(lastWake > cut + 20 && lastWake <= cut + INDUCTION_CRUCIBLE.charged.pointLifetimeTicks);
  assert.ok(firstBurn > cut && hits > 0, 'the pilot gets the fire damage even after the throw');
});

for (const [wave, spot] of [[2, 'bell_apron'], [3, 'gravity_apron']]) {
  test(`round ${wave} puts ${spot} within a single F from the start`, async t => {
    const { state, pilot, hold, up, step, close } = await openingFlight({ production: true, wave });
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
