// PLAY-SWING (director 12-20, "the Rope is larger than life"): through the real
// F press on a heavy rock, a Wasp and a light crate — the latch kicks the pilot
// along the swing tangent, a held thrust holds a round orbit on the line, and
// release grows with turns held up to the ceiling. F stays an instant detach
// in every state (mid-reel, slow time, after a pause). Mass decides who moves.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { audio } from '../src/audio/audioSystem.js';
import { emitAdmittedRecipeCaption } from '../src/audio/recipeCaptions.js';
import { RECIPES } from '../src/data/audioRecipes.js';
import { vfx } from '../src/render/vfx.js';
import { MASSLINE_CABLE_BLUE, MASSLINE_CABLE_RED, masslineCableScreenWidthPx } from '../src/render/masslinePresentation.js';
import { readLineVisualProfile } from '../src/render/lineVisualProfile.js';
import { DEFAULT_ZOOM } from '../src/render/tabletopPolicy.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { ASTEROIDS } from '../src/data/mining.js';
import { makeFieldRock } from '../src/world/fieldRock.js';
import { createCommittedLineView, fillCommittedLine } from '../src/runtime/combatLineFrames.js';
import { COMBAT_DRAW_ATTACHMENT } from '../src/runtime/combatDrawPacket.js';
import { masslineHud } from '../src/ui/masslineHud.js';
import { ORBIT_ON_LINE_ACCEL_MULT } from '../src/core/flight/orbitAssist.js';
import { PROPULSION_PROFILES } from '../src/core/flight/propulsionCatalog.js';
import { createPropulsionRuntime, stepPropulsion } from '../src/core/flight/propulsionKernel.js';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { actions } from '../src/systems/actions.js';
import { combat } from '../src/systems/combat.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { routeRecoilThroughWinchBrace, WINCH_BRACE } from '../src/combat/attachments.js';
import { input } from '../src/systems/input.js';
import { physics } from '../src/core/physics.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/ships.js';
import { worldSizeForPixels } from '../src/render/weapons/pixelFloor.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { masslineTelemetry } from '../src/systems/masslineTelemetry.js';
import { heroBeat } from '../src/systems/heroBeat.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';
import { onboarding } from '../src/systems/onboarding.js';

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const speedOf = (e) => Math.hypot(e.vel.x, e.vel.z);
// Signed tangential speed of the pilot about the anchor (positive = CCW here).
function tangentialSpeed(player, anchor) {
  const x = player.pos.x - anchor.pos.x, z = player.pos.z - anchor.pos.z;
  const r = Math.hypot(x, z);
  return r > 0 ? (x * (player.vel.z - anchor.vel.z) - z * (player.vel.x - anchor.vel.x)) / r : 0;
}

async function flightFixture(t, { anchorKind = 'heavy', speed = 100, radius = 120, tethered = false,
  anchorSpeed = 0, extraSystems = [], heading = Math.PI / 2, mooring = false,
  hull = 'ship_kestrel', fittings = [], closing = 0, tonnes = anchorKind === 'crate' ? 0.5 : 5000 } = {}) {
  const sim = createSimulation({ seed: 47, systems: [input, actions, flightV3, physics, combat, tetherGameplay, ...extraSystems] });
  const { state, registry } = sim;
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.settings.gameplay.controlScheme = 'helm-assist';
  const player = sim.spawn(makeShipEntitySpec(hull, {
    team: 0, isPlayer: true, player: state.player, pos: { x: radius, z: 0 }, rot: heading, fittings,
  }));
  const anchor = anchorKind === 'wasp'
    ? sim.spawn(makeShipEntitySpec('ship_wasp', { team: 1, pos: { x: 0, z: 0 } }))
    : anchorKind === 'rock'
    ? sim.spawn(makeFieldRock(47, { tierCap: 2, _homeSectorId: 'sector_helios' }, { def: ASTEROIDS.find(a => a.id === 'ast_common_rock'),
        fieldId: 'f', slotId: 1, pos: { x: 0, z: 0 }, size: 14, oreHP: 300, yieldU: 10 }))
    : sim.spawn({
        type: 'payload', pos: { x: 0, z: 0 }, radius: 6, mass: tonnes, collides: true,
        data: mooring ? { masslineAnchor: true } : {},
        physicsBody: { schemaVersion: 1, radius: 6, mass: tonnes,
          inertiaY: 40000, dynamic: true, ccd: false, material: 'payload', revision: 0 },
      });
  player.vel.z = speed;
  player.vel.x = -closing;
  anchor.vel.z = anchorSpeed;
  state.playerId = player.id;
  const physicsSystem = registry.get('physics');
  t.after(() => { physicsSystem._disableSg02DynamicAuthority(); sim.dispose(); });
  assert.equal(await physicsSystem.prepareBackend(state, {}), true);
  if (tethered) {
    const result = registry.get('actions').kernel.attachments.create({
      defId: 'tether_standard', ownerId: player.id, targetId: anchor.id,
      sourceWorld: { ...player.pos, y: 0 }, targetWorld: { ...anchor.pos, y: 0 },
    });
    assert.equal(result.ok, true, result.reason);
  }
  const key = (code, pressed) => registry.get('input').ingestLaneDomEvent({ type: pressed ? 'keydown' : 'keyup', code, pressed });
  const pressF = () => { key('KeyF', true); sim.step(SIM_DT); key('KeyF', false); sim.step(SIM_DT); };
  return { sim, state, player, anchor, key, pressF };
}

