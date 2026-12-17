// fh2-feel-verbs-mastery-marks — the presentation half of the mastery feats: the detector
// (swarmJuice) forwards the achievements store's once-ever `feat:earned { id, wave }` for the
// six verb firsts to the HUD stamp surface, each with its stamp text; hero-beat feats add no
// sound (their beat already played), the other three play one quiet cue. Live producer: real
// `feat:earned` bus events, exactly as the achievements ledger emits them.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { AUDIO_RECIPE_BY_ID, resolveAudioCueRecipeId } from '../src/audio/audioSystem.js';
import {
  SWARM_MASTERY_STAMPS,
  SWARM_MASTERY_STAMP_CUE,
  swarmJuice,
} from '../src/systems/swarmJuice.js';
import { SWARM_MASTERY_STAMP_TTL_S, swarmJuiceHud } from '../src/ui/swarmJuiceHud.js';
import { ui } from '../src/ui/uiRoot.js';

function boot({ kind = 'survival', ruleset = 'swarm', touchEnvelope = true } = {}) {
  const state = createGameState(9);
  state.mode = 'flight';
  state.simTime = 2;
  state.run = createRunState({ kind, ruleset, seed: 4242 });
  // Adventure flight never leaves the default envelope (phase 'inactive' is its in-flight
  // sentinel; runSession.begin stamps only non-adventure runs) — the regression boot must
  // leave it untouched so the stamp paint path meets the real Adventure shape.
  if (touchEnvelope) {
    state.run.phase = 'active';
    state.run.wave = 3;
  }
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit(event, payload) { emitted.push({ event, payload }); raw.emit(event, payload); },
  };
  const ctx = { state, bus, helpers: {} };
  swarmJuice.init(ctx);
  swarmJuiceHud.init(ctx);
  const cleanup = () => { swarmJuice.destroy(); swarmJuiceHud.destroy(); };
  return { state, bus, emitted, cleanup };
}

const stamps = (h) => h.emitted.filter((e) => e.event === 'swarm:masteryStamp').map((e) => e.payload);
const cues = (h) => h.emitted.filter((e) => e.event === 'audio:cue').map((e) => e.payload);

const STAMPS = Object.freeze({
  clean_tow: 'CLEAN TOW',
  hopper_swing: 'HOPPER SWING',
  tug_won: 'TUG WON',
  first_rope: 'FIRST ROPE',
  first_throw: 'FIRST THROW',
  razor_release: 'FIRST RAZOR RELEASE',
  throw_kill_heavy: 'HEAVY GOES DOWN',
  plough_kill: 'PLOUGH KILL',
  tk_box_3: 'BIG BOX',
});
const HERO = Object.freeze(['razor_release', 'throw_kill_heavy', 'plough_kill']);

test('the stamp table includes Adventure marks and the verb firsts', () => {
  assert.deepEqual(Object.keys(SWARM_MASTERY_STAMPS).sort(), Object.keys(STAMPS).sort());
  for (const id of HERO) assert.equal(SWARM_MASTERY_STAMPS[id].hero, true, `${id} is a hero beat`);
  for (const id of ['first_rope', 'first_throw', 'tk_box_3']) {
    assert.equal(SWARM_MASTERY_STAMPS[id].hero, false, `${id} is not a hero beat`);
  }
});

test('each stamped feat id earns one stamp with its text, through the live bus', (t) => {
  const h = boot();
  t.after(h.cleanup);
  for (const [id, text] of Object.entries(STAMPS)) {
    h.bus.emit('feat:earned', { id, wave: 4 });
    const mine = stamps(h).filter((s) => s.id === id);
    assert.equal(mine.length, 1, `${id} stamps once`);
    assert.equal(mine[0].text, text, `${id} stamps "${text}"`);
    assert.equal(mine[0].wave, 4, 'the wave rides the stamp receipt');
    assert.equal(mine[0].hero, HERO.includes(id), `${id} hero flag`);
  }
  assert.equal(stamps(h).length, 9);
});

test('chain_25 and clean_round earn silently here; unknown and malformed ids stamp nothing', (t) => {
  const h = boot();
  t.after(h.cleanup);
  for (const payload of [
    { id: 'chain_25', wave: 7 },
    { id: 'clean_round', wave: 2 },
    { id: 'no_such_feat', wave: 1 },
    { wave: 1 },
    { id: 42, wave: 1 },
    null,
    undefined,
  ]) {
    h.bus.emit('feat:earned', payload);
  }
  assert.deepEqual(stamps(h), [], 'no stamp for the silent two, unknowns, or junk');
  assert.deepEqual(cues(h), [], 'and no sound either');
});

test('a repeated id stamps once per run; a fresh run re-arms only what the store re-earns', (t) => {
  const h = boot();
  t.after(h.cleanup);
  h.bus.emit('feat:earned', { id: 'first_rope', wave: 1 });
  h.bus.emit('feat:earned', { id: 'first_rope', wave: 1 });
  h.bus.emit('feat:earned', { id: 'first_rope', wave: 2 });
  assert.equal(stamps(h).filter((s) => s.id === 'first_rope').length, 1, 'one stamp in the run');
  assert.equal(cues(h).length, 1, 'and its quiet cue only once');

  h.bus.emit('run:started', {});
  h.bus.emit('feat:earned', { id: 'first_rope', wave: 1 });
  assert.equal(stamps(h).filter((s) => s.id === 'first_rope').length, 2,
    'the next run stamps again if the store somehow re-earns it (the store itself never does)');
});

