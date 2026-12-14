// OWNER RULING 2026-12-13 (design/overhaul/00_RULINGS.md): the Rope has no scripted throw. F (the pad's
// Rope trigger, the touch Rope tap) lets go at once; whatever was on the line keeps its own momentum. A
// rock swung fast and let go is still announced as a throw (kill credit, the whoosh, achievements), but
// nothing adds speed, aim or homing to it. A touch flick on the held body is no throw; the right-drag
// telekinesis box still is. The HUD names the press as LET GO, never THROW.
//
// Everything here goes through the live sim host: real keys, real pad frames, real touch descriptors.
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
  const events = [];
  for (const name of ['massline:throw', 'audio:cue', 'tether:cut', 'telekinesis:released']) {
    rt.bus.on(name, (payload) => events.push({ name, payload }));
  }
  const step = (n) => { for (let i = 0; i < n; i++) rt.step(DT); };
  input.ingestLaneDomEvent({ type: 'viewport', width: 640, height: 480 }); step(3);
  const aim = () => {
    input.ingestLaneDomEvent({ type: 'mousemove', clientX: 320, clientY: 240, movementX: 1, movementY: 0 });
    input.ingestLaneDomEvent({ type: 'cursorProjection', x: target.pos.x, z: target.pos.z });
  };
  aim(); step(2);
  const tapF = () => {
    input.ingestLaneDomEvent({ type: 'keydown', code: 'KeyF', pressed: true }); step(1);
    input.ingestLaneDomEvent({ type: 'keyup', code: 'KeyF', pressed: false });
  };
  return { rt, s, player, target, input, events, step, aim, tapF };
}

const ROCK = () => ({ type: 'asteroid', pos: { x: 0, z: 120 }, radius: 18, mass: 40, data: {} });
// A light rock off the Pelican's beam: thrust pulls the line taut across it and swings the rock round.
const SWING_ROCK = () => ({ type: 'asteroid', pos: { x: 0, z: 100 }, radius: 5, mass: 12, data: {} });
const speedOf = (e) => Math.hypot(e.vel.x, e.vel.z);

test('a rock swung with real thrust and let go with F keeps its own speed, and the release is announced', async () => {
  const f = await flight(SWING_ROCK);
  try {
    f.tapF(); f.step(10);
    assert.equal(f.s.player.tether.active, true, 'F latches the rock');
    // Swing it: thrust on the line until the rock is really moving.
    f.input.ingestLaneDomEvent({ type: 'keydown', code: 'KeyW', pressed: true });
    for (let i = 0; i < 900 && speedOf(f.target) < 40; i++) f.step(1);
    f.input.ingestLaneDomEvent({ type: 'keyup', code: 'KeyW', pressed: false });
    f.step(1);
    assert.ok(f.s.player.tether.active, 'the swing kept the line');
    const before = { x: f.target.vel.x, z: f.target.vel.z };
    assert.ok(Math.hypot(before.x, before.z) >= 25, `the swing put real speed on the rock (${Math.hypot(before.x, before.z)})`);
    f.events.length = 0;
    f.tapF(); f.step(1);
    assert.equal(f.s.player.tether.active, false, 'the second F lets go');
    const after = { x: f.target.vel.x, z: f.target.vel.z };
    const dv = Math.hypot(after.x - before.x, after.z - before.z);
    // The line's own last pull and ordinary physics may move it a little; an added throw would be tens of wu/s.
    assert.ok(dv < 0.15 * Math.hypot(before.x, before.z) + 2,
      `letting go adds nothing to the rock (${JSON.stringify(before)} -> ${JSON.stringify(after)})`);
    const thrown = f.events.find((e) => e.name === 'massline:throw');
    assert.ok(thrown, 'a body flying on its own momentum is announced as a throw');
    assert.equal(thrown.payload.payloadId, f.target.id);
    assert.deepEqual(thrown.payload.impulses, [], 'no impulse rides the receipt');
    assert.ok(f.events.some((e) => e.name === 'audio:cue' && e.payload.id === 'massline.throw'), 'the whoosh plays');
  } finally { f.rt.dispose(); }
});

test('the pad Rope trigger is the same tap toggle: press latches, press again lets go', async () => {
  const { captureDisplayedLineIdentity } = await import('../src/core/inputCapture.js');
  const f = await flight(ROCK);
  try {
    let t = 0;
    const pad = (held) => {
      const buttons = Array.from({ length: 17 }, (_, index) => {
        const pressed = held && index === 6;
        return { pressed, value: Number(pressed) };
      });
      t += 17;
      f.input.ingestLaneDomEvent({ type: 'gamepadFrame', promptDevice: 'gamepad',
        tetherAttachment: captureDisplayedLineIdentity(f.s),
        frame: { pads: [{ id: 'rope-pad', index: 0, mapping: 'standard', connected: true, axes: [0, 0, 0, 0], buttons }],
          sampledAtMs: performance.timeOrigin + t } });
      f.step(1);
    };
    pad(false); f.aim(); f.step(1);
    pad(true); pad(false); f.step(10);
    assert.equal(f.s.player.tether.active, true, 'a pad Rope tap latches');
    pad(true); f.step(30); // holding the trigger is no reel and no throw
    assert.equal(f.s.player.tether.active, false, 'the next pad Rope press lets go on the press');
    pad(false); f.step(2);
    assert.equal(f.s.player.tether.active, false, 'letting the trigger up does nothing more');
  } finally { f.rt.dispose(); }
});

test('a touch flick on the held body is no throw; the line stays and the body is untouched', async () => {
  const f = await flight(ROCK);
  try {
    f.tapF(); f.step(10);
    assert.equal(f.s.player.tether.active, true);
    f.step(5);
    const before = { x: f.target.vel.x, z: f.target.vel.z };
    f.events.length = 0;
    f.input.ingestLaneDomEvent({ type: 'touchThrow', x: 400, z: 400 });
    f.step(1);
    assert.equal(f.s.player.tether.active, true, 'a flick does not cut the line');
    assert.equal(f.events.some((e) => e.name === 'massline:throw'), false, 'a flick throws nothing');
    const dv = Math.hypot(f.target.vel.x - before.x, f.target.vel.z - before.z);
    assert.ok(dv < 5, `a flick adds no launch to the body (dv ${dv})`);
  } finally { f.rt.dispose(); }
});

test('a held body reads LATCHED with the let-go press, never THROW', async () => {
  const { tetherCueRead } = await import('../src/ui/masslineHud.js');
  const { throwActionCue } = await import('../src/ui/throwCue.js');
  const f = await flight(ROCK);
  try {
    f.tapF(); f.step(10);
    assert.equal(f.s.player.tether.active, true);
    const cue = throwActionCue(f.s);
    assert.match(cue, /LET GO$/);
    assert.doesNotMatch(cue, /THROW/);
    const read = tetherCueRead(f.s);
    if (read) {
      assert.equal(read.phase, 'latched');
      assert.match(read.text, /^LATCHED · .*LET GO$/);
      assert.doesNotMatch(`${read.text} ${read.ariaLabel}`, /THROW|ANYTIME|ON TARGET/i);
    }
  } finally { f.rt.dispose(); }
});