function presentFlight(t, f) {
  const { state, sim } = f;
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 5000);
  camera.position.set(60, DEFAULT_ZOOM, 0);
  camera.updateMatrixWorld();
  state.render = { scene: new THREE.Scene(), camera, viewport: { height: 1080 } };
  const fx = Object.create(vfx), ear = Object.create(audio);
  fx.init(sim);
  ear.init(sim);
  // The flight HUD subscribes only on the presentation side of the bridge.
  const hud = Object.create(masslineHud);
  const previous = globalThis.document;
  try {
    globalThis.document = {};
    hud.init(sim);
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
  t.after(() => { hud.destroy(); ear.destroy(); fx.destroy(); });
  const plays = [], captions = [], streaks = [], lights = [], cuts = [];
  sim.bus.on('tether:cut', p => cuts.push(p));
  ear.play = (id, opts) => { plays.push({ id, opts }); return { id }; };
  ear._emitPresentationCaption = text => captions.push(text);
  fx._sustainEffect = role => lights.push(role);
  const spawn = fx._leanEffects.spawnStreak.bind(fx._leanEffects);
  fx._leanEffects.spawnStreak = (...args) => {
    const slot = spawn(...args);
    if (slot >= 0) streaks.push({ life: args[5], axis: args[8] });
    return slot;
  };
  return { fx, cable: fx._tetherCable, plays, captions, streaks, lights, cuts };
}

test('a real F catch sends one nick of light to the hook and pulls one thin line straight', async t => {
  const f = await flightFixture(t, { speed: 76, mooring: true });
  const { fx, cable, plays, lights, captions } = presentFlight(t, f);
  const u = cable.mesh.material.uniforms;
  f.pressF();
  fx._updateTetherCable(0);
  assert.equal(plays.filter(p => p.id === 'sfx.tetherLatch').length, 1);
  assert.ok(f.state.render.scene.children.filter(o => o.name.startsWith('sf-tether')).length === 1, 'the whole Rope is one draw');
  assert.equal(u.uRopeNick.value[0], -1, 'no light until the line takes weight');
  const pixels = () => masslineCableScreenWidthPx(cable.profile.coreHalfWidth, readLineVisualProfile(f.state).worldPerPixel);
  assert.ok(Math.abs(pixels() - 2.5) < 0.01, 'owner, 12-14: a thin line, not a thick beam');
  f.key('KeyW', true);
  const run = [];
  for (let n = 0; n < 80; n++) {
    f.sim.step(SIM_DT); fx._updateTetherCable(SIM_DT);
    if (u.uRopeNick.value[0] >= 0) run.push(u.uRopeNick.value[0]);
  }
  assert.ok(run[0] < 0.1 && Math.max(...run) > 0.99, `the load sends one from the ship to the hook (${run[0]} to ${Math.max(...run)})`);
  assert.equal(f.state.player.tether.phase, 'loaded');
  const at = cable.centerline, end = at.segments;
  for (let i = 0; i <= end; i++) {
    const off = ((at.x[i] - at.x[0]) * (at.z[end] - at.z[0]) - (at.z[i] - at.z[0]) * (at.x[end] - at.x[0]))
      / Math.hypot(at.x[end] - at.x[0], at.z[end] - at.z[0]);
    assert.ok(Math.abs(off) < 0.6, `the working line is straight, no wave on it (${off.toFixed(2)} WU at ${i}/${end})`);
  }
  assert.equal(cable.overloadMix, 0);
  assert.ok(cable.stress < 0.3);
  assert.ok(u.uRopeColor.value[0].b > u.uRopeColor.value[0].r, 'the working line stays blue');
  assert.ok(lights.includes('rope-collar') && lights.includes('rope-hook'));
  f.sim.registry.get('input').ingestLaneDomEvent({ type: 'wheelVerb', action: 'reelIn', phase: 'toggle' });
  for (let n = 0; n < 4; n++) f.sim.step(SIM_DT);
  for (const [id, text] of [['sfx_tether_strain_creak', "Easy — she's straining."],
    ['sfx_massline_reel_whine', 'Reeling in.']]) {
    const voices = plays.filter(p => p.id === id);
    assert.ok(voices.length && voices.every(p => p.opts.captionOwned), id);
    assert.equal(captions.filter(c => c === text).length, voices.length, text);
  }
  const whole = cable.core.indexCount;
  // Take it to its limit the way the game does: fire through the taut, moored line.
  const rock = f.anchor.pos, me = f.player.pos, away = Math.hypot(rock.x - me.x, rock.z - me.z);
  const kick = WINCH_BRACE.snapLoad * 1.05 / WINCH_BRACE.loadPerImpulse;
  assert.ok(routeRecoilThroughWinchBrace(f.state, f.player.id,
    { x: (rock.x - me.x) / away * kick, z: (rock.z - me.z) / away * kick }), 'the line is braced');
  f.sim.step(SIM_DT);
  fx._updateTetherCable(SIM_DT);
  assert.ok(cable.overloadMix > 0.99, `at its limit (overloadMix ${cable.overloadMix})`);
  const edge = u.uRopeColor.value[0];
  assert.ok(cable.stress < 0.5, 'the colour is still on its way');
  assert.ok(cable.core.indexCount > whole, 'and strands lift off it, so colour is not the only sign');
  assert.ok(pixels() < 3, `owner, 12-14: at full load it is still thin (${pixels().toFixed(2)} px)`);
  // Hold this overloaded pose on screen through the first pull and the pair of answering pulses.
  let prior = -1;
  const beats = [];
  for (let i = 0; i < 135; ++i) {
    fx._updateTetherCable(1 / 60);
    const nick = u.uRopeNick.value[0];
    if (nick >= 0 && prior < 0) beats.push([]);
    if (nick >= 0) beats.at(-1).push(nick);
    prior = nick;
  }
  const replies = beats.filter(beat => beat[0] > 0.9 && beat.at(-1) < 0.1);
  assert.equal(edge.getHex(), MASSLINE_CABLE_RED);
  const heart = u.uRopeCore.value[0];
  assert.ok(heart.r > 0.85 && Math.max(heart.g, heart.b) < 0.2, 'red to its heart, not pink');
  assert.ok(replies.length >= 2 && replies[0].length > replies[1].length, 'uneven doublet travels from the load to the ship');
  f.state.settings.video.motionReduce = true;
  fx._updateTetherCable(1 / 60);
  assert.equal(u.uRopeNick.value[0], -1);
  assert.equal(edge.getHex(), MASSLINE_CABLE_RED, 'the stationary warning remains');
});

