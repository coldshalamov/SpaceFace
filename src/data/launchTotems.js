// The launch totem: a post rooted in the floor with a column of white light on it. Rope it and you wind up;
// let go and you are fired where you point, through everything. The sim that runs it is systems/launchTotem.js.
//
// Beside each stands a plain worn post, 230 to 300 out, to swing off on the way in: the pack that was chasing
// is then strung in a line on the way back.

const spot = (id, x, z) => Object.freeze({ id, x, z });

export const LAUNCH_TOTEM = Object.freeze({
  radius: 14,
  height: 40,
  /** Practice has them from the start. */
  fromRound: 7,
  /** What the spin sweeps, and the scorched plate on the floor that shows it. */
  sweep: 60,
  /** From the catch to full. Holding longer buys nothing, and after `holdS` it runs down over `fadeS`. */
  chargeS: 1.5,
  holdS: 5,
  fadeS: 2,
  /** Let go inside this and it was a wrong grab: a small hop, and the light is back almost at once. */
  tapS: 0.5,
  tapDarkS: 3,
  darkS: 30,
  /** Turns a second, from the catch to full. */
  turns: Object.freeze([0.8, 4]),
  /** An empty and a full launch. */
  speed: Object.freeze([420, 700]),
  distance: Object.freeze([250, 600]),
  /** It eases to `exitSpeed` over the last stretch and gives the helm back. */
  easeOver: 100,
  exitSpeed: 170,
  /** Half the width of the lane it clears: about as wide as the spin that fired it, and the ring at the arrow's end. */
  lane: 56,
  /** What the spin throws out, wound down and wound up, and what it costs the thing thrown. */
  fling: Object.freeze([200, 340]),
  flingDamage: 26,
  /** Anything lighter goes with the shot. Anything heavier is knocked aside and takes a third of its speed. */
  heavy: 100,
  shotDamage: 90,
  /** A thrown ship is broken this long after it is hit, so its wreck flies on. */
  breakTicks: 10,
});

/** Room-local, in the frame of data/foundryHall.js and the space levels. */
export const LAUNCH_TOTEM_ROOMS = Object.freeze({
  helios_core: Object.freeze({
    bounces: 3,
    totems: Object.freeze([spot('launch_west', -250, -400), spot('launch_east', 300, -400)]),
    posts: Object.freeze([spot('swing_mid', 25, -285)]),
  }),
  cryo_drift: Object.freeze({
    bounces: 0,
    totems: Object.freeze([spot('launch_west', -280, 1100), spot('launch_east', 280, 1100)]),
    posts: Object.freeze([spot('swing_west', -110, 940), spot('swing_east', 110, 940)]),
  }),
  // Stagger the pair inside the sling's 300 WU return path. The old 290 WU
  // posts caught a returning load from round seven onward. The full spin
  // still leaves the pilot's centre outside even the swollen 155 WU throat.
  lagrange_crucible: Object.freeze({
    bounces: 0,
    clearOfCore: 130,
    totems: Object.freeze([spot('launch_north', -1108, -226), spot('launch_south', -992, 226)]),
    posts: Object.freeze([]),
  }),
});
