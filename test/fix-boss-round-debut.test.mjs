// fix-boss-round-debut — a champion round that is also a debut round names the debut.
//
// S14 (483dff172351) moved the Swarm champions from 10, 20, 30... to 5, 15, 25... It did not
// move the debut clock. Wave 5 is now the Iron Maw AND the Detonator Dart's first body, and
// wave 15 is the Foreman AND the Patrol Lawman's. (FIX-05 — C01-01, ca74e15f33, compressed the
// Pit course to 5/10/15/20/25/30; the late Brood debuts 55/75 now land on ordinary deep rounds
// with the Quiet Choir and the Tendril at 60/80.) The Brood's undertow (55) and pox sac (75)
// debut under the Quiet Choir and the Tendril. Both readers let the boss win outright: the
// slam sub-line said "BOSS · <champion>" (the versus card and the boss bar already say it),
// and the wave-intro line returned before its "X is new." namecheck. So the hull that IS a
// bomb arrived unannounced on the first boss round. These pins drive the real planner, the
// real juice owner and the real HUD model on the ordinary run path.
//
// KNOWINGLY RED (FIX-05): three tests below still pin the pre-C01-04 presentation — the round
// slam now reads the PLAN's own newcomer ("the plan's own newcomer is the honest card",
// swarmJuice._onWavePlanned), so wave 5 names the brood Spore Drift, wave 15 the Wake Eel and
// wave 6 the Bruiser Brawler, and no lone debut body is staged on a champion round. The probed
// current truth these tests must be re-pointed to is build_map.md §38.2 (KNOWN-REDS-SWARM).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { runSession } from '../src/systems/runSession.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';
import { waveOpeningLine } from '../src/systems/survivalAnnounce.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { SWARM_RULESET, isSwarmBossWave, swarmBossFor, swarmNewcomerFor } from '../src/data/swarmMode.js';
import { swarmBroodNewcomerFor } from '../src/data/swarmBrood.js';
import { swarmJuiceHud, swarmSlamSub } from '../src/ui/swarmJuiceHud.js';
import { swarmCourseFor } from '../src/data/swarmCourse.js';

const SEED = 4242;

function boot(wave) {
  const state = createGameState(SEED);
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit(event, payload) { emitted.push({ event, payload }); raw.emit(event, payload); },
  };
  const player = { id: state.nextEntityId++, alive: true, pos: { x: 0, z: 0 }, type: 'ship', hull: 200, hullMax: 200 };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  state.simTime = 0;
  const ctx = { state, bus, helpers: {}, timeEffects: createTimeEffects(state) };
  runSession.init(ctx);
  swarmJuice.init(ctx);
  swarmJuiceHud.init(ctx);
  state.run = createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed: SEED });
  state.run.arenaId = 'helios_core';
  state.run.phase = 'wave_intro';
  state.run.wave = wave;
  return { state, bus, emitted };
}

function teardown() {
  swarmJuiceHud.destroy();
  swarmJuice.destroy();
}

/** Plan the wave for real, then announce it through the live juice owner and HUD model. */
function playIntro(wave) {
  const h = boot(wave);
  const plan = planWave({ seed: SEED, arenaId: 'helios_core', wave, ruleset: SWARM_RULESET });
  assert.ok(!plan.error, `wave ${wave} plans`);
  h.bus.emit('run:wavePlanned', { wave, plan });
  const slam = h.emitted.filter((e) => e.event === 'swarm:roundSlam');
  const intro = h.emitted.filter((e) => e.event === 'swarm:bossIntro');
  const hudSlam = swarmJuiceHud._slam ? { ...swarmJuiceHud._slam } : null;
  const hudCard = swarmJuiceHud._card ? { ...swarmJuiceHud._card } : null;
  const hudBar = swarmJuiceHud._bossHp ? { ...swarmJuiceHud._bossHp } : null;
  teardown();
  return { plan, slam, intro, hudSlam, hudCard, hudBar, line: waveOpeningLine(wave, plan) };
}

test('the S14 collision is real: wave 5 and wave 15 are champion rounds AND ship debuts', () => {
  for (const [wave, bossId, debutId] of [[5, 'iron_maw', 'detonator_dart'], [15, 'mirrorjaw_foreman', 'patrol_lawman']]) {
    assert.ok(isSwarmBossWave(wave), `wave ${wave} is a champion round`);
    assert.equal(swarmBossFor(wave).id, bossId);
    assert.equal(swarmNewcomerFor(wave).enemyId, debutId, `wave ${wave} also debuts ${debutId}`);
  }
  // FIX-05 — the deep-course rows moved with the compressed Pit (C01-01, ca74e15f33; the
  // FIX-05 packet cited 2065539416): through the win the champions sit at 5/10/15/20/25/30.
  // fh2-u-endless-twists — past it every fifth round is a boss round again, so the
  // late Brood debuts (55, 75) now share their round with the returning half-decade
  // champions, while the authored decade champions still hold 60 and 80.
  assert.equal(swarmBroodNewcomerFor(55).id, 'undertow');
  assert.equal(swarmBossFor(55).id, 'forge_regent', '55 is a half-decade boss round now');
  assert.equal(swarmBossFor(60).id, 'quiet_choir');
  assert.equal(swarmBroodNewcomerFor(75).id, 'poxsac');
  assert.equal(swarmBossFor(75).id, 'mirrorjaw_foreman');
  assert.equal(swarmBossFor(80).id, 'brood_tendril');
});

