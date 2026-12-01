# CX-065: Adaptive music. The score breathes with the fight, per place, with no gaps or jumps

Chunk: K · Wave 5 (sound is last, R8) · Owners: the audio engine (`src/audio/**`), the music assets, `09_SOUND.md`, and
AUDIO-AUDIT-1's receipt (2026-12-01: coverage, loudness, voice caps)

## Creative call (made)
- **Approaches considered:**
  - (A) track per mode;
  - (B) vertical layers (calm, tension, combat) crossfaded by intensity;
  - (C) horizontal re-sequencing (bar-synced section swaps);
  - (D) stingers on events;
  - (E) diegetic music (station PA, ship radio).
- **Chosen:** B+D, with E in stations.
  - Each place (title, each Swarm arena, Helios, the lanes, each region) has 3 vertical layers on one tempo-locked
    loop.
  - An intensity value (0-1, computed from the threat count, recent damage and the player's speed) drives the layer
    gains with 1.5 s smoothing.
  - Stingers fire on boss arrival, boss death, round clear and Run Over, quantised to the next beat.
  - In stations the music comes from the room (the PA, low-passed).
- **Anchor:** DOOM (2016) and Hades' layered scores: the music knows when the fight starts, without the player
  noticing a switch.

## Build
1. **The intensity model** (presentation-side, reading sim snapshots), with a test that maps scripted states to
   expected intensity.
2. **The layer mixer:** sample-accurate looping (no gap or click: check the loop points), tempo-locked layers and
   bar-quantised stingers.
3. **Assets:** use the existing music. If a place lacks layers, split the existing track's stems if available.
   Otherwise one layer plus a low-pass and gain scheme (calm = low-passed and quiet; combat = full). No new
   composition in this plan.
4. **Ducking** under heavy combat SFX (AUDIO-AUDIT-1's numbers).

## Targets
| Target | Measure |
|---|---|
| 0 audible gaps at loop points: sample-level continuity at each loop boundary | an offline render test |
| Layer transitions never step more than 3 dB within 100 ms (smooth) | an offline render test |
| Stingers land within 20 ms of a beat boundary | an offline render test |

## Don'ts
- Never more than one music source playing outside a crossfade. No music in menus louder than in-game (-18 LUFS
  target).