test('the Rope leaves the winch on the aft deck, in the first picture after F', async t => {
  const f = await flightFixture(t, { speed: 0, heading: 0, tethered: true });
  const { fx, cable } = presentFlight(t, f);
  f.sim.step(SIM_DT);
  fx._updateTetherCable(SIM_DT);
  assert.equal(f.state.player.tether.active, true);
  assert.ok(f.anchor.pos.x < f.player.pos.x, 'the target is astern');
  assert.ok(cable.mesh.visible);
  const { x, z, ay } = cable.centerline, home = f.state.world.frameOrigin ?? { x: 0, z: 0 };
  const lead = x[0] + home.x - f.player.pos.x, side = z[0] + home.z - f.player.pos.z;
  const c = Math.cos(f.player.rot), s = Math.sin(f.player.rot);
  // The middle of the Hitch's capstan drum, [-6, 2.95, 0] on the model.
  assert.ok(Math.hypot(c * lead + s * side + 5.12, ay - f.player.pos.y - 2.52, c * side - s * lead) < .5,
    `the first point is on the capstan (${lead.toFixed(1)}, ${ay.toFixed(1)}, ${side.toFixed(1)})`);
  assert.equal(cable.mesh.material.uniforms.uRopeColor.value[0].getHex(), MASSLINE_CABLE_BLUE, 'a slack line is plain blue');
});

test('F holds and lets go on its own step while the hook and the tail are only drawn', async t => {
  const f = await flightFixture(t, { speed: 76 });
  const { fx, cable } = presentFlight(t, f);
  const joints = () => Object.values(f.state.combat.attachments.byId).filter(a => a.state === 'active').length;
  const press = () => { f.key('KeyF', true); f.sim.step(SIM_DT); f.key('KeyF', false); fx._updateTetherCable(SIM_DT); };
  const drawnLength = () => Math.hypot(cable.tip.x - cable.endpointScratch.ax, cable.tip.z - cable.endpointScratch.az);
  press();
  assert.ok(f.state.player.tether.active && joints() === 1, 'the catch is real on the step F goes down');
  assert.ok(cable.wasActive && drawnLength() < cable.endpointScratch.chord * .3, 'the hook has only just left the winch');
  for (let n = 0; n < 6; n++) { f.sim.step(SIM_DT); fx._updateTetherCable(SIM_DT); }
  assert.ok(Math.abs(drawnLength() - cable.endpointScratch.chord) < .01, 'and it has landed a tenth of a second later');
  press();
  assert.ok(!f.state.player.tether.active && joints() === 0, 'the joint is gone on the step F goes down');
  assert.ok(!cable.wasActive && cable.mesh.visible, 'the tail is still on its way home');
  const flash = fx._apexFlare;
  assert.ok(flash.active);
  let pictures = 1;
  for (; cable.mesh.visible && pictures < 60; pictures++) {
    f.sim.step(SIM_DT); fx._updateTetherCable(SIM_DT);
    fx._t += SIM_DT; fx._updateApexFlare(SIM_DT);
    assert.deepEqual([flash.ends[0].x, flash.ends[0].z], [cable.endpointScratch.ax, cable.endpointScratch.az],
      'the release flash burns at the winch the tail is going into');
  }
  assert.ok(pictures * SIM_DT > .15 && pictures * SIM_DT <= .2, `${pictures} pictures`);
});

