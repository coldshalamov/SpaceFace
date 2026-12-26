import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { createSimCommandRing, pushLaneCommand } from '../src/sim/runtime/simCommandChannel.js';
import { fightBeat, readTarget } from '../scripts/player-truth/driver.mjs';
import { publishHostileCourse } from '../src/ui/chart/chartMinimap.js';
import { applyWorldObjectSelection } from '../src/ui/worldObjectInteraction.js';

const wrappedAngle = angle => Math.atan2(Math.sin(angle), Math.cos(angle));

test('public radar pursuit closes bearing and the fighter advances on a visible off-range contact', async () => {
  const oldWindow = globalThis.window;
  const oldDocument = globalThis.document;
  const lane = createSimHost();
  try {
    const init = await lane.init({ profile: 'production', seed: 4242,
      viewport: { w: 1000, h: 600 },
      scenarioContract: JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url))) });
    let tick = 0;
    const send = async (steps, ...commands) => {
      const ring = createSimCommandRing();
      for (const command of commands) pushLaneCommand(ring, command);
      return lane.tick({ tick: ++tick, steps, ackEnd: init.initRebuild?.end ?? 0,
        commands: structuredClone(ring.drain()) });
    };
    await send(0, { kind: 'rpc', id: 'boot', op: 'newGameBoot', args: { opts: { seed: 4242 } } },
      { kind: 'mode', mode: 'flight' });
    const state = lane.host.state;
    // The driver steers with KeyA/KeyD yaw (Pilot scheme). The shipped default is Helm Assist, where A/D
    // strafe and only the arrows turn (a2f22b16866, owner ruling), so the native steering path under test
    // is staged on the Pilot scheme explicitly.
    state.settings.gameplay.controlScheme = 'pilot';
    const player = state.entities.get(state.playerId);
    const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, right: 1000, bottom: 600, width: 1000, height: 600 }) };
    const attributes = new Map();
    const radar = { offsetParent: {}, getAttribute: key => attributes.get(key) ?? null,
      setAttribute: (key, value) => attributes.set(key, value), removeAttribute: key => attributes.delete(key) };
    class Vector3 {
      set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
      project() { this.x = (this.x - player.pos.x) / 1000; this.y = (this.z - player.pos.z) / 1000; this.z = 0; return this; }
    }
    const visibleEntities = [player];
    const worldToScreen = pos => ({ x: 500 + (pos.x - player.pos.x) * 0.5,
      y: 300 - (pos.z - player.pos.z) * 0.3, onScreen: true, behind: false });
    // The observer's canvas contains only this public contact set; native controls and physics
    // still run on the complete production host. No unseen entity can steer the actor.
    const facade = { get mode() { return state.mode; }, get simTime() { return state.simTime; },
      get run() { return state.run; }, playerId: player.id, entityList: visibleEntities,
      get player() { return state.player; },
      render: { camera: {}, renderer: { domElement: canvas } } };
    const observe = async (fn, arg) => {
      globalThis.window = { SF: { state: facade, THREE: { Vector3 }, ctx: { helpers: { worldToScreen } } } };
      globalThis.document = { querySelector: selector => selector === '.sf-flight-chart' ? radar : null,
        elementFromPoint: () => canvas };
      try { return await fn(arg); } finally {
        if (oldWindow === undefined) delete globalThis.window; else globalThis.window = oldWindow;
        if (oldDocument === undefined) delete globalThis.document; else globalThis.document = oldDocument;
      }
    };
    const held = new Set();
    let cursorX = 500, cursorY = 300;
    let nativeShots = 0, thrustPresses = 0;
    const wantedHeading = player.rot + Math.PI / 2;
    const degrees = Math.round((wantedHeading - Math.PI / 2) * 180 / Math.PI + 360) % 360;
    const refreshRadar = () => publishHostileCourse(radar, {
      baseLabel: 'Local tactical radar.', mode: 'flight', simTime: state.simTime,
      courseText: `Nearest hostile at 12 o'clock, bearing ${degrees} degrees.`,
    });
    lane.host.bus.on('combat:fire', receipt => { if (receipt.ownerId === player.id) nativeShots++; });
    const page = {
      evaluate: async (fn, arg) => observe(fn, arg),
      waitForTimeout: async () => { await send(3); refreshRadar(); },
      keyboard: {
        down: async code => {
          held.add(code);
          if (code === 'KeyW') thrustPresses++;
          await send(0, { kind: 'domEvent', d: { type: 'keydown', code, pressed: true, blocked: false } });
        },
        up: async code => { held.delete(code); await send(0, { kind: 'domEvent', d: { type: 'keyup', code, pressed: false } }); },
        press: async (code, { delay = 0 } = {}) => {
          held.add(code);
          await send(0, { kind: 'domEvent', d: { type: 'keydown', code, pressed: true, blocked: false } });
          try { if (delay) await send(Math.max(1, Math.ceil(delay / 1000 * 60))); }
          finally {
            held.delete(code);
            await send(0, { kind: 'domEvent', d: { type: 'keyup', code, pressed: false } });
          }
        },
      },
      mouse: {
        move: async (clientX, clientY) => {
          cursorX = clientX; cursorY = clientY;
          return send(0, { kind: 'domEvent', d: { type: 'mousemove', clientX, clientY, offCanvas: false } });
        },
        click: async (clientX, clientY, { button } = {}) => {
          assert.equal(button, 'right');
          const hit = visibleEntities.find(entity => entity !== player && entity.alive
            && Math.hypot(worldToScreen(entity.pos).x - clientX, worldToScreen(entity.pos).y - clientY) <= 1);
          assert.ok(hit, 'RMB selection must hit a publicly projected native body');
          applyWorldObjectSelection(state, hit, 'context-click');
          await send(0);
        },
        down: async () => send(0, { kind: 'domEvent', d: { type: 'mousedown', button: 0,
          clientX: cursorX, clientY: cursorY, offCanvas: false } }),
        up: async () => send(0, { kind: 'domEvent', d: { type: 'mouseup', button: 0 } }),
      },
    };
    refreshRadar();
    const before = Math.abs((await observe(readTarget)).radarRel);
    await fightBeat(page, 0);
    assert.ok(Math.abs(wrappedAngle(wantedHeading - player.rot)) < before / 2,
      'the actual native yaw must turn toward the painted course, not away from it');
    assert.equal(held.size, 0);
    assert.equal(nativeShots, 0, 'radar pursuit does not shoot an unseen world coordinate');

    // Reacquire on the radar approach, still far enough off-axis to require a
    // turn in the other direction. An absolute +X spawn put the target behind
    // the pilot after the search boost and tested a braking reversal instead.
    const thrustAtPick = thrustPresses;
    const course = wantedHeading - 0.65;
    const targetStart = { x: player.pos.x + 850 * Math.cos(course), z: player.pos.z + 850 * Math.sin(course) };
    const reply = await send(0, { kind: 'spawn', token: 'visible-hostile', spec: {
      type: 'ship', team: 3, pos: { x: targetStart.x, y: 0, z: targetStart.z },
      hull: 100, hullMax: 100, radius: 8, data: { runRole: 'enemy' },
    } });
    const spawn = reply.spawnAcks.find(ack => ack.token === 'visible-hostile');
    const enemy = spawn?.ok && state.entities.get(spawn.id);
    assert.ok(enemy, JSON.stringify(reply.spawnAcks));
    visibleEntities.push(enemy);
    const reachable = await observe(readTarget);
    assert.equal(reachable.none, undefined);
    assert.ok(reachable.dist > 800, 'the public target begins beyond normal weapon standoff');
    const playerStart = { x: player.pos.x, z: player.pos.z };
    const toTarget = { x: enemy.pos.x - playerStart.x, z: enemy.pos.z - playerStart.z };
    const toTargetLength = Math.hypot(toTarget.x, toTarget.z);
    const attackError = Math.abs(reachable.rel);
    assert.ok(attackError > 0.3, 'reacquisition must exercise native yaw');
    const attackHeading = Math.atan2(enemy.pos.z - player.pos.z, enemy.pos.x - player.pos.x);
    await fightBeat(page, 1);
    // Check native yaw and physical forward progress against the observed heading. The contact
    // may turn toward the player during the beat, so progress is measured from the player pose.
    assert.ok(Math.abs(wrappedAngle(attackHeading - player.rot)) < attackError,
      `canvas pursuit uses the same native yaw sign: ${JSON.stringify({ before: reachable.rel,
        after: wrappedAngle(attackHeading - player.rot), rot: player.rot, angVel: player.angVel, nativeShots })}`);
    const playerDelta = { x: player.pos.x - playerStart.x, z: player.pos.z - playerStart.z };
    const forwardProgress = (playerDelta.x * toTarget.x + playerDelta.z * toTarget.z) / toTargetLength;
    assert.ok(thrustPresses > thrustAtPick, 'a new thrust press closes on the visible target after radar pursuit');
    assert.ok(forwardProgress > 1,
      `public thrust must move toward a visible target outside weapon standoff: ${JSON.stringify({ forwardProgress, playerDelta, held: [...held] })}`);
    assert.ok(nativeShots > 0, 'the same public beat reaches the real native weapon owner');
    assert.equal(held.size, 0);
  } finally {
    lane.shutdown();
    if (oldWindow === undefined) delete globalThis.window; else globalThis.window = oldWindow;
    if (oldDocument === undefined) delete globalThis.document; else globalThis.document = oldDocument;
  }
});
