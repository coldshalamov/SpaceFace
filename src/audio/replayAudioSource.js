// Replay tap source, moved out of audioSystem.js (FND-STRUCT-SPLIT-AUDIO). Takes the
// audio host as its argument; audioSystem.getReplayAudioSource stays a one-line call.
// A recorder may tap this already gesture-started graph. It never unlocks or connects audio.
export function replayAudioSource(host) {
  const rt = host.rt;
  if (!rt?.ctx || rt.ctx.state !== 'running' || !rt.masterGain) return null;
  return { context: rt.ctx, node: rt.masterGain, tick: host.state?.tick || 0, simTime: host.state?.simTime || 0 };
}
