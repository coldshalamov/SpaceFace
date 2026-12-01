# CX-010: The Line. A light ship is a hummingbird, a heavy ship is a wrecking ball, and the player feels which one they are

Chunk: B · Wave 3 · Conflicts: CX-047 (hulls) on mass tables, so run CX-047 after this. Owner: the tether systems
(`src/systems/tetherGameplay.js`, and grep `tether`, `line`, `latch`, `reel` in `src/systems` and `src/core`).

## The owner's words (01 §9)
"when you're small the tether makes you swing around THEM like a little misquito or hummingbird they can't hit, while
maybe later you decide to play a huge ship that's way heavier, now the tether plays differently, now when you tether
something and pull, YOU PULL THEM, now they're out of control swinging behind you and you're towing them dashing them on
the rocks around you dragging them."

Law 1: mass decides who moves. The rope never refuses (R12).

## Creative call (made)
- **Contextualize:** physically the Line already conserves momentum. What is missing is the player *feeling* the mass
  ratio before and during the swing.
- **Approaches considered:**
  - (A) numbers on the HUD;
  - (B) the rope's look (thickness, sag, tension glow) encodes the ratio;
  - (C) sound: creak pitch;
  - (D) the camera leans toward the heavier body;
  - (E) the reticle shows the swing arc you are about to get.
- **Chosen:** B+C+E. The Line's tension is visible and audible, and before you latch the cursor previews who will
  orbit whom.
- **Amplified:** at a 4:1 mass ratio or beyond, the lighter body leaves a **speed ribbon** along its orbit. The
  hummingbird literally draws circles of light around the heavy, and the wrecking-ball tow throws sparks where the
  towed body scrapes rock.
- **Anchor:** Just Cause 3/4's grapple tether. The player reads at a glance whether they will be pulled or will pull,
  and that is why reeling feels good.

## Build
1. **A mass-ratio preview.** While aiming the Line (RMB/F held or hovering), the target shows a short arc glyph:
   - "you orbit it" (an arc around the target) when the target is at least 1.5× your mass;
   - "it swings behind you" (an arc behind your ship) when the target is at most 0.67×;
   - "tug-of-war" (a straight double chevron) between those.

   The glyph is drawn on the ground/deck plane, thin, with no ring (an arc of ≤ 120°, never a closed circle).
2. **Visible tension:**
   - the Line's core brightness and width scale with tension (0 → slack sag, max → taut, bright);
   - at 90% of its break or limit tension it vibrates (a 2-3 px lateral wobble at 30 Hz, presentation only).
3. **Audible tension:** a rope creak whose pitch rises with tension. A distinct **twang** on release, louder the faster
   the release.
4. **Release timing:** releasing at the tangent of the swing flings the lighter body along the tangent with its full
   velocity. Show a 150 ms tangent streak on release. The bot metric "throws that hit something within 2 s" must
   rise.
5. **The orbit ribbon** (amplified): a ribbon on the lighter body when the mass ratio is ≥ 4 and its angular velocity
   is ≥ 2 rad/s, fading over 0.6 s. One draw per ribbon, pooled.

## Targets
| Target | Measure |
|---|---|
| The CX-007 Rigger on a light hull (Hitch) latched to a ≥ 4× body reaches ≥ 2.5 rad/s orbital speed within 1.5 s | `metrics.json` hummingbird |
| A Rigger on a heavy hull (Atlas) towing ≥ 3 lighter bodies: ≥ 1 room kill per minute by dashing them into rock | the bot |
| The ten-second test is ≥ 85% for the Rigger in rounds 1-5 (up from the baseline you record) | the bot |
| Frames: a 12-frame filmstrip of a hummingbird orbit and of a wrecking tow. Each reads at a glance who is heavier. | the frames |

## Don'ts
- No rings (the preview arc is open). Never refuse a latch (R12). Never clamp the given momentum.
- Effects off must leave the bodies moving exactly the same (effects are presentation).
