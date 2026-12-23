# Flight and physics

One world unit is shown to players as one metre.

### FLY-01 How fast do ships fly?

**Decision.** Cruise 210 light, 195 middle, 155 heavy. Boost ×1.6, ×1.5, ×1.4. Top powered speed 438.75. The engine limits what it adds, never speed you earned from a swing or a hit.

**Why.** Cruise crosses a resting picture in about 1.4 s, as fast as a person can read.

**Check.** Release faster than cruise and coast. Nothing eats the speed.

**Now.** Partly — 195 and 438.75 are live. The class spread is in `src/data/flightFeelEnvelopes.js` in part.

**Picture.** No

### FLY-02 How quickly do they answer?

**Decision.** Light, middle, heavy: 90 % of cruise in 0.9, 1.3, 2.0 s. Half turn in 0.45, 0.65, 1.0 s. Full stop in 0.8, 1.2, 1.9 s. These replace the live 4.0 s stop.

**Why.** You should know the ship from ten seconds of flying.

**Check.** Same turn, same stop, three starters.

**Now.** Partly — `src/data/flightFeelEnvelopes.js`. The stop is slower than this; no row yet.

**Picture.** No

### FLY-03 Does a load slow me down?

**Decision.** No tax on thrust, turning or top speed. Mass on the line does the work. Your ship leans and sways more, the drum strains, the hum drops.

**Why.** A made-up slowdown would feel like a debuff. Real pull feels like weight.

**Check.** Boost away from a pack with eight aboard, and get away.

**Now.** Partly — live physics already pulls. Rows FX-LOAD-SHOWS and FX-SHIP-BODY-LANGUAGE open.

**Picture.** No

### FLY-04 What happens when I hit things?

**Decision.** Bumping never damages the pilot's own hull from its own ramming. A contact staggers at 3, damages others from 8 and tumbles from 18 WU/s. A wall bank keeps 60 % of your speed and sheds what it must off the haul (ROPE-12). A bad corner costs ships off the ball, not health.

**Why.** Boosting into trouble is the fun. Punish greed, not speed.

**Check.** Nobody dies to their own corner.

**Now.** Partly — contact rules and the wall bank are live (SIM-WALL-BANK, 086fe2e33c). Shedding wrecks waits for SIM-HAUL-KNOCKS.

**Picture.** No

### FLY-05 What does orbit help do?

**Decision.** While roped and turning with a swing, the ship eases toward the swing's line. It never starts or picks a direction, and your turn always wins. Full, half or off in Settings.

**Why.** Two thumbs should reach a clean lap. The choice stays theirs.

**Check.** Hands off for two laps, then reverse on command.

**Now.** Built — `orbitAssistStrength` in `src/systems/tetherGameplay.js`, with its setting in `src/core/defaultSettings.js`.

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