test('a working Rope is drawn straight through a whole swing, reeling included', async t => {
  let worst = 0, most = 0, frames = 0;
  for (const anchorKind of ['heavy', 'wasp', 'crate']) {
    const f = await flightFixture(t, { speed: 76, anchorKind });
    const { fx, cable } = presentFlight(t, f);
    f.pressF();
    f.key('KeyW', true);
    f.key('KeyD', true);
    let held = 0;
    for (let n = 0; n < 420; n++) {
      if (n === 240) f.sim.registry.get('input').ingestLaneDomEvent({ type: 'wheelVerb', action: 'reelIn', phase: 'toggle' });
      f.sim.step(SIM_DT); fx._updateTetherCable(SIM_DT);
      const line = f.state.player.tether;
      held = line.active && (line.phase === 'loaded' || line.phase === 'overload') ? held + 1 : 0;
      if (held < 20) continue; // a third of a second to pull out the slack it hung with
      const spare = line.restLength - Math.hypot(f.anchor.pos.x - f.player.pos.x, f.anchor.pos.z - f.player.pos.z);
      most = Math.max(most, spare);
      const px = Math.abs(cable.bow) / readLineVisualProfile(f.state).worldPerPixel;
      worst = Math.max(worst, px);
      if (px > 2 && process.env.SAY) console.log(anchorKind, n, line.phase, px.toFixed(1), spare.toFixed(3), line.load?.toFixed(2));
      frames++;
    }
  }
  t.diagnostic(`${frames} loaded pictures, worst sag ${worst.toFixed(2)} px, most spare line ${most.toFixed(3)} units`);
  assert.ok(frames > 400 && worst < 2, `${worst.toFixed(1)} px over ${frames} pictures`);
});

test('the Rope turns from blue to red by what is on it, through a real swing', async t => {
  const starter = NEW_GAME_STARTERS.find(s => s.shipId === 'ship_kestrel');
  const share = { 10: [0, 0.001], 35: [0, 0.3], 150: [0.5, 0.9], rock: [0.85, 1] };
  for (const [load, [least, most]] of Object.entries(share)) {
    const f = await flightFixture(t, { speed: 0, radius: 95, ...(load === 'rock' ? { anchorKind: 'rock' } : { tonnes: Number(load) }),
      fittings: fittingsFromDefaultModules('ship_kestrel', starter.fittedModules) });
    const { fx, cable } = presentFlight(t, f);
    // Read it off the row the sim worker sends, as the game does.
    const row = { attachmentCapacity: 1, attachments: new Float64Array(COMBAT_DRAW_ATTACHMENT.STRIDE) };
    const committed = f.state.render.combatLine = createCommittedLineView();
    // It must never flicker: count each turn of the colour bigger than a twentieth. One snatch of a slack line
    // is a pair of them, there and back; a flicker is a third inside half a second.
    let turns = 0, way = 0, mark = 0, before = -Infinity, last = -Infinity, closest = Infinity;
    const fly = steps => {
      for (let n = 0; n < steps; n++) {
        f.sim.step(SIM_DT);
        committed.apply({ ...row, attachmentCount: fillCommittedLine(f.state, row, 0), epoch: 1, tick: f.state.tick });
        fx._updateTetherCable(SIM_DT);
        const moved = cable.stress - mark;
        if (moved * way > 0 || Math.abs(moved) > 0.05) {
          if (moved * way < 0) {
            turns++;
            closest = Math.min(closest, f.state.tick - before);
            before = last;
            last = f.state.tick;
          }
          way = Math.sign(moved);
          mark = cable.stress;
        }
      }
    };
    f.pressF();
    f.key('KeyW', true);
    f.key('KeyD', true);
    fly(120);
    turns = way = 0; // the yank of the catch may show and pass
    mark = cable.stress;
    fly(300);
    const reads = `${load} reads ${(cable.stress * 100).toFixed(0)}% red`;
    t.diagnostic(reads);
    assert.ok(committed.tether && cable.stress >= least && cable.stress <= most, reads);
    assert.equal(cable.ropeFrame.fray, 0, 'and it is not about to part');
    // A rock is held by its face, so it rocks on the line and the pull on the hull breathes with it.
    if (load !== 'rock') assert.equal(turns, 0, `${load}: from there the colour only climbs`);
    // Hauled in hard, then paid out: the line goes slack and tight again every few steps.
    for (const [code, steps] of [['BracketLeft', 90], ['BracketRight', 150]]) {
      f.key(code, true); fly(steps); f.key(code, false); fly(60);
    }
    if (load !== 'rock') assert.ok(turns <= 3, `${load}: up for the reel and back down (${turns} turns)`);
    assert.ok(closest > 30, `${load}: no flicker, three turns in ${closest} steps`);
  }
});

test('a Twin Bridle rope, which has no pilot end, is as thin as the pilot\'s own and no thinner', async t => {
  const hull = 'ship_drifter';
  const f = await flightFixture(t, { anchorKind: 'wasp', speed: 0, hull,
    fittings: fittingsFromDefaultModules(hull, ['mod_twin_bridle_m']) });
  const other = f.sim.spawn(makeShipEntitySpec('ship_wasp', { team: 1, pos: { x: 0, z: 90 } }));
  const { fx, cable } = presentFlight(t, f);
  // Two F presses, each aimed the way the worker lane publishes the mouse.
  const input = f.sim.registry.get('input');
  for (const [i, end] of [f.anchor, other].entries()) {
    const at = { x: end.pos.x, z: end.pos.z };
    input.ingestLaneDomEvent({ type: 'mousemove', clientX: 400 + i * 80, clientY: 300, overFlightCanvas: true });
    input.ingestLaneDomEvent({ type: 'cursorProjection', ...at, tetherPointer: { ...at, active: true } });
    f.sim.step(SIM_DT);
    f.pressF();
  }
  assert.equal(f.state.player.remoteMassline?.active, true, 'the two ships are bridled');
  assert.equal(f.state.player.tether.active, false, 'and the pilot holds no line of their own');
  fx._updateTetherCable(SIM_DT);
  assert.ok(cable.mesh.visible);
  const end = cable.centerline.segments, camera = f.state.render.camera;
  const distance = Math.hypot(camera.position.x - (cable.centerline.x[0] + cable.centerline.x[end]) / 2,
    camera.position.y - 1.5, camera.position.z - (cable.centerline.z[0] + cable.centerline.z[end]) / 2);
  const px = masslineCableScreenWidthPx(cable.profile.coreHalfWidth,
    worldSizeForPixels(distance, 1, camera.fov, f.state.render.viewport.height));
  assert.ok(px > 2.49 && px < 3, `the same hairline, not a thread (${px.toFixed(2)} px)`);
});

