import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { ships, makeShipEntitySpec } from '../src/systems/ships.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { combat } from '../src/systems/combat.js';
import { economy } from '../src/systems/economy.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { shipbreakingYard } from '../src/features/shipbreakingYard/runtime.js';
import { SHIPBREAKING_YARD_SITE as SITE, createYardLayout } from '../src/features/shipbreakingYard/layouts.js';
import { shipbreakingDecisionSpec } from '../src/features/shipbreakingYard/presentation.js';
import { normalizeYardState, freshYardState, createYardJob } from '../src/features/shipbreakingYard/model.js';
import { serializeShipbreakingYardSteps, restoreShipbreakingYardSteps, afterContinueShipbreakingYard } from '../src/features/shipbreakingYard/save.js';
import { DT, copy, okay, fixture } from './helpers/shipbreakingYardFixture.mjs';

test('first unclaimed LARK exposes a light sorting motor and actual starter pilot inputs earn one paid handover', async () => {
  const sim = createSimulation({ seed: 1, systems: [ships, economy, flightV3, physics, combat, tetherGameplay, shipbreakingYard] });
  const s = sim.state, native = sim.registry.get('physics'), yard = sim.registry.get('shipbreakingYard');
  try {
    const anchor = { x: 500, z: 500 }, start = { x: 470, z: 500 };
    const receiver = { x: anchor.x + SITE.receiverOffset.x, z: anchor.z + SITE.receiverOffset.z };
    const range = Math.hypot(receiver.x - start.x, receiver.z - start.z);
    const dir = { x: (receiver.x - start.x) / range, z: (receiver.z - start.z) / range };
    const heading = Math.atan2(dir.z, dir.x), limit = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
    s.mode = 'flight'; s.world.currentSectorId = SITE.sectorId; s.settings.gameplay.physicsBackend = 'rapier-dynamic';
    s.ui.docked = false; s.ui.screenStack = []; sim.registry.get('ships').newGame();
    const player = sim.spawn(makeShipEntitySpec('ship_kestrel', { isPlayer: true, player: s.player,
      pos: { x: start.x + dir.x * 48, z: start.z + dir.z * 48 }, fittings: [] }));
    player.rot = heading; // Initial fixture heading, before native admission. No later body-pose writes.
    s.playerId = player.id; sim.registry.get('economy').grantCredits(1000, 'yard-native-pilot-fixture');
    s.input = { moveZ: 0, moveX: 0, turnIntent: 0, brake: false, boost: false,
      aimWorld: { ...start }, aimIntentActive: true, actions: {} };
    okay(yard.discover({ anchor })); assert.equal(await native.prepareBackend(s), true);
    for (let index = 0; index < 5; index++) sim.step(DT);
    assert.equal(s.shipbreakingYard.cycles.lark, 0);
    assert.equal(yard.getJob('lark').paidCr, 0);
    assert.equal(s.shipbreakingYard.stats.spentCr, 0, 'no sacrificial claim before useful work');
    const job = yard.getJob('lark'), original = yard.physics.body(job, 'engine');
    assert.ok(job.variant >= 6 && job.variant <= 11);
    assert.equal(original.mass, 18);
    assert.equal(original.physicsBody.mass, 18);
    assert.ok(Math.abs(native._sg02.records.get(original.id).body.mass() - 18) < .001);
    const identity = original.data.identityKey, id = original.id;
    okay(yard.accept('lark', s.shipbreakingYard.revision));
    s.input.aimWorld = { x: original.pos.x, z: original.pos.z }; s.input.actions.tetherFire = true;
    sim.step(DT); s.input.actions.tetherFire = false; sim.step(DT);
    assert.equal(yard.physics.towLine(original)?.defId, 'tether_standard');
    okay(yard.disconnect('engine-clamp', s.shipbreakingYard.revision, job.id));
    const begin = { x: original.pos.x, z: original.pos.z, hull: original.hull }, credits = s.player.credits;
    let delivered = false;
    for (let index = 0; index < 7200; index++) {
      const distance = Math.hypot(receiver.x - original.pos.x, receiver.z - original.pos.z);
      const forwardSpeed = player.vel.x * dir.x + player.vel.z * dir.z, goal = distance > 70 ? 9 : 4;
      const turn = Math.atan2(Math.sin(heading - player.rot), Math.cos(heading - player.rot));
      s.input.turnIntent = limit(turn * 1.2 - player.angVel * .4, -1, 1);
      s.input.moveZ = limit((goal - forwardSpeed) * .04, 0, .16);
      s.input.moveX = 0; s.input.brake = forwardSpeed > goal + 1; s.input.boost = false; s.input.aimIntentActive = false;
      sim.step(DT); // Every movement, steering, brake and line force goes through existing owners.
      assert.equal(original.id, id); assert.equal(original.data.identityKey, identity);
      if (yard.physics.deliveryGate(job, 'engine', yard.receiver()).ok) {
        assert.ok(Math.hypot(original.pos.x - begin.x, original.pos.z - begin.z) > 100);
        assert.ok(Math.hypot(original.vel.x, original.vel.z) <= SITE.receiverSpeed);
        assert.equal(original.hull, begin.hull, 'a careful flight preserves the actual machinery');
        okay(yard.deliver('engine', s.shipbreakingYard.revision, job.id)); delivered = true; break;
      }
      assert.ok(original.alive && yard.physics.towLine(original), 'the original and normal native line must survive the trip');
    }
    assert.equal(delivered, true, 'normal pilot inputs must reach a real delivery gate');
    console.log(JSON.stringify({ refitNativeSeconds: s.simTime, movedOriginal: id, mass: 18, receipt: job.modules.engine.receipt }));
    assert.equal(s.shipbreakingYard.stats.spentCr, 80, 'one honest claim fee');
    assert.equal(job.modules.engine.status, 'delivered'); assert.equal(original.alive, false);
    assert.ok(s.player.credits > credits); const paid = s.player.credits;
    assert.equal(yard.deliver('engine', s.shipbreakingYard.revision, job.id).ok, false); assert.equal(s.player.credits, paid);
  } finally { yard.destroy(); native._disableSg02DynamicAuthority?.(); sim.dispose(); }
});

