// The isolated opening has no flight mixer. Unlock once on an existing input
// gesture and run a muted resonator until the first load goes on the wire.
export function tareWire(site) {
  let motor, drive;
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
      // The low casing vibration survives the cut and the horn envelope.
      motor = ctx.createOscillator();
      motor.type = 'triangle';
      drive = ctx.createGain();
      drive.gain.value = 0;
      motor.connect(drive).connect(ctx.destination);
      motor.start();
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
    const stand=site.climb?.tow?.stand;
    const horn=stand?.horn;
    if (stand?.ignition) {
      const spin=Math.min(1,Math.hypot(p.vel.x,p.vel.z)/110);
      motor.frequency.setTargetAtTime(48+spin*21+1.3*Math.sin(now*8),now,.09);
      drive.gain.setTargetAtTime(level*(.07+spin*.04),now,.06);
    }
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
  return { unlock, draw, dispose() {
    if (!ctx) return;
    if (!site.climb?.tow?.stand?.title || ctx.state !== 'running') {
      ctx.close();
      return;
    }
    drive.gain.setTargetAtTime(0,ctx.currentTime,.045);
    motor.onended=()=>ctx.close();
    motor.stop(ctx.currentTime+.2);
  } };
}