test('a fast payload leaving a slack line is still a throw: no launch, no drop, the throw counts', async t => {
  const f = await flightFixture(t, { speed: 140, anchorSpeed: 40, radius: 100, tethered: true,
    extraSystems: [masslineTelemetry, masslineThrow, heroBeat, swarmJuice] });
  const { sim, state } = f;
  state.run = { kind: 'adventure' };
  const { fx, plays, captions, streaks, cuts } = presentFlight(t, f);
  const ratings = [], feedback = [], validations = [];
  sim.bus.on('tether:releaseRated', p => ratings.push(p));
  sim.bus.on('massline:releaseValidated', p => validations.push(p));
  for (const event of ['massline:throw', 'hero:beat', 'swarm:masteryStamp']) {
    sim.bus.on(event, () => feedback.push(event));
  }
  sim.step(SIM_DT);
  const line = state.player.tether;
  assert.ok(sim.registry.get('actions').kernel.attachments.reel(line.attachmentId, 1).ok);
  for (let n = 0; n < 3; n++) { sim.step(SIM_DT); fx._updateTetherCable(SIM_DT); }
  assert.equal(line.phase, 'slack');
  plays.length = captions.length = streaks.length = 0;
  f.pressF();
  assert.equal(cuts.length, 1);
  assert.ok(!cuts[0].slackDrop, 'a body flying on as ammunition is not a drop');
  assert.equal(cuts[0].launchDv, 0, 'a slack line launches nothing');
  const [rating] = ratings;
  assert.ok(rating.restLength > rating.distance && rating.restLength - rating.distance < 2.5);
  assert.ok(rating.deliberate && !rating.slackDrop);
  assert.ok(feedback.includes('massline:throw'), 'the throw still counts for combat, tumble and missions');
  assert.ok(!plays.some(p => p.id === 'sfx_rope_drop' || p.id === 'sfx_rope_launch'));
  assert.ok(!streaks.some(s => s.life === 0.30), 'no launch streak without a launch');
});

test('F launch reads the queued kick and exit velocity, while letting go at rest only drops the line', async t => {
  for (const speed of [0, 76]) {
    const f = await flightFixture(t, { speed, tethered: true });
    const { fx, plays, captions, streaks, cuts } = presentFlight(t, f);
    if (speed) f.key('KeyW', true);
    for (let n = 0; n < 65; n++) { f.sim.step(SIM_DT); fx._updateTetherCable(SIM_DT); }
    plays.length = captions.length = streaks.length = 0;
    f.pressF();
    assert.equal(cuts.length, 1);
    const [cut] = cuts;
    const launch = streaks.filter(s => s.life === (cut.razor ? 0.45 : 0.30));
    if (speed) {
      assert.ok(cut.launchDv > 0);
      assert.equal(f.state.masslineReleaseVerdict?.targetId, f.anchor.id);
      assert.equal(launch.length, 1);
      assert.equal(launch[0].axis, Math.atan2(cut.velocity.z, cut.velocity.x));
      assert.equal(plays.filter(p => p.id === (cut.razor ? 'sfx_rope_launch_razor' : 'sfx_rope_launch')).length, 1);
      assert.ok(!plays.some(p => p.id === 'sfx_rope_drop'));
    } else {
      assert.equal(cut.slackDrop, true);
      assert.equal(cut.launchDv, 0);
      assert.ok(!f.state.masslineReleaseVerdict, 'no grade pill for a drop');
      assert.equal(launch.length, 0);
      assert.deepEqual(plays.map(p => p.id), ['sfx_rope_drop']);
      assert.equal(captions.length, 0);
    }
  }
});

test('F latch on a heavy rock kicks the pilot along the swing as the rope comes tight (12% up to 30, twice that for the Hitch)', async (t) => {
  for (const [speed, expected] of [[100, 24], [30, 7.2], [300, 60]]) {
    // Beside a ship whose rope was simply there, for what flight and rope do by themselves in the meantime.
    const f = await flightFixture(t, { anchorKind: 'heavy', speed });
    const free = await flightFixture(t, { anchorKind: 'heavy', speed, tethered: true });
    let told = null, last = speedOf(f.player), worst = 0;
    f.sim.bus.on('tether:latched', (p) => { told = p.catchDv; });
    f.pressF(); free.sim.step(SIM_DT); free.sim.step(SIM_DT);
    assert.equal(f.state.player.tether.active, true, `speed ${speed}: F latched the rock`);
    for (let i = 0; i < 8; i++) {
      f.sim.step(SIM_DT); free.sim.step(SIM_DT);
      worst = Math.max(worst, speedOf(f.player) - last);
      last = speedOf(f.player);
    }
    const kick = speedOf(f.player) - speedOf(free.player);
    t.diagnostic(`speed ${speed}: kick ${kick.toFixed(1)}, told ${told.toFixed(1)}, expected ${expected}, most in one step ${worst.toFixed(1)}`);
    assert.ok(Math.abs(Math.abs(told) - expected) < 0.05, `the catch says ${told}`);
    assert.ok(Math.abs(kick - expected) < 4, `kick ${expected}, got ${kick}`);
    assert.ok(worst < 0.4 * expected, `no step carries more than its share (${worst})`);
  }
});