test('hero-beat feats request no sound and no stop; the other three play one quiet cue', (t) => {
  const h = boot();
  t.after(h.cleanup);
  for (const id of HERO) h.bus.emit('feat:earned', { id, wave: 3 });
  assert.deepEqual(cues(h), [], 'razor/heavy/plough stamps add NO extra sound');
  assert.equal(h.state.timeScale, 1, 'no world stop on a hero stamp');

  for (const id of ['first_rope', 'first_throw', 'tk_box_3']) {
    h.bus.emit('feat:earned', { id, wave: 3 });
  }
  const heard = cues(h);
  assert.equal(heard.length, 3, 'one quiet cue per non-hero stamp');
  for (const cue of heard) {
    assert.equal(cue.id, SWARM_MASTERY_STAMP_CUE.id);
    assert.notEqual(cue.id, 'sfx_round_clear', 'the round-clear voice is never borrowed');
    assert.ok(cue.gain <= 0.5, `the stamp cue is quiet (gain ${cue.gain})`);
    const rid = resolveAudioCueRecipeId(cue.id);
    assert.ok(rid && AUDIO_RECIPE_BY_ID[rid], `${cue.id} resolves to a registered recipe (${rid})`);
  }
  assert.equal(h.state.timeScale, 1, 'no world stop on a quiet stamp either');
});

test('the stamp reaches the HUD model top-centre for 0.9 s, in Swarm and in Adventure', (t) => {
  for (const run of [
    { kind: 'survival', ruleset: 'swarm' },
    { kind: 'adventure', ruleset: null, touchEnvelope: false },
  ]) {
    const h = boot(run);
    t.after(h.cleanup);
    if (run.kind === 'adventure') {
      assert.equal(h.state.run.phase, 'inactive',
        'Adventure boot leaves the envelope untouched: phase stays the inactive in-flight sentinel');
    }
    h.state.simTime = 5;
    h.bus.emit('feat:earned', { id: 'plough_kill', wave: 6 });
    assert.equal(stamps(h).length, 1, `${run.kind} door stamps`);
    assert.equal(SWARM_MASTERY_STAMP_TTL_S, 0.9, 'the stamp holds 0.9 s');
    assert.deepEqual(swarmJuiceHud._stamp, {
      id: 'plough_kill',
      text: 'PLOUGH KILL',
      until: 5 + SWARM_MASTERY_STAMP_TTL_S,
    }, `${run.kind} door: the HUD model carries the stamp and its 0.9 s hold`);
    swarmJuice.destroy();
    swarmJuiceHud.destroy();
  }
});

test('Adventure regression: the untouched inactive envelope paints the stamp through update', (t) => {
  const h = boot({ kind: 'adventure', ruleset: null, touchEnvelope: false });
  assert.equal(h.state.run.phase, 'inactive',
    'the real Adventure flight envelope: phase inactive, never stamped active');

  // Minimal fake document so update()'s paint path runs headless (the shim shape the
  // machine-kill-word rig uses for this HUD): elements only need append/remove/text/hidden.
  class FakeEl {
    constructor(tag) {
      this.tagName = tag; this.children = []; this.className = ''; this.textContent = '';
      this.hidden = false; this.dataset = {}; this.style = {}; this.parentNode = null; this.id = '';
    }
    appendChild(child) { this.children.push(child); child.parentNode = this; return child; }
    removeChild(child) {
      const i = this.children.indexOf(child);
      if (i >= 0) this.children.splice(i, 1);
      child.parentNode = null;
      return child;
    }
    setAttribute() {}
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  }
  const prevDoc = globalThis.document;
  globalThis.document = {
    head: new FakeEl('head'),
    body: new FakeEl('body'),
    createElement: (tag) => new FakeEl(tag),
    getElementById: () => null,
  };
  t.after(() => {
    h.cleanup();
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  });

  h.state.simTime = 5;
  h.bus.emit('feat:earned', { id: 'first_throw', wave: 1 });
  assert.equal(stamps(h).length, 1, 'Adventure feat stamps at the detector');
  swarmJuiceHud.update(1 / 60, h.state);
  const dom = swarmJuiceHud._dom;
  assert.ok(dom && dom.stamp, 'update built the stamp node');
  assert.equal(dom.root.hidden, false, 'the root shows for the stamp alone outside Swarm');
  assert.equal(dom.stamp.hidden, false,
    'REGRESSION: stamp visible on Adventure flight despite phase inactive (was _hide() every frame)');
  assert.equal(dom.stamp.textContent, 'FIRST THROW', 'the painted stamp carries its text');
  // FX-20: the chain meter and boss bar left this lane for the one Swarm run plate uiRoot owns.
  // Outside a Swarm run uiRoot frames no plate, and the lane's own Swarm cards stay down.
  assert.equal(dom.hero, undefined, 'the transient lane carries no chain meter of its own');
  ui._frameSwarmRunDisplay(h.state);
  assert.equal(ui.swarmRunDisplay ?? null, null, 'the stamp paints alone: no Swarm run plate beside it');
  for (const furniture of ['calls', 'card', 'bossDown', 'tally']) {
    assert.equal(dom[furniture].hidden, true, `the stamp paints alone: no Swarm ${furniture} beside it`);
  }
  assert.equal(dom.slam.hidden, true, 'the stamp paints alone: no slam beside it');

  h.state.simTime = 5 + SWARM_MASTERY_STAMP_TTL_S + 0.01;
  swarmJuiceHud.update(1 / 60, h.state);
  assert.equal(swarmJuiceHud._stamp, null, 'the stamp expires on schedule through update');
  assert.equal(dom.root.hidden, true, 'the root hides again once the stamp is spent');
});

test('a stamp receipt with no text never reaches the model', (t) => {
  const h = boot();
  t.after(h.cleanup);
  h.bus.emit('swarm:masteryStamp', { id: 'first_rope' });
  h.bus.emit('swarm:masteryStamp', null);
  assert.equal(swarmJuiceHud._stamp, null);
});
