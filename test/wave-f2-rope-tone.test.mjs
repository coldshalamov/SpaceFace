// A single Elementary rope follows the player even in a swarm of NPC tethers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { audio } from '../src/audio/audioSystem.js';
import { requestMinimalActionAudio } from '../src/audio/minimalActionAudio.js';
import { TETHER_TONE_SILENCE } from '../src/audio/masslineInstrument.js';

test('the live Line climbs through three loads, ducks, quiets under reduced motion and releases in one tick', () => {
  const plays = [];
  const host = Object.create(audio);
  const tether = { active: true, phase: 'loaded', load: 0.1 };
  host.state = { tick: 100, mode: 'flight', player: { tether }, settings: { video: {} }, entities: new Map() };
  host.rt = { ctx: { currentTime: 0 }, _elemNode: {}, _elemCore: { render() {} }, sidechainDuck: 1 };
  host._applyPriorityCue = host._emitPresentationCaption = () => {};
  host.play = recipeId => { plays.push(recipeId); return { recipeId }; };
  host._pushElementaryVoices(0.25);
  const line = host.rt._elemVoice;
  for (let i = 2; i < 72; i++) host.state.entities.set(i, { tether: { active: true, load: 1 } });
  for (const load of [0.5, 0.95]) {
    const old = { ...line };
    tether.load = load;
    host._pushElementaryVoices(0.25);
    assert.equal(host.rt._elemVoice, line);
    assert.ok(line.ropeHz > old.ropeHz && line.heardRope > old.heardRope);
  }
  const open = line.heardRope;
  host.rt.sidechainDuck = 0.38;
  host._pushElementaryVoices(0.25);
  assert.ok(line.heardRope < open && line.heardRope > 0);
  host.rt.sidechainDuck = 1;
  host.state.settings.video.motionReduce = true;
  host._pushElementaryVoices(0.25);
  assert.ok(line.heardRope > TETHER_TONE_SILENCE && line.heardRope < open);
  tether.active = false;
  tether.phase = 'released';
  host._pushElementaryVoices(1 / 60);
  assert.equal(line.ropeGain, TETHER_TONE_SILENCE);
  const snap = requestMinimalActionAudio(host, 'release', { classification: 'messy', deliberate: true }, host.state.tick);
  assert.ok(snap.played);
  assert.equal(plays.at(-1), 'sfx_rope_release_snap');
  host._onMasslineInstrument('break', { reason: 'tether_overload' });
  assert.equal(plays.at(-1), 'sfx.tetherSnap');
});
