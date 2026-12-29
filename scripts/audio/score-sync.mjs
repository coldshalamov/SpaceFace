// Browser transport proof with a non-musical test signal. Two identical recordings of
// opposite polarity can cancel only if they stay sample-aligned through the loop and mute.
// node scripts/fleet/game-lock.mjs run -- node scripts/sound-bench.mjs --check-sync
import assert from 'node:assert/strict';
import { scoreTemplate } from './score-pack.mjs';

export async function checkScoreSync(page, baseUrl, encodeWav) {
  const id = 'sector_helios_prime';
  const pack = scoreTemplate(id, 4)[id];
  const { bed, motion } = pack.layers;
  pack.layers = { bed, motion };
  bed.gain = 0.2;
  motion.gain = 0.17; // work mix = bed * 0.85 + motion
  const signal = new Float32Array(pack.framesAt48000);
  let seed = 337;
  for (let i = 0; i < signal.length; i++) {
    seed = Math.imul(seed, 1664525) + 1013904223 | 0;
    signal[i] = seed / 2 ** 33;
  }
  const url = baseUrl + '__score-sync__.html';
  await page.route(url, route => route.fulfill({ contentType: 'text/html', body: '<title>Score sync</title>' }));
  for (const { file } of [bed, motion]) {
    const body = encodeWav([file === bed.file ? signal : signal.map(v => -v)], 48000);
    await page.route(baseUrl + file, route => route.fulfill({ contentType: 'audio/wav', body }));
  }
  await page.goto(url);
  const result = await page.evaluate(async ({ id, pack }) => {
    const { createScoreLayerPlayer } = await import('/src/audio/scoreLayerPlayer.js');
    const { placeTiming } = await import('/src/data/scoreSheet.js');
    const timing = placeTiming(id);
    const ctx = new OfflineAudioContext(1, 26 * 48000, 48000);
    const player = createScoreLayerPlayer(ctx, ctx.destination, { [id]: pack });
    player.select(id, 0, timing);
    await player.ready;
    if (player.inspect().error) throw Error(player.inspect().error);
    const at = bar => bar * timing.barS;
    const mix = (mode, bar) => player.follow({ mode }, {}, at(bar), at(bar));
    mix('dock', 1);
    const move = (bar, fn) => ctx.suspend(at(bar) - 0.1).then(() => { fn(); return ctx.resume(); });
    const changes = [
      move(2, () => mix('work', 2)), move(5, () => player.cut()),
      move(6, () => mix('dock', 6)), move(7, () => mix('work', 7)),
    ];
    const rendered = await ctx.startRendering();
    await Promise.all(changes);
    const samples = rendered.getChannelData(0);
    const rms = (a, b) => {
      const data = samples.subarray(a * 48000, b * 48000);
      return Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length);
    };
    player.destroy();
    return { solo: rms(4, 5), firstNull: rms(9, 12), resumed: rms(17, 18), secondNull: rms(22, 25) };
  }, { id, pack });
  console.log(result);
  assert.ok(result.solo > 0.005 && result.resumed > 0.005, 'bed must actually play');
  assert.ok(result.firstNull < 1e-6 && result.secondNull < 1e-6, 'layers drifted or restarted');
}
