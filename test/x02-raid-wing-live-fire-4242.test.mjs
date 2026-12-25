// X-02 — live integration. Boots the real production runtime (node-safe lane, seed 4242 — the
// stranger/replay harness pattern) and drives the opening rail to the raid beat. Roping the raider
// is the whole lesson (a2516702c7), so on that latch the Claim Jumper's wing says its piece and
// leaves: it never fires, never touches anyone, opens no law case, flies off the field and is gone.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { getNodeSystemFactoryTable } from '../src/runtime/nodeSystemFactoryTable.js';
import { makeShipEntitySpec, fittingsFromDefaultModules } from '../src/systems/ships.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { EGRESS } from '../src/data/aiBehaviours.js';
import { createStrangerPilot, createServices } from '../scripts/lib/bench/playthroughPilots.mjs';

const DT = 1 / 60;
const CAP_TICKS = 60 * 220;
const OBSERVE_TICKS = 60 * 90; // a parked wing drifts home at about a minute
const FOLLOW_TICKS = 60 * 20;
const FOLLOW_GAP = 600; // wu, inside the range at which a runner counts as gone
const STUB_LEDGER = {
  recordTrade() {}, recordCreditsNoSale() {}, recordDecision() {}, recordNote() {}, sampleVerbs() {},
};

// The node-safe production lane is headless by contract. Several onboarding test files install a
// partial `globalThis.document` stub at module scope and never remove it; under
// `--test-isolation=none` that stub outlives them and flips DOM-aware systems (onboarding's panel,
// sectorPostcard's dismiss listeners) onto half-stubbed DOM paths mid-run. Hide any inherited DOM
// globals for this test and put them back afterwards, so the result never depends on batch order.
function withHeadlessGlobals() {
  const keys = ['document', 'window'];
  const saved = keys.map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  for (const [k, desc] of saved) if (desc && desc.configurable) delete globalThis[k];
  return () => {
    for (const [k, desc] of saved) {
      if (desc) Object.defineProperty(globalThis, k, desc);
      else delete globalThis[k];
    }
  };
}

