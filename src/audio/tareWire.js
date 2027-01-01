// The isolated opening has no flight mixer. Unlock once on an existing input
// gesture and run a muted resonator until the first load goes on the wire.
export function tareWire(site) {
  let ctx, gain, string, latch, knock, last, sounded;
  function unlock() {
    if (!globalThis.AudioContext || site.state.settings.audio.muted) return;
    if (!ctx) {
      ctx = new AudioContext();
      gain = ctx.createGain();
      knock = ctx.createGain();
      string = ctx.createOscillator();
      latch = ctx.createOscillator();
      string.type = 'triangle';
      gain.gain.value = knock.gain.value = 0;
      string.connect(gain).connect(ctx.destination);
      latch.connect(knock).connect(ctx.destination);
      string.start();
      latch.start();
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  }
  function draw() {
    if (!ctx) return;
    const { master, sfx, muted } = site.state.settings.audio;
    const level = muted || document.hidden ? 0 : master*sfx;
    const ride = site.ride, p = site.pilot, now = ctx.currentTime;
    const horn=site.climb?.tow?.stand?.horn;
    if(!ride) {
      if(level && horn && horn!==sounded) {
        sounded=horn;
        string.type='sawtooth';
        string.frequency.setValueAtTime(330,now);
        latch.frequency.setValueAtTime(415,now);
        for(const node of [gain,knock]) {
          node.gain.cancelScheduledValues(now);
          node.gain.setValueAtTime(0,now);
          node.gain.linearRampToValueAtTime(.055*level,now+.025);
          node.gain.setTargetAtTime(0,now+.32,.055);
        }
      }
      return;
    }
    const hit = ride && Math.max(ride.caught || 0, ride.bitten || 0);
    if (level && hit && hit !== last) {
      last = hit;
      latch.frequency.setValueAtTime(820, now);
      latch.frequency.exponentialRampToValueAtTime(62, now+.105);
      knock.gain.setValueAtTime(.21*level, now);
      knock.gain.exponentialRampToValueAtTime(.0001, now+.19);
    }
    const speed = Math.hypot(p.vel.x,p.vel.z);
    const age = site.state.simTime - (hit || 0);
    string.frequency.setTargetAtTime(92+speed*3.7+172*Math.exp(-6*age)+6*Math.sin(52*age),now,.016);
    gain.gain.setTargetAtTime(p.line ? level*(.033+.12*Math.exp(-4*age)) : 0,now,.04);
  }
  return { unlock, draw, dispose() { ctx?.close(); } };
}