test('legacy paid lots retain exact layouts while new refits survive the actual ledger snapshot', async () => {
  const h = await fixture();
  try {
    okay(h.accept()); const legacy = copy(h.s.shipbreakingYard), oldId = h.job().id;
    // Explicit historical save: variants 0–5 are the original heavy postal lots.
    legacy.jobs[oldId].variant %= 6;
    const oldLayout = createYardLayout('lark', legacy.jobs[oldId].variant);
    okay(h.owner.forfeit(oldId, h.s.shipbreakingYard.revision));
    okay(h.owner.command({ actionId: 'next-lot', layoutId: 'lark', revision: h.s.shipbreakingYard.revision }));
    await h.admit(); okay(h.accept());
    const refit = h.job(), raw = h.owner.serialize();
    const restored = normalizeYardState(JSON.parse(JSON.stringify(raw)), h.s.meta.seed);
    assert.equal(restored.jobs[refit.id].variant, refit.variant);
    assert.equal(createYardLayout('lark', restored.jobs[refit.id].variant).modules.find(m => m.id === 'engine').mass, 18);
    const kept = normalizeYardState(legacy, h.s.meta.seed);
    assert.deepEqual(createYardLayout('lark', kept.jobs[oldId].variant), oldLayout);
    assert.equal(oldLayout.modules.find(m => m.id === 'engine').mass, 65);
    assert.equal(createYardLayout('lark', refit.variant).modules.find(m => m.id === 'frame').mass, 240);
    const before = h.s.player.credits;
    assert.equal(h.owner.nextLot('lark', h.s.shipbreakingYard.revision).ok, false);
    assert.equal(h.s.player.credits, before);
    assert.equal(h.owner.getJob('lark').id, refit.id);
  } finally { h.close(); }
});

