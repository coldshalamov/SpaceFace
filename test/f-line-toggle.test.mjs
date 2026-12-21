// OWNER RULING 2026-12-13: F is a plain attach / detach toggle. A press on a free line latches the body under the
// cursor; the next press detaches it that same tick, on a rock, an enemy, a body too heavy to move, mid-reel, and
// after a pause that swallowed the key-up. Superseded the same day (rope-ruling): letting go never throws and
// earns no boost — a slack line at rest just drops (PLAY-ROPE-TELLS); a launch exists only off a loaded swing
// (PLAY-SWING, pinned in rope-larger-than-life). The body on the line keeps its own momentum. No hold, no reel,
// no scripted throw on F.
import test from 'node:test';
import assert from 'node:assert/strict';

const DT = 1 / 60;

async function flight(targetSpec) {
  const { createAuthoritativeRuntime } = await import('../src/runtime/createAuthoritativeRuntime.js');
  const { makeShipEntitySpec } = await import('../src/systems/ships.js');
  const rt = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed: 47 });
  const s = rt.state;
  s.mode = 'flight'; s.run.kind = 'adventure'; s.ui.screenStack = [];
  rt.getSystem('ships').newGame();
  const player = rt.spawn(makeShipEntitySpec('ship_pelican', { isPlayer: true, player: s.player,
    team: 0, pos: { x: 0, z: 0 }, fittings: [] }));
  s.playerId = player.id;
  const target = rt.spawn(targetSpec(makeShipEntitySpec));
  const physics = rt.getSystem('physics');
  await physics.prepareBackend(s);
  const input = rt.getSystem('input');
  const step = (n) => { for (let i = 0; i < n; i++) rt.step(DT); };
  input.ingestLaneDomEvent({ type: 'viewport', width: 640, height: 480 }); step(3);
  const aim = () => {
    input.ingestLaneDomEvent({ type: 'mousemove', clientX: 320, clientY: 240, movementX: 1, movementY: 0 });
    input.ingestLaneDomEvent({ type: 'cursorProjection', x: target.pos.x, z: target.pos.z });
  };
  aim(); step(2);
  const press = () => { input.ingestLaneDomEvent({ type: 'keydown', code: 'KeyF', pressed: true }); step(1); };
  const release = () => input.ingestLaneDomEvent({ type: 'keyup', code: 'KeyF', pressed: false });
  return { rt, s, player, target, input, step, aim, press, release };
}

const KINDS = {
  'a rock': () => ({ type: 'asteroid', pos: { x: 0, z: 120 }, radius: 18, mass: 40, data: {} }),
  'a heavy rock the ship cannot move': () => ({ type: 'asteroid', pos: { x: 0, z: 120 }, radius: 60, mass: 90000, data: {} }),
  'an enemy': (mk) => mk('ship_pelican', { team: 1, pos: { x: 0, z: 120 }, fittings: [] }),
};

for (const [label, spec] of Object.entries(KINDS)) {
  test(`F attaches ${label}; F again detaches it next tick, with no boost at rest`, async () => {
    const f = await flight(spec);
    try {
      f.press(); f.release(); f.step(10);
      assert.equal(f.s.player.tether.active, true, 'the first F latches the body');
      const v0 = Math.hypot(f.player.vel.x, f.player.vel.z);
      f.press(); f.release(); f.step(2);
      assert.equal(f.s.player.tether.active, false, 'the second F detaches the line');
      const v1 = Math.hypot(f.player.vel.x, f.player.vel.z);
      assert.ok(v1 <= v0 + 1, `letting go at rest launches nothing (${v0} -> ${v1})`);
    } finally { f.rt.dispose(); }
  });
}

test('a held F does nothing more than a press, and a key-up lost to a pause leaves F working', async () => {
  const f = await flight(KINDS['a heavy rock the ship cannot move']);
  try {
    f.press(); f.step(30); // holding F: no reel, no throw
    assert.equal(f.s.player.tether.active, true);
    assert.equal(f.s.input.actions.massline?.lineControl, false, 'no hold behaviour on F');
    f.input.releaseHeldControls('window-blur'); // pause or menu: the key-up never arrives
    f.step(3);
    f.press(); f.release(); f.step(2);
    assert.equal(f.s.player.tether.active, false, 'the next F press still detaches');
  } finally { f.rt.dispose(); }
});
