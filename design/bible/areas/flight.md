# Flight and physics

One world unit is shown to players as one metre.

### FLY-01 How fast do ships fly?

**Decision.** Cruise 210 light, 195 middle, 155 heavy. Boost ×1.6, ×1.5, ×1.4. Top powered speed 438.75. The engine limits what it adds, never speed you earned from a swing or a hit.

**Why.** Cruise crosses a resting picture in about 1.4 s, as fast as a person can read.

**Check.** Enter a boost from a stop, from cruise, then from a sling faster than cruise. Release Shift. The loan goes back, the sling carries on. Keep turning under power for two laps. The turn alone must never add speed. Release everything after an ordinary boost and let the ship settle. Press X after a sling and stop.

**Now.** The owner still has the flight decision. Measure the live [hull cards](../../../src/data/hullFeel.js) before revisiting the earlier targets. These are unmodified ships under manual control, rounded to the nearest metre per second.

| Ship | Cruise | Boost |
|---|---:|---:|
| Hornet, the fresh Swarm pick | 168 | 302 |
| Shiv | 224 | 403 |
| Hitch | 195 | 390 |
| Mule | 169 | 304 |
| Bastion | 150 | 270 |
| Warden | 139 | 249 |
| Atlas, the runway ship | 139 | 173 on a tap, 472 after 4.5 s of holding |

Boost is now a kick, a slap in the direction the keys point that is over in two to five steps. A full tank holds three (two on the Mule) and there is no wait between them. What it adds is lent and goes back within about a second and a half. The way to keep speed is the sling, Shift and F together at the end of a swing. It leaves at most 2.5 times cruise for good (Hornet 3), however often it is repeated on one load. A hit or a blast that lands with a kick is kept too. The Atlas is the odd one: a tap is a shrug, and held it becomes a run that breaks a row of ships. On the Hornet the fitted Battering Ram S can raise 302 to 423 during its burn. The field drive now counts only the speed it adds to an existing launch. Check this in [hull-feel](../../../test/hull-feel.test.mjs) and [helm-turn](../../../test/helm-turn.test.mjs).

**Picture.** No

### FLY-02 How quickly do they answer?

**Decision.** Light, middle, heavy: 90 % of cruise in 0.9, 1.3, 2.0 s. Half turn in 0.45, 0.65, 1.0 s. Full stop in 0.8, 1.2, 1.9 s. These replace the live 4.0 s stop.

**Why.** You should know the ship from ten seconds of flying.

**Check.** Same turn, same stop, three starters. On the Hornet, Bastion and Warden hold thrust and turn through a boost and release Shift mid-turn. Keep a broad, continuous curve on the heavy ships. Lifting the throttle must still let the pilot turn the nose away from the flight path.

**Now.** Awaiting the owner's flight, with quicker numbers than the decision. Shiv, Hitch, Mule: 90 % of cruise in 0.62, 0.95, 1.70 s. Half turn from rest in 0.55, 0.63, 1.35 s. Full stop in 0.77, 1.08, 1.75 s. The 4.0 s stop is gone. The kick is the fast answer on top of these: let go of W, turn with D, press W and Shift as the nose comes round, and a Shiv, Hitch or Mule is going back the way it came after 0.62, 0.55 and 1.37 s, where the same keys used to take 0.9, 1.05 and 2.08. `src/data/hullFeel.js`.

**Picture.** No

### FLY-03 Does a load slow me down?

**Decision.** No tax on thrust, turning or top speed. Mass on the line does the work. Your ship leans and sways more, the drum strains, the hum drops.

**Why.** A made-up slowdown would feel like a debuff. Real pull feels like weight.

**Check.** Boost away from a pack with eight aboard, and get away.

**Now.** The line already pulls. The bank follows lateral force and [helm-bank](../../../test/helm-bank.test.mjs) checks it on a moving hull. The loose spring in [hullRock](../../../src/render/hullRock.js) answers the fore-and-aft snatch. Compare a light fighter with a loaded Mule before adding another cue. FX-LOAD-SHOWS-PODS and FX-LOAD-SHOWS-HEAVY cover the cargo itself. The owner's eight-body escape remains a play check.

**Picture.** No

### FLY-04 What happens when I hit things?

**Decision.** Bumping never damages the pilot's own hull from its own ramming. A contact staggers at 3, damages others from 8 and tumbles from 18 WU/s. A wall bank keeps 60 % of your speed and sheds what it must off the haul (ROPE-12). A bad corner costs ships off the ball, not health.

**Why.** Boosting into trouble is the fun. Punish greed, not speed.

**Check.** Nobody dies to their own corner.

**Now.** Built — contact rules, the wall bank (SIM-WALL-BANK, 086fe2e33c) and shedding wrecks (SIM-HAUL-KNOCKS).

**Picture.** No

### FLY-05 What does orbit help do?

**Decision.** While roped and turning with a swing, the ship eases toward the swing's line. It never starts or picks a direction, and your turn always wins. Full, half or off in Settings.

**Why.** Two thumbs should reach a clean lap. The choice stays theirs.

**Check.** Hands off for two laps, then reverse on command.

**Now.** Built, and awaiting the owner's flight: a swing starts when a turn is held for about a quarter of a second on a tight Rope with thrust on. Then the turn key can go, but thrust stays held for the two laps: letting go of it, or braking, ends the swing. `src/core/flight/swingCommand.js`, `orbitAssistStrength` in `src/systems/tetherGameplay.js`, with its setting in `src/core/defaultSettings.js`.

**Picture.** No

### FLY-06 How does a knocked ship behave?

**Decision.** It tumbles end over end the way it was hit, engines out, and becomes a bowling ball: 0.65 s for light, 0.45 for middle, 0.25 for heavy, then small jets catch it. The pilot is never chain-stunned.

**Why.** Knocked enemies are ammunition for a moment. That is the unit of surprise.

**Check.** Shove one into a line. It hits the next instead of fighting the blow.

**Now.** Partly — tumbling is live in `src/combat/impulseKernel.js` with shorter repeats. The three times here are the target; no row yet.

**Picture.** Yes: P14

### FLY-07 How do the rooms bend physics?

**Decision.** Foundry: a floor that pulls loose metal down and stops it. Lagrange: the core bends every throw and slings a haul let go while circling. Cryo: nothing slows until it hits something. Enclosed places have weight; open ones do not.

**Why.** Learn a place in one throw.

**Check.** One identical throw in grey in each room: three different endings.

**Now.** Partly — all three laws are live, `docs/systems/swarm-arenas.md`. The Lagrange sling for a haul waits for the haul.

**Picture.** Yes: P11

### FLY-08 Does the world stay calm when I do nothing?

**Decision.** Yes. Loose bodies rest. Traffic brakes for traffic. A crash nobody caused in the last 3 s costs 15 % at most, never kills and pays nothing. Something you pushed carries your name through the whole chain.

**Why.** The world should wait for you to be the trouble.

**Check.** Watch a junction for a minute, then nudge one tug.

**Now.** Partly — provenance of a push is live. The calm rule is in `design/overhaul/00_RULINGS.md`.

**Picture.** No

### FLY-09 Which clock does the world run on?

**Decision.** One 60 Hz step in a worker. Ship, camera, Rope ends, sound and flash show the same instant. If the machine is late the world is briefly slow. It never jumps or speeds up to catch up.

**Why.** Several clocks drift apart, and the player feels it as judder.

**Check.** At least 99 % of asked-for pace in the worst ten seconds.

**Now.** Partly — the step and worker are live. Pace misses in Adventure ([engine target](../engine-target.md)).

**Picture.** No
