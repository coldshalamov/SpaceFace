// Opt-in R5 at the Swarm door's stock Hornet loadout, through the worker's input lane.
// node scripts/test-kit/own-tree.mjs -- node --import=./scripts/test-kit/register.mjs test/helpers/swarmMawFlight.mjs
// Add --clear to keep firing after the return and check the actual round purse.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { ironMawRecoveryInstruction, liveSwarmIronMaw, readIronMawMouth } from '../../src/combat/capitalBossGeometry.js';
import { armedOrdnanceCounts } from '../../src/data/impulseChargeReadModel.js';
import { SWARM_MAW_OFFCUT } from '../../src/data/swarmMawOffcut.js';
import { queryPlacementObstacles } from '../../src/systems/spawnClearance.js';
import { openingFlight } from './swarmOpeningFlight.mjs';
import { gunLead, passAcross } from './swarmGunPass.mjs';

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
    const damage = {};
    bus.on('combat:damage', e => {
      if (e.targetId !== pilot.id) return;
      const kind = e.origin?.kind ?? 'other';
      damage[kind] = (damage[kind] ?? 0) + 1;
    });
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
    const line = () => state.player.tether?.active ? state.player.tether.targetId : null;
    const selected = () => state.masslineAcquisition?.selected?.targetId ?? null;
    const range = () => Math.round(Math.hypot(maw.pos.x - pilot.pos.x, maw.pos.z - pilot.pos.z));
    const rope = { opened, boss: maw.id, marked: selected(), range: range(), events: [] };
    const record = name => e => {
      if (age() > opened + 20) return;
      rope.events.push({ tick: age(), name, target: e.targetId, reason: e.reason,
        matched: e.previewMatched, range: range() });
    };
    for (const name of ['latched', 'latchDenied', 'released', 'broke']) bus.on('tether:' + name, record(name));
    assert.equal(ironMawRecoveryInstruction(state), cue);
    hold('KeyF', maw.pos);
    while (age() < opened + 20) {
      if (age() === opened + 2) up('KeyF');
      step();
    }
    // A lost line and a missed shell are different failures. Keep flying the
    // same input sequence so a failed catch still tells us what happened next.
    rope.held = line();
    rope.afterRange = range();
    rope.afterMark = selected();
    const checkRope = () => {
      assert.equal(rope.marked, maw.id, 'the opening marked the boss');
      assert.equal(rope.held, maw.id, 'the line stayed on the boss for 20 ticks');
    };
    console.log(JSON.stringify({ rope, summary: [
      'Maw ' + maw.id + ' at ' + rope.range + ' WU', 'marked ' + (rope.marked ?? 'none'),
      ...rope.events.map(e => e.name + ' ' + (e.target ?? '') + ' at tick ' + e.tick + (e.reason ? ' (' + e.reason + ')' : '')),
      'held after 20 ticks ' + (rope.held ?? 'none'),
    ].join(' · ') }));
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
    assert.equal(ironMawRecoveryInstruction(state), 'Armor open. Fire.');
    assert.equal(maw.data.weaponDamageMult, 1);
    console.log(JSON.stringify({ timeline, lockedAt, held: rope.held, shell: id, cue, fedAt: bite.tick,
      damage: bite.damage, incomingHits: damage, lineType: state.entities.get(line())?.type }));
    if (!throughClear) return checkRope();

    // The line may now hold torn wreckage. Cast off and cross the open
    // side of the bow instead of firing through the steel on the other side.
    const flank = passAcross(h);
    const caught = line();
    if (caught != null) {
      hold('KeyF', maw.pos);
      step();
      up('KeyF');
      step();
    }
    const follow = { caught, castOff: caught != null && line() == null, heldAfter: line(),
      hits: 0, blocked: {}, changes: [], bombs: [], passes: [] };
    let side = -1, stopped = 0, lastChange = -Infinity, rocks = 0;
    follow.shoves = [];
    bus.on('fields:deployed', e => {
      if (e.kind === 'repulsor') follow.shoves.push(age());
    });
    const startPos = { ...pilot.pos };
    const at = e => [Math.round(e.pos.x - startPos.x), Math.round(e.pos.z - startPos.z)];
    bus.on('entity:killed', e => {
      if (e.id !== maw.id) return;
      follow.death = { tick: age(), at: at(maw), radius: maw.radius, rotation: maw.rot,
        mass: maw.physicsBody?.mass ?? maw.mass, shattered: !!e.shattered, break: e.swarmBreak ?? null };
      if (e.swarmBreak?.halves?.length) return;
      // Preserve the crowded floor before cleanup so the failed arrangement
      // can be reproduced without flying the entire fight a second time.
      follow.death.velocity = [maw.vel.x, maw.vel.z];
      follow.death.spin = maw.angVel;
      const solids = new Set(queryPlacementObstacles(state, [], 'map', () => state.entities.values()));
      follow.death.near = state.entityList.filter(b => b !== maw && b.alive && b.pos && b.collides !== false
        && Math.hypot(b.pos.x - maw.pos.x, b.pos.z - maw.pos.z) < 224 + (b.radius || 0))
        .map(b => ({ id: b.id, type: b.type, at: at(b), r: b.radius, solid: solids.has(b), box: b.data?.foundryHallBox,
          velocity: b.vel && [Math.round(b.vel.x), Math.round(b.vel.z)] }));
    });
    bus.on('capitalBoss:mawDeath', e => {
      if (e.bossId === maw.id) follow.split = { tick: age(), halves: e.halves, scrap: e.scrapCount };
    });
    bus.on('charge:stuck', e => follow.bombs.push({ tick: age(), host: e.hostId, boss: e.hostId === maw.id }));
    bus.on('projectile:hit', hit => {
      if (hit.ownerId !== pilot.id) return;
      if (hit.targetId === maw.id) { follow.hits++; stopped = rocks = 0; return; }
      const wall = state.entities.get(hit.targetId);
      rocks = wall?.type === 'asteroid' ? rocks + 1 : 0;
      const name = wall?.data?.hazardTotemSpot || wall?.data?.foundryHallPieceId || wall?.type || 'other';
      if (wall?.type === 'station' || wall?.type === 'prop') stopped++;
      follow.blocked[name] = (follow.blocked[name] || 0) + 1;
    }, { committedPresentation: true });
    const cursorWorld = aimAt(gunLead(h, maw));
    send({ type: 'mousedown', button: 0, cursorWorld });
    const started = age();
    while (pilot.alive && state.run.phase === 'active' && age() < 75 * 60) {
      if (maw.alive) {
        const elapsed = age() - started;
        if (rocks >= 3 && elapsed - lastChange > 90) {
          // Kick the rock along the firing line. Back away if it stays put.
          h.tap('Digit2', pilot.pos);
          lastChange = elapsed;
          rocks = stopped = 0;
          side *= -1;
        } else if (stopped >= 5 && elapsed - lastChange > 150) {
          stopped = 0;
          lastChange = elapsed;
          side *= -1;
          follow.changes.push({ tick: age(), at: at(pilot), boss: at(maw) });
        }
        if (elapsed % 6 === 0) flank(maw, side);
        const target = aimAt(gunLead(h, maw));
        // Stick the next bomb to the broadside. A missed bomb can also
        // be set off so the launcher is free again.
        if (elapsed % 180 === 8 && !armedOrdnanceCounts(state).total) h.tap('Digit4', target);
        if (elapsed % 30 === 25 && armedOrdnanceCounts(state).total) h.tap('Digit4', target);
        if (elapsed % 180 === 0) follow.passes.push({ tick: age(), hull: Math.round(pilot.hull),
          shield: Math.round(pilot.shield), boss: Math.round(maw.hull),
          at: at(pilot), target: at(maw), hits: follow.hits, shots, held: line() });
      }
      step();
    }
    const jaw = state.entityList.find(e => e.alive && e.data?.fractureVisual?.partId === SWARM_MAW_OFFCUT.partId);
    const halves = state.entityList.filter(e => e.alive && e.data?.mawHalf).map(at);
    console.log(JSON.stringify({ tick: age(), phase: state.run.phase, pilot: pilot.hull, boss: maw.hull, shots, awards,
      halves, jaw: jaw ? { mass: jaw.mass, at: at(jaw) } : null, follow, damage }));
    assert.ok(shots > 0, 'the pilot took up the gun after the return');
    assert.deepEqual(facts.map(f => f.module?.mawFed), [true]);
    assert.deepEqual(awards, [[5, 25]]);
    assert.equal(follow.split?.halves?.length, 2, follow.death?.break?.reason || 'the hull split');
    assert.equal(halves.length, 2, 'both halves stayed in the room');
    assert.equal(jaw?.mass, SWARM_MAW_OFFCUT.mass, 'the next round has a usable jaw');
    checkRope();
  } finally { h.close(); }
}

if (!process.env.NODE_TEST_CONTEXT && process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await run(process.argv.includes('--clear'));
}
