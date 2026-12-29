// The light swarm inside the production sim host: the real wave planner, pay ledger, physics step and the bridge
// to the page, all on one bus.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';
import { createBus } from '../src/core/eventBus.js';
import { CRUCIBLE_ARENA_ID, CRUCIBLE_DEFAULT_STARTER_ID, crucibleSetupFor, requestCrucibleRun } from '../src/ui/crucibleLaunch.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { WEAPONS } from '../src/data/weapons.js';
import * as L from '../src/core/battle/battleLayout.js';

function swarmOptions() {
  const bus = createBus();
  let opts = null;
  bus.on('game:new', (payload) => { opts = structuredClone(payload); });
  const setup = crucibleSetupFor({ starterId: CRUCIBLE_DEFAULT_STARTER_ID, arenaId: CRUCIBLE_ARENA_ID,
    ruleset: SWARM_RULESET, seed: 73311 });
  assert.ok(setup?.ok && requestCrucibleRun(bus, setup, SWARM_RULESET));
  return opts;
}

let h, state, pack;
const events = [];
const awards = [];
const player = () => state.entities.get(state.playerId);
const send = async (n, ...commands) => {
  const reply = await h.send(n, ...commands);
  events.push(...(reply?.events || []));
  return reply;
};
const rows = () => h.runtime.getHelpers().lightTable()?.world;

before(async () => {
  h = await bootSimHost({ seed: 73311, initExtra: { bridgeAll: true }, boot: { kind: 'swarm', opts: swarmOptions(),
    beforeCommands: [{ kind: 'settings', key: 'settings.gameplay.lightSwarm', value: true }] } });
  state = h.state;
  h.bus.on('run:awardRequested', (p) => awards.push(p));
  await send(0, { kind: 'busEmit', emit: 'run:draftPickRequested', payload: { offerId: null } });
  await h.enterFlight({ steps: 1 });
  for (let i = 0; i < 40; i++) { await new Promise((ok) => setImmediate(ok)); await send(1); }
  for (let i = 0; i < 900 && !(state.run.phase === 'active' && state.battle?.enemies >= 24); i++) {
    player().flags.invuln = true;
    await send(4);
  }
  pack = h.runtime.getHelpers().pack;
  pack = h.runtime.getHelpers().pack;
});
after(() => h?.dispose());

test('the real wave planner sends rows, and the pay ledger takes the purse of the ships they replace', () => {
  const wave = h.registry.get('survivalWave');
  assert.equal(state.run.phase, 'active');
  assert.ok(wave._light?.total > 0, 'planned light bodies');
  assert.ok(state.battle.enemies >= 24, `rows born: ${state.battle.enemies}`);
  const purse = h.registry.get('survivalRewards')._purse;
  assert.equal(purse.wave, state.run.wave);
  assert.equal(purse.total, wave._light.total);
  assert.ok(purse.credits > 0 && purse.xp > 0, JSON.stringify(purse));
});

test('a bolt fired in a real physics step hits a row', async () => {
  const world = rows();
  const p = player();
  const table = h.runtime.getHelpers().lightTable();
  // One row straight ahead of the muzzle, held there.
  const slot = [...Array(world.h[L.H_BHIGH]).keys()].find((i) => world.mark.CLASS[i] === L.ENEMY && world.mark.SKIN[i] < 10); // a light ship, not a Brood body
  const place = () => {
    world.body.X[slot] = p.pos.x + 80 - table.origin.x;
    world.body.Z[slot] = p.pos.z - table.origin.z;
    world.body.VX[slot] = world.body.VZ[slot] = 0;
    world.body.HULL[slot] = world.body.HULLMAX[slot] = 1000;
    world.body.SHIELD[slot] = 0;
  };
  place();
  await send(1);
  place();
  const weapons = h.registry.get('weapons');
  const mount = p.data.weapons[0];
  const def = WEAPONS.find((w) => w.id === mount.defId);
  let hurt = 0;
  weapons._spawnProjectile(p, mount, def, 0, null, false, state, {});
  for (let i = 0; i < 30 && !(hurt > 0); i++) {
    await send(1);
    hurt = 1000 - world.body.HULL[slot];
    world.body.VX[slot] = world.body.VZ[slot] = 0;
  }
  assert.ok(hurt > 0, 'the bolt took hull off the row');
});