test('ordinary inspection deck requests the refit once; later cycles return to original loads without touching a paid lot', async () => {
  const h = await fixture();
  try {
    okay(h.accept()); okay(h.owner.forfeit(h.job().id, h.s.shipbreakingYard.revision));
    okay(h.owner.inspect('lark'));
    const offer = h.offers.at(-1), selected = shipbreakingDecisionSpec(offer, p => okay(h.owner.command(p)));
    assert.ok(selected.choices.some(c => c.id === 'next-lot'));
    selected.onChoose('next-lot'); await h.admit();
    const refitId = h.job().id, variant = h.job().variant;
    assert.ok(variant >= 6); assert.equal(h.s.shipbreakingYard.cycles.lark, 1);
    assert.equal(h.owner.command({actionId: 'next-lot', layoutId: 'lark', revision: offer.revision}).ok, false);
    assert.equal(h.job().id, refitId);
    okay(h.accept()); okay(h.owner.forfeit(refitId, h.s.shipbreakingYard.revision));
    okay(h.owner.nextLot('lark', h.s.shipbreakingYard.revision)); await h.admit();
    assert.ok(h.job().variant < 6); assert.equal(h.body().mass, 65);
    assert.equal(h.s.shipbreakingYard.cycles.lark, 2);
    assert.deepEqual(createYardLayout('lark', variant), createYardLayout('lark', variant));
  } finally { h.close(); }
});

test('fresh native yard hydration preserves the paid first-shift refit, its released motor and settled cassette receipt', async () => {
  const first = await fixture(); let second;
  try {
    assert.equal(first.s.shipbreakingYard.cycles.lark, 0);
    okay(first.accept());
    okay(first.disconnect()); okay(first.disconnect('cargo-clamp')); okay(first.deliver('cargo'));
    const data = {}; [...serializeShipbreakingYardSteps({ state: first.s, registry: first.sim.registry }, data)];
    second = await fixture({ discover: false });
    const restore = { state: second.s, registry: second.sim.registry };
    [...restoreShipbreakingYardSteps(restore, JSON.parse(JSON.stringify(data)))];
    afterContinueShipbreakingYard(restore); await second.admit();
    assert.equal(second.job().id, first.job().id); assert.equal(second.job().paidCr, 80);
    assert.equal(second.body().mass, 18);
    assert.ok(Math.abs(second.native._sg02.records.get(second.body().id).body.mass() - 18) < .001);
    assert.equal(second.job().modules.engine.status, 'free');
    assert.equal(second.body('cargo'), null);
    const credits = second.s.player.credits;
    assert.equal(second.owner.deliver('cargo', second.s.shipbreakingYard.revision, second.job().id).ok, false);
    assert.equal(second.s.player.credits, credits);
  } finally { second?.close(); first.close(); }
});

test('new first-shift terms are visible and historical paid heavy originals hydrate at their saved mass and pose', async () => {
  const first = await fixture(); let historical;
  try {
    first.owner.offerCatalog();
    assert.match(first.offers.at(-1).detail, /18t motor.*16t relay cassette/);
    assert.match(first.offers.at(-1).detail, /refit lot has an 18t motor/);
    okay(first.owner.inspect('lark'));
    assert.match(first.offers.at(-1).detail, /Claim 80 cr/);
    // Construct an actual historical schema-one heavy layout, not a relabeled refit.
    const saved = freshYardState(8201); saved.discovered = true; saved.anchor = { x: 500, z: 500 };
    saved.cycles.lark = 2;
    const job = createYardJob(saved, 'lark');
    saved.cycles.lark = 0; // Historical first-lot saves used these same 0–5 variants.
    assert.ok(job.variant < 6);
    job.status = 'working'; job.paidCr = 80; job.paidAt = 1;
    job.modules.engine.pose = { x: 470, z: 500, vx: 0, vz: 0, rot: 0, spin: 0 };
    saved.jobs[job.id] = job; saved.slots.lark = job.id; saved.activeJobId = job.id;
    historical = await fixture({ discover: false });
    const credits = historical.s.player.credits;
    historical.owner.deserialize(copy(saved)); historical.owner.afterContinue(); await historical.admit();
    const original = historical.body();
    assert.equal(historical.job().variant, job.variant);
    assert.equal(original.mass, 65);
    assert.ok(Math.abs(historical.native._sg02.records.get(original.id).body.mass() - 65) < .001);
    assert.ok(Math.hypot(original.pos.x - 470, original.pos.z - 500) < 1, 'saved heavy original stays at the recorded work site');
    assert.equal(historical.job().paidCr, 80); assert.equal(historical.s.player.credits, credits);
    historical.owner.offerCatalog(); assert.doesNotMatch(historical.offers.at(-1).detail, /18t motor/);
  } finally { historical?.close(); first.close(); }
});
