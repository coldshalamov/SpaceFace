# CX-137: The numbers sheet. Starting values for every tunable the plans named without a number (CX-103 tunes within ±20%)

Chunk: B/F · Wave 3 · Owners: the data files for each system. These are starting values. Where today's data already
holds a value that feels right in play (the frames and the bots agree), keep today's value and note it.

## The Line (CX-010, CX-029, CX-046, CX-107)
| Parameter | Value |
|---|---|
| Reach | 520 WU |
| Latch pick radius | 36 screen px (touch 52 px) |
| Reel speed | 260 WU/s |
| Break tension | 4× the heavier body's mass × 1 g-equivalent |
| Vibration at 90% tension | 2-3 px lateral at 30 Hz (presentation) |
| Sling window | 120 ms at the tangent; Line Class 2 widens it to 180 |
| Release-flick bonus | +12% |
| Hammer: max thrown speed | 1.8× normal |
| Whip: slack-to-taut threshold | 600 WU/s |
| Orbit ribbon | at a mass ratio ≥ 4 and ≥ 2 rad/s |

## The tumble (CX-013)
- **Spin damage** from 3 rad/s.
- **Damage:** 0.5 × spin energy, normalised.
- **Tumbler shot:** torque that produces 3.5 rad/s on a 1 t Wasp.

## Gravity wells (CX-014)
| Parameter | Value |
|---|---|
| Event radius (large well) | 140 WU |
| Pull falloff | 1/r^1.6 (fieldKernel) |
| Calm orbit radius for resting junk | ≥ 2× the event radius |
| Spaghettification | 400 ms |

## Stealth (CX-039)
| Parameter | Value |
|---|---|
| Enemy sight cone | 110°, 700 WU |
| Heat decay to cold | 3 s (Ghost T1 makes it 6% faster) |
| Shadow occlusion | a body ≥ 2× your radius on the line of sight |
| Hose noise radius (reveals you for 4 s) | 600 WU |
| Pew noise radius | 400 WU |
| Thump noise radius | 900 WU |
| Tumbler noise radius | 200 WU |

## The camera (CX-019)
| Parameter | Value |
|---|---|
| Lead-ahead | ≤ 18% of the screen |
| Threat bias | ≤ 10% |
| Zoom band | ±15% around the default |
| Spring | critically damped, settle 0.8 s |

## Wingmen and comms (CX-035, CX-044)
| Parameter | Value |
|---|---|
| Wingman follow distance | 180 WU |
| Wingman retreat | at 25% hull |
| Wingman command response | ≤ 1 s |
| Threat ratio for a successful threaten | ≥ 1.5 (80%), ≤ 0.8 (20%) |
| Bribe | 8% (Red Wake) to 15% (Kiln) of the target's cargo value |

## The density and readability tests (CX-015)
- **Player hull contrast:** ≥ 3:1 against a 64 px surround.
- **Damage wedge:** under 0.8 s.
- **The player's own light pool:** 120 WU radius, warm, at low intensity.

## Pacing (CX-020, CX-106)
- **Gates release waves** of 3-8 every 6-12 s.
- **Stragglers** hunt the player after 6 s with nothing within 900 WU (STRAGGLERS-1, landed).
- **Round clear → the next round:** 4 s, including the Crate.