test('X-02: the latch on the raider sends the wing away without a shot or a law case', { timeout: 600000 }, async (t) => {
  t.after(withHeadlessGlobals());
  const runtime = await createAuthoritativeRuntime({
    profileId: 'production', nodeSafeOnly: true, seed: 4242,
    systemLookup: getNodeSystemFactoryTable(),
  });
  const { state, bus } = runtime;
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.settings.gameplay.aiBackend = 'sg06-tactical';
  state.settings.gameplay.tutorialHints = true;
  if (!state.input.actions) state.input.actions = {};
  state.player.credits = NEW_GAME.credits;
  const shipsSys = runtime.getSystem('ships');
  const player0 = runtime.spawn(makeShipEntitySpec(NEW_GAME.shipId, {
    team: 0, factionId: 'faction_free', isPlayer: true, player: state.player,
    fittings: fittingsFromDefaultModules(NEW_GAME.shipId, NEW_GAME.fittedModules || []),
    pos: { x: 0, z: 0 }, rot: 0,
  }));
  state.playerId = player0.id;
  if (typeof shipsSys.recomputeActiveShip === 'function') shipsSys.recomputeActiveShip();
  const world = runtime.getSystem('world');
  if (typeof world.newGame === 'function') world.newGame();
  const econ0 = runtime.getSystem('economy');
  if (econ0 && typeof econ0.newGame === 'function') econ0.newGame();
  world.enterSector('sector_helios_prime', {});
  bus.emit('game:started', {});
  await runtime.getSystem('physics').prepareBackend(state, { reset: true });
  runtime.runTicks(60, DT);
  const econ = runtime.getSystem('economy');
  const services = createServices({ state, bus, ledger: STUB_LEDGER, econ });
  const pilot = createStrangerPilot({ state, bus, ledger: STUB_LEDGER, services });

  const wingFires = [];
  const wingHits = [];
  const incidents = [];
  const wingId = () => (state.onboarding?.raid?.ids?.wing) ?? null;
  bus.on('combat:fire', (p) => {
    if (p && p.ownerId === wingId()) wingFires.push({ tick: state.tick, targetId: p.targetId });
  });
  bus.on('combat:damage', (p) => {
    if (!p) return;
    const attacker = p.attackerId ?? p.ownerId ?? p.actorId;
    if (attacker === wingId()) wingHits.push({ tick: state.tick, targetId: p.targetId });
  });
  for (const ev of ['law:incidentOpened', 'law:incidentReceipt', 'law:dispatch']) {
    bus.on(ev, (p) => incidents.push({ ev, cause: p && p.cause, attackerId: p && (p.attackerId ?? p.subjectId), targetId: p && p.targetId }));
  }

  // Stage the raid beat through the system's own entry path (the earlier rail beats are the
  // tutorial's own lessons, not the behavior under test). _enterRaidBeat needs ob.rescue to
  // exist or it resolves the beat silently, so the minimal rescue shape is seeded first.
  let raidLatchTick = -1;
  bus.on('tether:latched', (p) => {
    if (raidLatchTick < 0 && p && p.targetId === state.onboarding?.raid?.ids?.raider) raidLatchTick = state.tick;
  });
  const onboardingSys = runtime.getSystem('onboarding');
  if (state.onboarding) {
    state.onboarding.currentBeat = 1;
    if (!state.onboarding.rescue) state.onboarding.rescue = { current: null, beats: {}, completed: false };
    if (!state.onboarding.beatDoneAt) state.onboarding.beatDoneAt = {};
    if (typeof onboardingSys._enterRaidBeat === 'function') onboardingSys._enterRaidBeat();
  }
  for (let i = 0; i < CAP_TICKS && (wingId() == null || raidLatchTick < 0); i++) {
    pilot.step(DT, state.tick);
    runtime.runTicks(1, DT);
    const p = state.entities.get(state.playerId);
    if (!p || p.alive === false) break;
    const raid = state.onboarding?.raid;
    const raiderId = raid?.ids?.raider;
    if (raid && raid.active && wingId() != null && raiderId != null && raidLatchTick < 0) {
      // Park the player beside the raider and stage the 'tether:latched' emit the tether system
      // makes on a real latch. No kernel attachment: its reel physics drags the crippled hulk
      // into the parked hull. Everything downstream is the production path.
      const raider = state.entities.get(raiderId);
      if (raider && raider.alive !== false && raider.pos) {
        p.pos.x = raider.pos.x + 60; p.pos.z = raider.pos.z + 20;
        bus.emit('tether:latched', { attachmentId: null, targetId: raiderId, ownerId: p.id });
        raidLatchTick = state.tick;
      }
    }
  }
  assert.ok(wingId() != null, 'the raid wing spawned');
  assert.ok(raidLatchTick >= 0, 'the player latched the raider');

  const wing = state.entities.get(wingId());
  const player = state.entities.get(state.playerId);
  assert.equal(state.onboarding.beatDoneAt.raider != null, true, 'the latch ends the lesson');
  assert.equal(state.onboarding.raid.wingDone, true, 'the same latch releases the wing');
  assert.equal(wing.data.ai.roe, 'hold_fire');
  assert.equal(wing.data.ai.activity.reason, 'onboarding_raid:withdrawn');

  const exits = [];
  bus.on('ai:egressExit', (p) => exits.push(p.entityId));
  const present = () => wing.alive !== false && state.entities.get(wing.id) === wing;
  const gap = () => Math.hypot(wing.pos.x - player.pos.x, wing.pos.z - player.pos.z);
  let lastGap = gap();
  // The pilot shadows it for a while, then gives up and sits there: it must still get away.
  const spot = { x: player.pos.x, z: player.pos.z };
  const follow = () => {
    const d = Math.hypot(wing.pos.x - spot.x, wing.pos.z - spot.z);
    if (d <= FOLLOW_GAP) return;
    spot.x = wing.pos.x - (wing.pos.x - spot.x) * FOLLOW_GAP / d;
    spot.z = wing.pos.z - (wing.pos.z - spot.z) * FOLLOW_GAP / d;
  };
  for (let i = 0; i < OBSERVE_TICKS && present(); i++) {
    if (i < FOLLOW_TICKS) follow();
    player.pos.x = spot.x; player.pos.z = spot.z;
    runtime.runTicks(1, DT);
    if (present()) lastGap = gap();
  }

  assert.ok(player.alive !== false, 'the stranger survives the lesson');
  assert.ok(!present(), `the wing is gone, not parked ${Math.round(lastGap)} wu from the pilot`);
  assert.ok(exits.includes(wing.id), 'it left by the flee exit');
  assert.ok(lastGap >= EGRESS.distanceWu, `it was out of the fight when it went (${Math.round(lastGap)} wu)`);
  assert.equal(wingFires.length, 0, 'the wing never fires');
  assert.equal(wingHits.length, 0, `the wing touched nobody: ${JSON.stringify(wingHits.slice(0, 4))}`);
  const lawAgainstWing = incidents.filter((r) =>
    (r.cause === 'npc_piracy' || r.cause === 'hostile_fire')
    && (r.attackerId === wing.id || r.targetId === wing.id || r.targetId === state.playerId));
  assert.equal(lawAgainstWing.length, 0,
    `no npc_piracy/hostile_fire for the wing: ${JSON.stringify(lawAgainstWing.slice(0, 4))}`);
});
