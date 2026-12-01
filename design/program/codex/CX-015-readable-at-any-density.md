# CX-015: Readable at any density. Find your ship in half a second, read every hit in one frame

Chunk: B/I · Wave 3 · Owners: presentation (player ship emphasis, threat telegraphs, hit marks), the HUD danger cues,
and the camera

## The bar
Law 5, and §8.6: at 50 bodies the player finds their ship in under a second, can name what is about to hurt them, and
nothing they did not start is exploding. The F2 list in `24_FINISH_PROGRAM.md` adds "find yourself in 0.5 s; every hit
reads in one frame".

## Creative call (made)
- **Approaches considered:**
  - (A) an outline on the player's ship;
  - (B) the player's own light: a warm key light that rides with your hull and lights the deck under you;
  - (C) desaturating everything else;
  - (D) a pointer;
  - (E) your hull's unique silhouette and trim colour.
- **Chosen:** B+E. Your ship carries its own small warm work-light pool on the deck or rock below it (a real light,
  landing on surfaces: `01_THE_GAME.md` §6), and only your hull uses the player trim colour. No outline (a sticker),
  no ring.
- **Threats:**
  - every attack telegraph is on the attacker's body: lights charging, its pose, a short directional streak toward
    you;
  - no floating icons over enemies;
  - incoming damage from off-screen gets a short red edge wedge pointing at the source, under 0.8 s.
- **Anchor:** Hades. You always find Zagreus at a glance (his own light and colour), and every enemy wind-up is drawn
  on the enemy.

## Build
1. **A density test harness:** `scripts/density-test.mjs`. Spawn 50 bodies (20 enemies, 30 rocks and debris) around
   the player at the CX-007 bot's camera, render 30 random frames, and for each:
   - (a) the player-ship locator. A vision check (your own) plus a pixel metric: the player hull's mean luminance
     contrast against a 64 px surround, which must be ≥ 3:1;
   - (b) every enemy whose attack lands within 1 s has a visible tell in that frame (from the sim's telegraph state).
2. **The player light** and trim exclusivity (no enemy uses the player trim hue, within ±15° of hue).
3. **The tells on the body,** for every enemy kind in Swarm rounds 1-10. Audit, then fill the missing ones.
4. **Hit marks:** a damage-direction wedge, never text, never a marker that looks like a target (COMBAT-READ-1's lesson).

## Targets
| Target | Measure |
|---|---|
| Player hull contrast ≥ 3:1 in 30 of 30 density frames | the harness |
| 100% of attacks landing within 1 s have an on-body tell in the frame | the harness |
| The CX-007 bot's "danger reads" (telegraph → evade) median ≤ 450 ms for the ordinary skill level | `metrics.json` |
| Filmstrip of 50 bodies: the lead can find the ship in each frame at a glance | the frames, side by side |

## Don'ts
- No outlines, rings, floating arrows over enemies, or desaturation of the world. No screen shake.