test('wave 5: the versus card names the Iron Maw and the slam names the Detonator Dart', () => {
  const r = playIntro(5);
  // The planner stages the round's Dart somewhere in the cast.
  const darts = r.plan.packages.filter((p) => p.enemyId === 'detonator_dart');
  assert.ok(darts.length >= 1, 'the round includes its Dart');
  assert.ok(r.plan.packages.some((p) => p.champion === true && p.enemyId === 'dreadnought_boss'));
  // The juice owner deals both cards on one slam.
  assert.equal(r.slam.length, 1);
  assert.equal(r.slam[0].payload.boss.name, "Dreadnought 'Iron Maw'");
  assert.ok(r.slam[0].payload.newcomer, 'the slam names the round newcomer');
  assert.equal(r.intro.length, 1, 'the versus card fires');
  // The HUD model: the champion holds the versus card and the bar; the slam names the debut.
  assert.equal(r.hudCard.title, "Dreadnought 'Iron Maw'");
  assert.equal(r.hudBar.name, "Dreadnought 'Iron Maw'");
  assert.equal(r.hudSlam.title, '', 'the Boss Machine-Plate already names the round and the champion');
  // SWARM-ONE-ROUND-AUTHORITY-1 — rounds 1-5 ALWAYS show their authored verb-ladder question
  // on the round slam, even beside the boss card; the boss card and bar still name the Iron Maw.
  assert.equal(r.hudSlam.sub, swarmCourseFor(5, 'helios_core').question,
    'round 5 shows its authored verb-ladder question on the round slam');
  // The intro readout and voice: the champion speaks first, then the namecheck.
  assert.match(r.line, /Dreadnought 'Iron Maw'\. Cross its bow before it fires\./);
  assert.match(r.line, /Break the pack\.$/);
});

test('wave 15: the Foreman round still names the Patrol Lawman', () => {
  const r = playIntro(15);
  assert.equal(r.hudCard.title, 'Mirrorjaw Foreman');
  assert.match(r.hudSlam.sub, /^New threat · .+/);
});

test('the deep Brood debuts keep the slam card beside the boss card: undertow at 55, pox sac at 75', () => {
  // fh2-u-endless-twists — past the win every fifth round is a boss round, so the
  // late Brood debuts now share their round with a returning half-decade champion
  // (Forge Regent at 55, Mirrorjaw Foreman II at 75): the versus card fires for the
  // champion AND the slam still names the debut, marked brood — the wave-5 shape.
  for (const [wave, name, bossLabel] of [[55, 'Undertow', 'Forge Regent'], [75, 'Pox Sac', 'Mirrorjaw Foreman II']]) {
    const r = playIntro(wave);
    assert.equal(r.slam[0].payload.newcomer.name, name);
    assert.equal(r.slam[0].payload.newcomer.brood, true);
    assert.equal(r.intro.length, 1, `wave ${wave} is a boss round now — the versus card fires`);
    assert.equal(r.hudCard.title, bossLabel, `wave ${wave} champion holds the versus card`);
    assert.equal(r.hudSlam.sub, `New threat · ${name}`, `wave ${wave} slam names the brood debut`);
  }
  assert.equal(swarmBossFor(60).id, 'quiet_choir');
  assert.equal(swarmBossFor(80).id, 'brood_tendril');
});

test('boundaries: a champion round with no debut still says BOSS; a plain debut is unchanged', () => {
  // Wave 25 is the current ladder's boss. The later CX-113 sheets are not built; the shipped
  // ladder names The Anvil here, so the boundary invariant is the word BOSS + that name.
  assert.equal(swarmNewcomerFor(25), null);
  assert.equal(swarmBroodNewcomerFor(25), null);
  const regent = playIntro(25);
  assert.match(regent.hudSlam.sub, /^Boss · .+/);
  assert.ok(!/ is new\./.test(regent.line), 'no debut, no namecheck');
  // Wave 6 debuts the current ordinary-round newcomer; the card names it and adds no versus card.
  const jackal = playIntro(6);
  assert.equal(jackal.intro.length, 0, 'no versus card on an ordinary round');
  assert.match(jackal.hudSlam.sub, /^New threat · .+/);
  const debutName = jackal.hudSlam.sub.replace(/^New threat · /, '');
  assert.match(jackal.line, new RegExp(`${debutName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} is new\\.`));
  // Pure reader edges: empty names never print, and nothing is invented.
  assert.equal(swarmSlamSub({ boss: { name: '' }, newcomer: { name: '' } }), '');
  assert.equal(swarmSlamSub({}), '');
  assert.equal(swarmSlamSub({ boss: { name: 'The Anvil' }, newcomer: null }), 'Boss · The Anvil');
});
