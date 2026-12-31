import assert from 'node:assert/strict';
import test from 'node:test';
import { E_CRASH } from '../src/core/battle/battleLayout.js';
import { readKickStamp } from '../src/combat/impulseKernel.js';
import { WHIP_IMPACT_SOLID } from '../src/systems/masslineImpacts.js';
import { swingsWithCrane } from '../src/systems/collisionConsequences.js';
import { mining } from '../src/systems/mining.js';
import { tumbleStates } from '../src/systems/tumbleStates.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { boxFight, REEL, MIND } from './helpers/swarmBoxFight.mjs';
import { lineFight } from './helpers/swarmLineFight.mjs';

const CRANE = 'rigger_crane';

// Catch a Wasp, let the winch take up the slack, then fly a clockwise arc.
// Place a Reaver across the leading edge or the middle of the Wasp's path.
async function swing(t, row, crane, move) {
  const h = await boxFight(t, 29, crane ? [REEL, REEL, CRANE] : [REEL, REEL]);
  const { sim, state } = h;
  h.fullWasp(150, 0);
  const ball = h.catchAt(150, 0);
  assert.equal(ball.type, 'ship');
  const attachment = state.player.tether.attachmentId;
  sim.runTicks(50);
  h.down('KeyW');
  h.down('KeyD');
  const incoming = move === 'incoming';
  const early = incoming || move === 'glance' || move === 'solid';
  sim.runTicks(early ? (row && move === 'solid' ? 48 : 47) : 96);
  const angle = Math.atan2(ball.vel.z, ball.vel.x) + (row ? 0 : move === 'glance' ? 0.28 : 0.2);
  const x = early ? ball.pos.x + 26 * Math.cos(angle) : move === 'miss' ? 160 : 62;
  const z = early ? ball.pos.z + 26 * Math.sin(angle) : 134;
  const vx = incoming ? -120 * Math.cos(angle) : 0, vz = incoming ? -120 * Math.sin(angle) : 0;
  assert.equal(swingsWithCrane(state, ball), crane);
  assert.equal(swingsWithCrane(state, { ...ball, occupantGeneration: ball.occupantGeneration + 1 }), false);
  const enemyId = 'reaver_pirate', contacts = [];
  let victim, world, drain;
  if (row) {
    assert.ok(sim.helpers.pack.spawn({ enemyId, swarm: true, x, z, vx, vz }));
    // Read the first crash before a following tick can add another scrape.
    world = sim.registry.get('battle')._ensureTable().world;
    drain = world.drain;
    world.drain = visit => drain((...args) => {
      if (args[0] === E_CRASH) contacts.push(args[6]);
      visit(...args);
    });
  } else {
    victim = h.fullEnemy(enemyId, x, z);
    if (incoming) {
      Object.assign(victim.vel, { x: vx, z: vz });
      sim.bus.on('physics:impact', e => {
        assert.equal(e.causalActorId, victim.id);
        contacts.push(e.preSolveClosingSpeed);
      });
    }
    sim.bus.on('tether:whipImpact', e => {
      assert.equal(incoming, false);
      assert.equal(e.targetId, ball.id);
      assert.equal(e.victimId, victim.id);
      contacts.push(e.relSpeed);
    });
  }
  try {
    for (let i = 0; i < 30 && !contacts.length; i++) {
      if (move === 'cut' && i === 8) h.down('KeyF');
      sim.step();
    }
  } finally {
    if (row) world.drain = drain;
  }
  assert.equal(state.player.tether.active, move !== 'cut');
  if (move !== 'cut') assert.equal(state.player.tether.attachmentId, attachment);
  assert.ok(ball.alive);
  const hits = h.hits.filter(([id]) => id === victim?.id);
  if (!row && !incoming && contacts.length) {
    assert.equal(hits.length, 1);
    assert.deepEqual(hits[0].slice(1, 3), [h.player.id, 'craft']);
  }
  const hull = row ? world.body.HULL[0] : victim.hull;
  const shield = row ? world.body.SHIELD[0] : victim.shield;
  return { contacts, recoil: ball.hullMax - ball.hull, hull, shield, kills: h.awards.length };
}

for (const row of [true, false]) {
  const kind = row ? 'Blood' : 'full';
  test(`Crane adds weight to a solid swing into a ${kind} Reaver, with no extra recoil`, async t => {
    for (const move of ['solid', 'fast']) {
      const plain = await swing(t, row, false, move);
      const heavy = await swing(t, row, true, move);
      assert.equal(plain.contacts.length, 1);
      assert.ok(plain.contacts[0] >= WHIP_IMPACT_SOLID);
      assert.deepEqual(heavy.contacts, plain.contacts);
      assert.equal(heavy.recoil, plain.recoil);
      if (row) {
        assert.ok(plain.shield < 50);
        assert.ok(Math.abs((50 - heavy.shield) - 2 * (50 - plain.shield)) < 0.001);
      } else {
        assert.ok(plain.recoil > 0 && plain.hull > heavy.hull);
        assert.equal(heavy.hull === 0, move === 'fast');
      }
      assert.equal(heavy.kills, heavy.hull === 0 ? 1 : 0);
    }
  });

  test(`Crane leaves a ${kind} glance, defensive hit, cut and miss alone`, async t => {
    for (const move of ['glance', 'incoming', 'cut', 'miss']) {
      const plain = await swing(t, row, false, move);
      assert.deepEqual(await swing(t, row, true, move), plain);
      assert.equal(plain.kills, 0);
      if (move === 'glance') {
        assert.equal(plain.contacts.length, 1);
        assert.ok(plain.contacts[0] >= WHIP_IMPACT_SOLID - 4 && plain.contacts[0] < WHIP_IMPACT_SOLID);
        assert.ok(plain.shield < 50 && plain.shield > 0);
      } else if (move === 'miss') {
        assert.deepEqual(plain.contacts, []);
        assert.equal(plain.shield, 50);
      } else if (!row || move === 'incoming') assert.ok(plain.contacts[0] > WHIP_IMPACT_SOLID);
    }
  });

  test(`earned Pile Driver sends one ${kind} Wasp wreck ahead through a second moving Wasp`, async t => {
    const shield = 'juggernaut_shield';
    const hand = ['conjurer_pin_rank', shield, shield, shield, MIND, MIND];
    for (const earned of [false, true]) {
      const h = await lineFight(t, 2, earned ? [...hand, 'evolution_pile_driver'] : hand,
        { beforeContact: [tumbleStates], afterRope: [masslineThrow, mining] });
      (row ? h.spawn : h.fullWasp)(85, 0);
      h.spawn(270, 9); // out of the pilot's own reach until after the count
      h.down('KeyW');
      h.down('ShiftLeft');
      h.sim.runTicks(30);
      const pieces = [...h.state.entities.values()].filter(e =>
        e.type === 'wreck' && readKickStamp(e, h.state)?.record.tag === 'pilot_pile_driver');
      assert.equal(pieces.length, earned ? 1 : 0);
      if (earned) assert.ok(pieces[0].vel.x > h.player.vel.x);
      h.sim.runTicks(16);
      assert.ok(h.player.pos.x < 240);
      assert.deepEqual(h.deaths.filter(k => k.how === 'thrown').map(k => k.credited), earned ? [true] : []);
    }
  });
}
