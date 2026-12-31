// The Knot: round 17 on Lagrange, in the real game without a screen. A hundred light ships stand round the pilot
// with four full ones, the Gravity Core on his line holds a crowd, and the round pays, ends and starts again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootFoundrySwarm, steer, DT } from './helpers/foundryHallRuntime.mjs';
import { preloadBattleCore } from '../src/core/battle/battleCore.js';
import { createRunState } from '../src/core/runState.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { LAGRANGE_LEVEL_ID, LAGRANGE_START } from '../src/data/lagrangeLevel.js';
import { LIGHT_ENCOUNTERS, lightEncounterFor, lightBeatAt } from '../src/data/lightEncounters.js';
import { LIGHT_KIND_IDS } from '../src/data/lightKinds.js';

await preloadBattleCore();
const ROUND = 17;

test('every authored crowd is made of light kinds and its beats can be reached', () => {
  for (const rounds of Object.values(LIGHT_ENCOUNTERS)) for (const recipe of Object.values(rounds)) {
    assert.ok(recipe.roster.every((e) => LIGHT_KIND_IDS.includes(e.enemyId) && e.weight > 0), recipe.id);
    assert.equal(recipe.beats[0].from, 0);
    assert.ok(recipe.beats.every((b, i) => b.live > 0 && b.lanes.length && (!i || b.from > recipe.beats[i - 1].from)), recipe.id);
    assert.ok(recipe.beats[0].live >= recipe.hold && recipe.total > recipe.hold);
    assert.equal(lightBeatAt(recipe, 1), recipe.beats.at(-1));
  }
});

test('a hundred light ships and four full ones: the well holds them, the round pays, ends and starts again', async () => {
  const recipe = lightEncounterFor(LAGRANGE_LEVEL_ID, ROUND);
  const { runtime, state, bus, player } = await bootFoundrySwarm({ arenaId: LAGRANGE_LEVEL_ID, startWave: ROUND,
    start: LAGRANGE_START, gameplay: { bigSwarmLaunch: true } });
  const { pack } = runtime.getHelpers(), wave = runtime.getSystem('survivalWave');
  const kernel = getCombatKernel(wave.ctx);
  const core = state.entityList.find((e) => e.data?.hazardTotem === 'gravity');
  const ships = () => state.entityList.filter((e) => e.alive !== false && e.type === 'ship' && e.id !== player.id
    && e.team !== player.team && !e.data?.lightRow);
  const cleared = [];
  let kills = 0, both = 0, knot = 0;
  bus.on('run:waveCleared', (p) => cleared.push(p));
  bus.on('light:killed', (p) => { kills += p.removedCount; });
  assert.equal(wave._light.recipe, recipe);
  assert.equal(ships().length + wave._pending.reduce((n, p) => n + p.entry.count, 0), 4);

  const step = () => { player.hull = player.hullMax; runtime.step(DT); };
  // Six seconds of nothing but the approach; then the Core on the line; then he fires through the gap.
  for (let i = 0; i < 60 * 75 && !cleared.length; i++) {
    const dx = core.pos.x - player.pos.x, dz = core.pos.z - player.pos.z;
    if (Math.hypot(dx, dz) > 80) steer(state, player, dx, dz); else state.input.moveX = state.input.moveZ = 0;
    if (i === 60 * 4) assert.equal(kernel.attachments.create({ defId: 'tether_standard', ownerId: player.id, targetId: core.id }).ok, true);
    step();
    if (pack.living() >= 100 && ships().length === 4) both++;
    if (i < 60 * 14) knot = Math.max(knot, pack.targetsNear(core.pos, 120).length);
    if (i > 60 * 14 && i % 30 === 0) pack.strike({ pos: core.pos, radius: 160, damage: 60, dv: 60, cause: 'energy', ownerId: player.id });
    if (i > 60 * 24 && i % 60 === 0) {
      pack.strike({ pos: player.pos, radius: 700, damage: 60, cause: 'energy', ownerId: player.id });
      const e = ships()[0];
      if (e) kernel.routeDamage({ attackerId: player.id, targetId: e.id, origin: { kind: 'test', id: player.id },
        packet: scalarHitToDamagePacket({ damage: 1e6, damageType: 'kinetic', penetration: 1, subsystemShare: 0, pos: e.pos, source: { kind: 'test' } }) });
    }
  }
  const [end] = cleared;
  assert.ok(end, `the round never ended: ${JSON.stringify({ light: pack.count(), sent: wave._light?.sent, ships: ships().length })}`);
  console.log(JSON.stringify({ ...end.light, both, knot, credits: state.run.credits }));
  assert.equal(end.light.killed, recipe.total);
  assert.equal(end.light.born, recipe.total);
  assert.equal(end.light.refused, 0);
  assert.equal(kills, recipe.total);
  assert.ok(end.light.peak >= recipe.hold && end.light.peak <= Math.max(...recipe.beats.map((b) => b.live)), `peak ${end.light.peak}`);
  assert.ok(both >= 60 * 8, `both at once for ${both} steps`);
  assert.ok(knot >= 30, `the Core gathered ${knot}`);
  assert.equal(state.battle?.lost, undefined);
  assert.ok(state.run.credits > 0);
  assert.equal(pack.count(), 0);

  // Leaving the run and asking for the same one again: nothing of the last crowd is left, and the ledger is new.
  bus.emit('run:endRequested', { outcome: 'aborted', reason: 'test' });
  runtime.step(DT);
  state.run = createRunState(); // what New Game leaves
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: 4242, arenaId: LAGRANGE_LEVEL_ID, startWave: ROUND });
  bus.emit('run:loadoutReady', {});
  for (let i = 0; i < 1200 && !(state.run.phase === 'active' && state.run.wave === ROUND && wave._light?.sent); i++) {
    if (state.run.phase === 'draft') bus.emit('run:draftResolved', {});
    if (state.run.phase === 'wave_intro') bus.emit('run:waveIntroComplete', {});
    step();
  }
  assert.equal(wave._light.recipe, recipe);
  assert.equal(wave._light.dead, 0);
  for (let i = 0; i < 120; i++) step();
  assert.ok(wave._light.cohort.born >= recipe.arc.size && pack.living() > 0);
  runtime.dispose?.();
});
