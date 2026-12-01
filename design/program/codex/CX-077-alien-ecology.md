# CX-077: The alien ecology. Living things in the deep that obey the same physics and change how you fight

Chunk: O · Wave 7 (stage two, after the §8 bar holds) · Owners: build_map Chunk O (read it) and the encounter system

## The lead's call: three species, each a physics behaviour, not a monster with HP
| Species | Behaviour | What it does to the fight |
|---|---|---|
| **Drift kelp** | long tethered strands that anchor to rocks and sway with currents (gravity wells) | snags the Line: latching kelp swings you as if it were a heavy anchor, and ships tangle in it |
| **Shellbacks** | slow, armoured grazers that eat ore off rocks | knock-on: when hit they curl and become cannonballs (law 2) |
| **Swarmlight** | a school of glowing motes that flock away from engines and toward heat | it lights the space (CX-050), reveals cold-drifting Ghosts (CX-039), and parts around your Plow |

## Build
1. Each species as a sim behaviour, deterministic and calm (R11: they never attack unless struck).
2. Placement in two deep-space regions on the Adventure map (Act II+), and one Swarm twist (`swarmlight-tide`,
   CX-020).
3. The look follows CX-051's primitives plus a simple instanced mesh per species.

## Targets
| Target | Measure |
|---|---|
| Each species's behaviour test passes (the kelp snags the Line, shellbacks curl and fly, swarmlight flees engines) | the tests |
| 0 unprovoked attacks in 30 min of bot play | the bot |

## Don'ts
- No HP-sponge creatures. No ecology before stage one's gate.
