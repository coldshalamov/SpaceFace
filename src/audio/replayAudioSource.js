// The recorder already has the live state. It can load before the audio system.
// A recorder may tap this already gesture-started graph. It never unlocks or connects audio.
export function replayAudioSource(state, rt = state?.audioRuntime) {
  if (!rt?.ctx || rt.ctx.state !== 'running' || !rt.masterGain) return null;
  return { context: rt.ctx, node: rt.masterGain, tick: state?.tick || 0, simTime: state?.simTime || 0 };
}
