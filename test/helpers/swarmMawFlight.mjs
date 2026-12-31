// Opt-in R5 at the Swarm door's stock Hornet loadout, through the worker's input lane.
// node scripts/test-kit/own-tree.mjs -- node --import=./scripts/test-kit/register.mjs test/helpers/swarmMawFlight.mjs
// Add --clear to keep firing after the return and check the actual round purse.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { ironMawRecoveryInstruction, liveSwarmIronMaw, readIronMawMouth } from '../../src/combat/capitalBossGeometry.js';
import { openingFlight } from './swarmOpeningFlight.mjs';

async function run(throughClear) {
  const h = await openingFlight({ production: true, wave: 5, seed: 73311 });
  const { state, bus, pilot, aimAt, step, hold, up, send } = h;
  try {
    const start = state.tick, age = () => state.tick - start;
    const fight = () => liveSwarmIronMaw(state);
    const boss = () => state.entities.get(fight()?.bossId);
    const mouth = () => readIronMawMouth(state);
    const mouse = (button, down, pos) => {
      aimAt(pos);
      send({ type: down ? 'mousedown' : 'mouseup', button, cursorWorld: { x: pos.x, z: pos.z } });
      step();
    };
    const timeline = [], bites = [], casts = [], awards = [], facts = [];
    const tells = new Set();
    let shells = [], shots = 0, lockedAt;
    bus.on('combat:fire', e => { if (e.ownerId === pilot.id && !e.detonation) shots++; });
    for (const name of ['telegraph', 'mawSlugs', 'recovery']) bus.on('capitalBoss:' + name, e => {
      // The same warning republishes every six ticks as the battery tracks, then locks.
      if (name === 'telegraph') {
        if (e.beatId === 'port_battery' && e.locked) lockedAt = age();
        if (tells.has(e.castId)) return;
        tells.add(e.castId);
      }
      timeline.push([age(), e.beatId, name]);
      if (name === 'mawSlugs') shells = e.ids;
    });
    bus.on('capitalBoss:mawSwallowed', e => bites.push({ ...e, tick: age() }));
    bus.on('telekinesis:cast', e => casts.push(e.thrown));
    bus.on('run:awarded', e => { if (e.reason === 'swarm:flourish') awards.push([e.wave, e.credits]); });
    bus.on('swarm:roundFacts', e => { if (e.wave === 5) facts.push(e.facts); });

    // A nudge starts combat. Keep the gun quiet through the hot barrel, then put F on the boss.
    hold('KeyD');
    let hot = false;
    while (pilot.alive && age() < 1200 && !mouth()) {
      if (age() === 2) up('KeyD');
      if (boss() && age() % 8 === 0) aimAt(boss().pos);
      if (!hot && fight()?.recovery?.beatId === 'sounding_shot') {
        assert.ok(boss().data.swarmWeakSpotUntil > state.simTime);
        assert.equal(boss().data.swarmWeakSpotMult, 1.5);
        hot = true;
      }
      step();
    }
    assert.ok(hot && mouth()?.jawOpen, 'first the exposed barrel, then the jaw');
    assert.deepEqual(timeline.map(([, beat, event]) => [beat, event]),
      ['sounding_shot', 'port_battery'].flatMap(b => ['telegraph', 'mawSlugs', 'recovery'].map(e => [b, e])));
    const opened = age(), maw = boss(), cue = 'Box a shell. Throw it in.';
    assert.ok(timeline[3][0] <= lockedAt && lockedAt < timeline[4][0], 'bearing locks before the shot');
    assert.equal(state.masslineAcquisition.selected.targetId, maw.id);
    assert.equal(ironMawRecoveryInstruction(state), cue);
    hold('KeyF', maw.pos);
    while (age() < opened + 20) {
      if (age() === opened + 2) up('KeyF');
      step();
    }
    assert.ok(state.player.tether.active && state.player.tether.targetId === maw.id);
    assert.equal(fight().recovery.mawCounter, cue);
    assert.equal(ironMawRecoveryInstruction(state), cue);

    // Right-drag around a spent case outside the mouth. Left-drag from the case to the jaw.
    const aim = { x: mouth().x, z: mouth().z };
    const distance = e => Math.hypot(e.pos.x - aim.x, e.pos.z - aim.z);
    const shell = shells.map(id => state.entities.get(id)).filter(e => e?.alive && e.data?.ironMawSlug)
      .sort((a, b) => distance(a) - distance(b)).find(e => distance(e) > mouth().radius + e.radius);
    assert.ok(shell, 'the broadside supplied real loose ammunition');
    const { id, occupantGeneration, pos: { x, z } } = shell;
    const fed = () => bites.filter(b => b.bodyId === id && b.occupantGeneration === occupantGeneration);
    mouse(2, true, { x: x - 17, z: z - 17 });
    mouse(2, false, { x: x + 17, z: z + 17 });
    mouse(0, true, { x, z });
    assert.equal(fed().length, 0, 'boxing alone did not buy a bite');
    mouse(0, false, aim);
    while (!fed().length && age() < opened + 140 && pilot.alive) step();
    assert.equal(shots, 0, 'the drag committed a throw without firing the autocannon');
    assert.deepEqual(casts, [1]);
    assert.equal(fed().length, 1);
    const [bite] = fed();
    assert.deepEqual([bite.bite, bite.credit, bite.rootVerb], ['slugOrSlag', 'full', 'power_field']);
    assert.ok(Math.abs(bite.damage - maw.hullMax * 0.14) < 0.001, 'the power pays one full shell, without a Rope multiplier');
    console.log(JSON.stringify({ timeline, lockedAt, held: maw.id, shell: id, cue, fedAt: bite.tick, damage: bite.damage }));
    if (!throughClear) return;

    const cursorWorld = aimAt(maw.pos);
    send({ type: 'mousedown', button: 0, cursorWorld });
    // Follow with the ordinary gun. Only steer if the Maw is getting out of range.
    const down = new Set();
    const key = (code, pressed) => {
      if (down.has(code) === pressed) return;
      if (pressed) { hold(code); down.add(code); }
      else { up(code); down.delete(code); }
    };
    while (pilot.alive && state.run.phase === 'active' && age() < 3600) {
      if (maw.alive) {
        aimAt(maw.pos);
        if (age() % 12 === 0) {
          const dx = maw.pos.x - pilot.pos.x, dz = maw.pos.z - pilot.pos.z;
          const far = Math.hypot(dx, dz) > 295;
          const angle = Math.atan2(dz, dx) - pilot.rot;
          const turn = Math.atan2(Math.sin(angle), Math.cos(angle));
          key('KeyD', far && turn > 0.25);
          key('KeyA', far && turn < -0.25);
          key('KeyW', far && Math.abs(turn) < 0.6);
        }
      }
      step();
    }
    console.log(JSON.stringify({ tick: age(), phase: state.run.phase, pilot: pilot.hull, boss: maw.hull, shots, awards }));
    assert.ok(shots > 0, 'the pilot took up the gun after the return');
    assert.deepEqual(facts.map(f => f.module?.mawFed), [true]);
    assert.deepEqual(awards, [[5, 25]]);
  } finally { h.close(); }
}

if (!process.env.NODE_TEST_CONTEXT && process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await run(process.argv.includes('--clear'));
}