test('a rope let go before it comes tight never kicks', async (t) => {
  // Flying in at the rock: the rope hangs slack all the way.
  const f = await flightFixture(t, { anchorKind: 'heavy', speed: 60, closing: 100 }), { player, sim } = f;
  let told = 0;
  sim.bus.on('tether:latched', (p) => { told = p.catchDv; });
  f.pressF();
  const before = speedOf(player);
  for (let i = 0; i < 20; i++) sim.step(SIM_DT);
  assert.equal(f.state.player.tether.phase, 'slack', 'it hangs slack');
  f.pressF();
  assert.equal(f.state.player.tether.active, false, 'let go');
  for (let i = 0; i < 20; i++) sim.step(SIM_DT);
  assert.ok(Math.abs(told) > 10, `the catch had a kick in it (${told})`);
  assert.ok(speedOf(player) <= before + 0.5, `${before} to ${speedOf(player)}`);
});

test('no contact kick at relative rest, on a lighter anchor, or on a Wasp (mass decides)', async (t) => {
  const rest = await flightFixture(t, { anchorKind: 'heavy', speed: 0 });
  rest.pressF();
  rest.sim.step(SIM_DT);
  assert.equal(rest.state.player.tether.active, true);
  assert.ok(Math.abs(tangentialSpeed(rest.player, rest.anchor)) < 2, 'rest latch gives no kick');

  for (const anchorKind of ['crate', 'wasp']) {
    const f = await flightFixture(t, { anchorKind, speed: 100 });
    const before = tangentialSpeed(f.player, f.anchor);
    f.pressF();
    f.sim.step(SIM_DT);
    assert.equal(f.state.player.tether.active, true, `F latched the ${anchorKind}`);
    const after = tangentialSpeed(f.player, f.anchor);
    t.diagnostic(`${anchorKind}: tangential ${before.toFixed(1)} -> ${after.toFixed(1)}`);
    assert.ok(Math.abs(after - before) < 3, `no kick when the ${anchorKind} is the lighter body (arm share < 0.5)`);
  }
});

test('once a held turn has started it, plain thrust holds a round orbit on the loaded line (no feathering)', async (t) => {
  const f = await flightFixture(t, { anchorKind: 'heavy', speed: 76, tethered: true });
  f.key('KeyW', true);
  let swept = 0, previous = Math.atan2(f.player.pos.z, f.player.pos.x), engaged = 0, sampled = 0;
  for (let tick = 0; tick < 360; tick++) {
    if (tick === 20) f.key('KeyD', true); // the rope is tight by now
    if (tick === 40) f.key('KeyD', false);
    f.sim.step(SIM_DT);
    const bearing = Math.atan2(f.player.pos.z - f.anchor.pos.z, f.player.pos.x - f.anchor.pos.x);
    swept += wrap(bearing - previous);
    previous = bearing;
    if (tick < 60) continue;
    sampled++;
    const radius = Math.hypot(f.player.pos.x - f.anchor.pos.x, f.player.pos.z - f.anchor.pos.z);
    assert.ok(radius > 70 && radius < 180, `tick ${tick}: round orbit radius ${radius.toFixed(0)}`);
    if (f.player._flightFrame?.orbitAssist?.active) engaged++;
  }
  t.diagnostic(`orbit assist engaged ${engaged}/${sampled} settled ticks, swept ${(swept / Math.PI).toFixed(2)} half-turns`);
  assert.ok(engaged >= sampled * 0.9, 'assist stays engaged on plain held thrust');
  assert.ok(Math.abs(swept) > Math.PI, 'the ship really goes around');
  assert.ok(speedOf(f.player) > 40, `held thrust keeps orbit speed (${speedOf(f.player).toFixed(0)} m/s)`);
});

