import { runtimeAssetUrl } from '../core/runtimeAssetUrl.js';
import { checkScorePack, scoreLevels, ORBIT_RATE, ORBIT_BARS, ORBIT_TRIMS } from './scoreStems.js';
import { createSpinPhaser } from './spinPhaser.js';

async function loadRecording(ctx, file, signal) {
  const response = await fetch(runtimeAssetUrl(file, import.meta.url), { signal });
  if (!response.ok) throw new Error(`${file} returned ${response.status}`);
  return ctx.decodeAudioData(await response.arrayBuffer());
}

function stop(rows, at) {
  for (const { source } of rows) {
    try { source.stop(at); } catch { /* failed before start */ }
  }
}

// One transport per band. Network completions only publish buffers. The next band tick
// starts the entire take, including silent tracks, at the same point in the same bar.
export function createScoreLayerPlayer(ctx, out, packs, load = loadRecording, client = null) {
  let active = null;
  let fading = [];
  const levels = {};

  function cut(at = ctx.currentTime) {
    active?.spin?.release(at, 0.005);
    stop(fading, at + 0.025);
    fading = [];
    for (const row of active?.playing || []) {
      if (!row.level && !row.pending) continue;
      row.gain.cancelScheduledValues(ctx.currentTime);
      row.gain.setTargetAtTime(0, at, 0.005);
      row.level = 0;
      row.pending = false;
    }
  }

  function retire(until) {
    const now = ctx.currentTime;
    stop(fading, now);
    fading = active?.playing || [];
    active?.spin?.release(now);
    active?.controller.abort();
    active = null;
    if (!fading.length) return;
    const at = Math.max(now, until - 0.35);
    for (const row of fading) {
      row.gain.cancelScheduledValues(now);
      row.gain.setTargetAtTime(0, at, 0.09);
    }
    stop(fading, at + 0.55);
  }

  async function prepare(take, pack) {
    const { rows, seconds } = checkScorePack(take.id, pack, ctx.sampleRate);
    take.seconds = seconds;
    const buffers = [];
    // Serial decode bounds transient memory and stops promptly on the first bad layer.
    for (const [role, { file, gain }] of rows) {
      const buffer = await load(ctx, file, take.controller.signal);
      if (active !== take) return;
      if (![1, 2].includes(buffer.numberOfChannels) || !Number.isFinite(buffer.duration)
          || Math.abs(buffer.duration - seconds) > 2 / ctx.sampleRate) {
        throw new Error(`${file} must be mono or stereo and exactly ${seconds} s`);
      }
      buffers.push({ role, buffer, trim: gain });
    }
    take.buffers = buffers;
    take.status = 'ready';
  }

  async function draw(take) {
    take.seconds = take.timing.barS * ORBIT_BARS;
    const buffers = [];
    for (const [role, trim] of Object.entries(ORBIT_TRIMS)) {
      const pcm = await client.requestOrbitPcm(take.id, role);
      if (active !== take) return;
      const frames = Math.round(take.seconds * ORBIT_RATE);
      if (!Array.isArray(pcm) || pcm.length !== 2 || pcm.some(ch => ch?.length !== frames)) {
        throw Error('Orbit part unavailable');
      }
      const buffer = ctx.createBuffer(2, pcm[0].length, ORBIT_RATE);
      pcm.forEach((ch, index) => buffer.getChannelData(index).set(ch));
      buffers.push({ role, buffer, trim });
    }
    take.buffers = buffers;
    take.status = 'ready';
  }

  function fail(take, error) {
    if (active !== take) return;
    take.spin?.destroy();
    stop(take.playing, ctx.currentTime);
    take.playing = [];
    take.buffers = null;
    take.status = 'fallback';
    take.error = String(error);
  }

  function select(id, origin, timing) {
    retire(origin);
    if (!id) return;
    const pack = Object.hasOwn(packs, id) ? packs[id] : null;
    if (!pack && !client?.requestOrbitPcm) return;
    const take = { id, origin, timing, bars: pack?.bars ?? ORBIT_BARS, source: pack ? 'wav' : 'orbit',
      controller: new AbortController(), playing: [], status: 'loading' };
    active = take;
    take.ready = (pack ? prepare(take, pack) : draw(take)).catch(error => fail(take, error));
  }

  function start(take, at) {
    const bars = Math.round((at - take.origin) / take.timing.barS);
    const offset = (bars % take.bars) * take.timing.barS;
    for (const { buffer, trim, role } of take.buffers) {
      const source = ctx.createBufferSource();
      const node = ctx.createGain();
      node.gain.value = 0;
      const spin = role === 'motion' && ctx.createOscillator && ctx.createPeriodicWave && ctx.createBiquadFilter
        ? createSpinPhaser(ctx, node, out, take.id) : null;
      if (spin) take.spin = spin;
      else node.connect(out);
      source.connect(node);
      source.buffer = buffer;
      source.loop = true;
      // A bar seldom occupies an integer number of samples. Compensate that rounding only.
      const ratio = buffer.duration / take.seconds;
      source.playbackRate.value = ratio;
      const row = { source, gain: node.gain, role, trim, level: 0 };
      source.onended = () => {
        spin?.destroy();
        source.disconnect();
        if (!spin) node.disconnect();
        source.onended = null;
        const index = fading.indexOf(row);
        if (index >= 0) fading.splice(index, 1);
      };
      take.playing.push(row);
      source.start(at, offset * ratio);
    }
    take.buffers = null;
    take.start = at;
    take.status = 'playing';
  }

  function follow(facts, parts, beat, bar) {
    const take = active;
    if (!take || take.status === 'fallback' || take.status === 'loading') return;
    try {
      if (take.status === 'ready') start(take, bar);
      scoreLevels(facts, parts, levels);
      const singing = ctx.currentTime >= take.start && (levels.motion || levels.bed)
        && !['aftermath', 'breath', 'dock', 'encore'].includes(facts.mode);
      take.spin?.follow(singing ? facts.spin : 0, facts.sweep);
      for (const row of take.playing) {
        const level = levels[row.role];
        if (level === row.level) continue;
        const rising = level > row.level;
        const at = Math.max(take.start, rising && row.role !== 'lift' ? beat : bar);
        // A reversal before the line replaces the queued move. Never rewind the source.
        row.gain.cancelScheduledValues(ctx.currentTime);
        row.gain.setTargetAtTime(level * row.trim, at, take.timing.beatS * (rising ? 0.22 : 0.55));
        row.level = level;
        row.pending = true;
      }
    } catch (error) { fail(take, error); }
  }

  return {
    select, follow, cut,
    get orbitLive() { return active?.source === 'orbit' && active.status === 'playing' && ctx.currentTime >= active.start - 0.1; },
    get ready() { return active?.ready; },
    inspect() {
      return {
        id: active?.id, status: active?.status || 'procedural', error: active?.error,
        start: active?.start, source: active?.source,
        spinHz: active?.spin?.hz || 0,
        targets: Object.fromEntries((active?.playing || []).map(row => [row.role, row.level])),
      };
    },
    destroy() {
      active?.spin?.destroy();
      active?.controller.abort();
      stop(active?.playing || [], ctx.currentTime);
      stop(fading, ctx.currentTime);
      active = null;
      fading = [];
    },
  };
}