test('kills reach the page through the real bridge, pay in exact slices, and count for combo', async () => {
  const purse = h.registry.get('survivalRewards')._purse;
  const startDead = purse.dead;
  // The meter's own effect on pay is tested apart (light-battle-join): hold it at one so the slices can be counted.
  const chain = h.registry.get('swarmChain'), tier = chain.livePayMultiplier;
  chain.livePayMultiplier = () => 1;
  const startAwards = awards.length;
  events.length = 0;
  const p = player();
  const struck = pack.strike({ pos: { x: p.pos.x, z: p.pos.z }, radius: 4000, damage: 1e6, ownerId: state.playerId });
  assert.ok(struck.killed >= 24, `killed ${struck.killed}`);
  await send(20); // past the number window
  chain.livePayMultiplier = tier;
  const sent = events.filter((e) => e.t === 'light:killed');
  assert.ok(sent.length >= 1, 'light:killed crossed the bridge');
  const payload = sent[0].p;
  assert.ok(payload.batches.length >= 1);
  assert.ok(Number.isFinite(payload.batches[0].pos.x), 'the page effect has a place');
  assert.ok(payload.batches[0].count > 0);
  assert.deepEqual(structuredClone(payload), payload);
  assert.ok(events.some((e) => e.t === 'light:hurt' && e.p.groups.length >= 1 && e.p.groups.length <= 4), 'grouped numbers');
  assert.equal(h.host.droppedEventTypes['light:killed'], undefined);
  const n = purse.dead - startDead;
  assert.ok(n >= 24);
  const slice = (pot) => Math.floor(pot * purse.dead / purse.total) - Math.floor(pot * startDead / purse.total);
  const paid = awards.slice(startAwards).filter((a) => a.reason === 'kill');
  assert.equal(paid.reduce((s, a) => s + a.credits, 0), slice(purse.credits));
  assert.equal(paid.reduce((s, a) => s + a.xp, 0), slice(purse.xp));
  assert.ok(state.stunts.combo.acts.some((a) => a.name.startsWith('Chain of'))
    || state.stunts.combo.banks.some((b) => b.acts.some((a) => a.name.startsWith('Chain of'))), 'chain credit');
});

test('a reset while the list is being read stops the telling and leaves nothing behind', async () => {
  const table = h.runtime.getHelpers().lightTable();
  for (let i = 0; i < 6; i++) pack.spawn({ enemyId: 'wasp_swarmer', swarm: true, x: player().pos.x + 300 + i * 30, z: player().pos.z });
  await send(2);
  const world = table.world;
  const off = h.bus.on('light:blast', () => h.bus.emit('run:ended', {}));
  events.length = 0;
  // A death the pilot earned, then a blast whose listener ends the run, then another death: none may be told.
  const push = (row) => { world.e.set(row, world.h[L.H_EN] * L.E_W); world.h[L.H_EN]++; };
  push([L.E_DIED, 0, 0, 0, 0, L.C_SHOT, 1, 1, 0, 0, 0, 0]);
  push([L.E_BLAST, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1]);
  push([L.E_DIED, 0, 0, 0, 0, L.C_SHOT, 1, 1, 0, 0, 0, 0]);
  h.registry.get('battle')._drain(table);
  off();
  assert.equal(state.battle.enemies, 0);
  assert.equal(world.h[L.H_EN], 0);
  await send(2);
  assert.ok(!events.some((e) => e.t === 'light:killed'), 'no kill told from the dead table');
});