test('on-line forward accel is +15% in the kernel, under the unchanged ceiling', () => {
  assert.equal(ORBIT_ON_LINE_ACCEL_MULT, 1.15);
  const profile = PROPULSION_PROFILES.drive_reaction_m;
  const body = { pos: { x: 120, z: 0 }, vel: { x: 0, z: 0 }, rot: Math.PI / 2, angVel: 0, mass: 28, inertia: 900 };
  const base = { dt: SIM_DT, body, profile, runtime: createPropulsionRuntime(profile) };
  const free = stepPropulsion({ ...base, runtime: createPropulsionRuntime(profile), input: { throttle: 1, assistMode: 'assisted' } });
  const orbit = { armShare: 1, yawCeiling: 2.6, radius: 120, direction: 1, orbitalYawRate: 0, headingError: 0, tangent: Math.PI / 2, radialSpeed: 0 };
  const onLine = stepPropulsion({ ...base, runtime: createPropulsionRuntime(profile), input: { throttle: 1, assistMode: 'assisted', orbitDrive: orbit } });
  const accelOf = (r) => Math.hypot(r.telemetry.acceleration.x, r.telemetry.acceleration.z);
  const freeAccel = accelOf(free);
  const lineAccel = accelOf(onLine);
  assert.ok(freeAccel > 0 && lineAccel > freeAccel, `on-line accel ${lineAccel} vs free ${freeAccel}`);
  assert.ok(Math.abs(lineAccel / freeAccel - 1.15) < 0.02, `ratio ${(lineAccel / freeAccel).toFixed(3)}`);
  // Ceiling kept: at the headroom limit the bonus spends nothing past it.
  const spent = stepPropulsion({ ...base, runtime: createPropulsionRuntime(profile),
    input: { throttle: 1, assistMode: 'assisted', orbitDrive: { ...orbit, orbitalYawRate: 3 } } });
  assert.ok(accelOf(spent) < 1, 'no drive past the headroom ceiling');
});

async function releaseDv(t, wound) {
  const f = await flightFixture(t, { anchorKind: 'heavy', speed: 76, radius: 90, tethered: true });
  f.key('KeyW', true);
  f.key('KeyD', true);
  for (let i = 0; i < (wound ? 240 : 45); i++) f.sim.step(SIM_DT);
  if (wound) {
    f.key('ShiftLeft', true);
    for (let i = 0; i < 90; i++) f.sim.step(SIM_DT);
  }
  for (const code of ['KeyW', 'KeyD', 'ShiftLeft']) f.key(code, false);
  const before = speedOf(f.player);
  f.pressF();
  for (let i = 0; i < 7; i++) f.sim.step(SIM_DT); // the launch is spread over eight steps
  assert.equal(f.state.player.tether.active, false, 'F released the line');
  return { before, after: speedOf(f.player), dv: speedOf(f.player) - before };
}

test('release launch grows with turns held, up to the new ceiling', async (t) => {
  const lazy = await releaseDv(t, false);
  const wound = await releaseDv(t, true);
  t.diagnostic(`lazy ${lazy.before.toFixed(0)} -> ${lazy.after.toFixed(0)} (dv ${lazy.dv.toFixed(1)}); `
    + `wound ${wound.before.toFixed(0)} -> ${wound.after.toFixed(0)} (dv ${wound.dv.toFixed(1)})`);
  assert.ok(wound.dv > lazy.dv + 15, 'a wound orbit releases clearly harder than a lazy one');
  assert.ok(wound.dv <= 135, `release stays under the 130 ceiling (dv ${wound.dv.toFixed(1)})`);
  assert.ok(wound.dv <= wound.before * 0.45 + 10, 'release stays within the 45% share');
});

test('F detaches at once mid-reel, in slow time, and after a pause', async (t) => {
  // Mid-reel: reel-in held through the context wheel lane, line shortening.
  const reel = await flightFixture(t, { anchorKind: 'heavy', speed: 76, tethered: true });
  reel.key('KeyW', true);
  for (let i = 0; i < 30; i++) reel.sim.step(SIM_DT);
  reel.sim.registry.get('input').ingestLaneDomEvent({ type: 'wheelVerb', action: 'reelIn', phase: 'toggle' });
  for (let i = 0; i < 20; i++) reel.sim.step(SIM_DT);
  assert.equal(reel.state.player.tether.reeling, true, 'the line is reeling in');
  reel.pressF();
  assert.equal(reel.state.player.tether.active, false, 'F detaches mid-reel, on the press');

  // Slow time: published timeScale at slow-time value, steps at quarter dt as
  // the production clock paces them.
  const slow = await flightFixture(t, { anchorKind: 'heavy', speed: 76, tethered: true });
  slow.key('KeyW', true);
  for (let i = 0; i < 30; i++) slow.sim.step(SIM_DT);
  slow.state.timeScale = 0.25;
  for (let i = 0; i < 8; i++) slow.sim.step(SIM_DT / 4);
  slow.key('KeyF', true);
  slow.sim.step(SIM_DT / 4);
  assert.equal(slow.state.player.tether.active, false, 'F detaches in slow time, on the press');

  // After a pause: screen stack holds pause, then clears; the next F lets go.
  const paused = await flightFixture(t, { anchorKind: 'heavy', speed: 76, tethered: true });
  paused.key('KeyW', true);
  for (let i = 0; i < 30; i++) paused.sim.step(SIM_DT);
  paused.state.ui.screenStack = ['pause'];
  for (let i = 0; i < 30; i++) paused.sim.step(SIM_DT);
  assert.equal(paused.state.player.tether.active, true, 'the line survives the pause');
  paused.state.ui.screenStack = [];
  paused.pressF();
  assert.equal(paused.state.player.tether.active, false, 'F detaches at once after the pause');
});


