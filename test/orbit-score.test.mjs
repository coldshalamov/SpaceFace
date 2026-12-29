import test from 'node:test';
import assert from 'node:assert/strict';
import { renderAudioPcmRequest } from '../src/audio/audioPcmWorker.js';
import { createAudioPcmWorkerClient } from '../src/audio/audioPcmWorkerClient.js';
import { createScoreLayerPlayer } from '../src/audio/scoreLayerPlayer.js';
import { ORBIT_BARS, ORBIT_RATE, STEM_ROLES, MAX_PACK_BYTES, scoreSheetFor } from '../src/audio/scoreStems.js';
import { PLACE_SCORES, placeTiming } from '../src/data/scoreSheet.js';

test('six arrangements and a transposed sector render four bounded eight-bar stereo loops each', () => {
  for (const place of [...Object.keys(PLACE_SCORES), 'sector_dione_lane']) {
    const sheet = scoreSheetFor(place);
    const frames = Math.round(ORBIT_BARS * ORBIT_RATE * sheet.beatsPerBar * 60 / sheet.bpm);
    assert.ok(frames * 8 * STEM_ROLES.length <= MAX_PACK_BYTES);
    for (const role of STEM_ROLES) {
      const { kind, pcm } = renderAudioPcmRequest({ kind: 'orbit', place, role });
      assert.equal(kind, 'orbit');
      assert.equal(pcm.length, 2);
      assert.notEqual(pcm[0].buffer, pcm[1].buffer);
      for (const channel of pcm) {
        assert.equal(channel.length, frames);
        let peak = 0, energy = 0;
        for (let i = 0; i < frames; i++) {
          peak = Math.max(peak, Math.abs(channel[i]));
          energy += channel[i] ** 2;
        }
        assert.ok(peak < 1 && energy / frames > 0.0001, [place, role, peak].join(' '));
        assert.ok(Math.abs(channel[0] - channel.at(-1)) < 0.04, [place, role, 'seam'].join(' '));
      }
    }
  }
});

test('no render on the main thread when a worker is unavailable or returns a partial take', async () => {
  const id = 'sector_helios_prime';
  const timing = placeTiming(id);
  const ctx = { currentTime: 0 };
  for (const client of [createAudioPcmWorkerClient({ WorkerImpl: null }),
    { requestOrbitPcm: () => [new Float32Array(Math.round(timing.barS * ORBIT_BARS * ORBIT_RATE))] }]) {
    const player = createScoreLayerPlayer(ctx, {}, {}, undefined, client);
    player.select(id, 0, timing);
    await player.ready;
    assert.equal(player.inspect().status, 'fallback');
    assert.match(player.inspect().error, /unavailable/);
    assert.equal(player.orbitLive, false);
  }
});

test('leaving a sector drops its pending work, and an installed recording takes priority', async () => {
  const id = 'cryo_drift';
  const timing = placeTiming(id);
  const requested = [];
  let finish;
  const client = { requestOrbitPcm(place, role) {
    requested.push([place, role]);
    return new Promise(resolve => { finish = resolve; });
  } };
  const pack = { ...scoreSheetFor(id), bars: 8, layers: { bed: { file: 'assets/audio/music/test.wav', gain: 0.5 } } };
  const load = async () => ({ duration: timing.barS * 8, numberOfChannels: 2 });
  const player = createScoreLayerPlayer({ currentTime: 0, sampleRate: 48000 }, {}, { [id]: pack }, load, client);
  player.select('helios_core', 0, placeTiming('helios_core'));
  const first = player.ready;
  player.select(id, 1, timing);
  finish(null);
  await Promise.all([first, player.ready]);
  assert.deepEqual(requested, [['helios_core', 'bed']]);
  assert.equal(player.inspect().source, 'wav');
  assert.equal(player.inspect().status, 'ready');
  player.destroy();
});
