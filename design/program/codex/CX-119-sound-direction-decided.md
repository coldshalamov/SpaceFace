# CX-119: Sound direction, decided. Every family's character and every place's music, so no sound is a guess (implements CX-065/066/067)

Chunk: K · Wave 5 · Owners: the audio engine, the sample table (AUDIO-AUDIT-1 trimmed 70 assets on 2026-12-01: keep its
trims), and `09_SOUND.md`

**Rule:** choose existing samples that match these descriptions (AUDIO-AUDIT-1's inventory). When none matches, use no
sound (TASTE-RULES §7). Never compose new music in this plan.

## SFX families: character
| Family | Character | Pitch, envelope | Never |
|---|---|---|---|
| Light gun (Pew, Needle) | crisp, dry, short | a mid-high transient, < 120 ms | reverb tails |
| Hose | a fast mechanical purr | a continuous loop; pitch rises with spin-up | beeps |
| Heavy gun (Thump, Concussion) | a chest thud with a short tail | a low transient plus 300-600 ms decay | distortion |
| Impacts | mass-aware (CX-066): heavy = low and long, light = high and short | log pitch on reduced mass | identical repeats (±4% detune) |
| The Line | rope creak under tension; a twang on release; a snap on break | creak pitch follows tension | silence while latched |
| Powers | Pull: an inward suck rising. Shove: three thumps. Pin: a whine and a clank. Bomb: an accelerating tick, then a blast. Plow: an electric grind | — | the same sample for two powers |
| Kills | a short metal crunch, then debris tinkles that carry the direction (panned) | — | a "victory" sting |
| UI (CX-067) | soft machined clicks and slides | ≤ -20 LUFS | chimes, beeps |
| Machines (room) | a crusher's hydraulic stamp, a furnace roar, saw whine, pylon crackle | each on its cycle; ducks under combat | constant loud loops |
| Radio | a slightly band-passed voice bed (300 Hz-4 kHz) with a soft click in and out | — | robotic effects |

## Music by place (use the existing tracks; choose by mood; layered per CX-065)
| Place | Mood | Tempo | Layers (calm / tension / combat) |
|---|---|---|---|
| Title hangar | a quiet industrial dawn: hopeful, worn | 80-90 | pads only / + pulse / (n/a) |
| Swarm (the Pit) | showtime: a driving industrial groove | 120-128 | percussion bed / + bass / + leads and hits |
| Boss rounds | the same key, heavier | same | combat layer + a boss sting on arrival (CX-021) |
| The Reach and Helios | working town: warm, busy | 90-100 | ambient bed / + rhythm / + combat |
| The lanes | travel: steady motion | 100-110 | bed / + drive / + combat |
| Ceres Deep and the Quiet | cold, sparse, uneasy | 70-80 | drones / + pulse / + percussion |
| Red Wake Waste | rust and threat | 110 | bed / + low strings / + percussion |

Stingers (bar-quantised):
- round clear: a short rising hit;
- boss arrival: a low brass hit;
- boss death: a resolved chord;
- Run Over: a quiet descending phrase. Never sad, never comic.

## Mix
- **Targets** (AUDIO-AUDIT-1): music about -18 LUFS, combat SFX -14 to -16, UI -20, radio -16.
- **Under full threat** the music bows -3.1 dB (the existing `PRESSURE_MIX`).
- **The player's own shots** are never the dropped voice.

## Targets
CX-065/066/067's tests, plus: every SFX family in the table has an assigned sample or an explicit "none" in the sample
table, with a test that enumerates the families.