// PLAY-ROPE-NO-SILENT-NO-WORDS: every Rope refusal says what to do next, through the live
// onboarding latch-denial streak. Presentation (_showHint) is stubbed; the streak counting and
// the line choice are the real handler's.
test('each latch denial reason gives its exact hint line; Swarm says wreck, Adventure rock', async t => {
  const fixture = (runKind) => {
    const sim = createSimulation({ seed: 47, systems: [onboarding], updateOrder: [] });
    const { state } = sim;
    const player = sim.spawn(makeShipEntitySpec('ship_kestrel', {
      team: 0, isPlayer: true, player: state.player, pos: { x: 0, z: 0 }, rot: 0,
    }));
    state.playerId = player.id;
    state.run = { kind: runKind };
    const shown = [];
    sim.registry.get('onboarding')._showHint = (key, text) => { shown.push([key, text]); };
    t.after(() => sim.dispose());
    const deny = (reason) => {
      for (let i = 0; i < 3; i++) sim.bus.emit('tether:latchDenied', { reason });
      assert.equal(shown.length, 1, `${reason} speaks once`);
      const [key, text] = shown.pop();
      assert.equal(key, 'masslineLatchDenied');
      sim.bus.emit('tether:latched', {});
      return text;
    };
    return deny;
  };
  const adventure = fixture('adventure');
  assert.equal(adventure('no-target'), 'Aim at a rock.');
  assert.equal(adventure('no_target'), 'Aim at a rock.');
  assert.equal(adventure('out-of-range'), 'Fly closer, then rope.');
  assert.equal(adventure('out_of_range'), 'Fly closer, then rope.');
  assert.equal(adventure('some_unlisted_cause'), 'Fly closer, then rope.');
  assert.equal(adventure('spool_out'), 'Spool repairing. Hold on.');
  assert.equal(adventure('target_socket_unavailable'), 'Rope a rock instead.');

  const swarm = fixture('survival');
  assert.equal(swarm('no-target'), 'Aim at a wreck.');
  assert.equal(swarm('target_socket_unavailable'), 'Rope a wreck instead.');
});

test('reeling during a drill approach says the drill has the rock, once however long held', async t => {
  const f = await flightFixture(t, { speed: 0 });
  const { sim, state, player } = f;
  const rock = sim.spawn({
    type: 'asteroid', pos: { x: 240, z: 0 }, radius: 40, mass: 6000, collides: true, data: {},
    physicsBody: {
      schemaVersion: 1, radius: 40, mass: 6000, inertiaY: 400000, dynamic: true, ccd: false,
      material: 'payload', revision: 0,
    },
  });
  // The rock spawns after the fixture's backend prep, so its body joins on a second prep.
  assert.equal(await sim.registry.get('physics').prepareBackend(state, {}), true);
  const created = sim.registry.get('actions').kernel.attachments.create({
    defId: 'tether_standard', ownerId: player.id, targetId: rock.id,
    sourceWorld: { ...player.pos, y: 0 }, targetWorld: { x: 200, z: 0 },
  });
  assert.equal(created.ok, true, `the line is on the rock (${created.reason})`);
  const { attachment } = created;
  const denials = [], toasts = [];
  sim.bus.on('tether:lineControlDenied', p => denials.push(p));
  sim.bus.on('toast', p => toasts.push(p));
  sim.bus.emit('drill:approachRequested', { asteroidId: rock.id, attachmentId: attachment.id });
  sim.step(SIM_DT);
  sim.registry.get('input').ingestLaneDomEvent({ type: 'wheelVerb', action: 'reelIn', phase: 'toggle' });
  for (let n = 0; n < 30; n++) sim.step(SIM_DT);
  const drill = denials.filter(p => p.reason === 'drill_approach');
  assert.equal(drill.length, 1,
    `one drill denial however long held (${denials.map(p => p.reason).join(',')})`);
  assert.ok(toasts.some(p => p.text === 'Line reel-in blocked: the drill has the rock'),
    `the words reach the pilot (${toasts.map(p => p.text).join(' | ')})`);
});

// FX-SHIP-RELEASES: a hull's trick has its own voice, words and mark on the frame it really happens.
for (const [hull, voice, words] of [
  ['ship_kestrel', 'sfx_trick_catch', /throws you round/],
  ['ship_wasp', 'sfx_trick_burn', /locks its line/],
  ['ship_hornet', 'sfx_trick_fling', /fires you out/],
]) {
  test(`${hull} speaks and draws its own trick once, and the other two hulls' never`, async t => {
    const f = await flightFixture(t, { hull, speed: 90, tethered: hull === 'ship_hornet', mooring: true });
    const { fx, plays, streaks } = presentFlight(t, f);
    f.key('KeyW', true);
    for (let n = 0; n < 30; n++) { f.sim.step(SIM_DT); fx._updateTetherCable(SIM_DT); }
    plays.length = streaks.length = 0;
    if (hull === 'ship_wasp') { f.key('ShiftLeft', true); f.sim.step(SIM_DT); f.sim.step(SIM_DT); } else f.pressF();
    assert.deepEqual(plays.filter(p => /^sfx_trick_/.test(p.id)).map(p => p.id), [voice]);
    assert.ok(!plays.some(p => p.id === 'sfx_rope_launch' || p.id === 'sfx_boost_whoosh'), 'it replaces the plain voice');
    assert.ok(streaks.length >= 6 && streaks.length <= 24, `one readable mark inside the pool (${streaks.length} streaks)`);
    f.state.settings.accessibility = { ...f.state.settings.accessibility, captions: true };
    const owner = { state: f.state, rt: {}, _emitPresentationCaption() {} };
    assert.match(emitAdmittedRecipeCaption(owner, voice, RECIPES.find(r => r.id === voice), {}, 'sfx').baseText, words);
  });
}
