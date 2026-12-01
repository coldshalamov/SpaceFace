# CX-024: Run Over → Again in five seconds, with a summary that makes you want one more

Chunk: C · Wave 3 · Owners: the Run Over screen (`src/ui/orrery/crucibleResultsLayouts.js`, `game-over` bench shot),
the restart path, and the run stats

## The bar
§8.5: five seconds or less into a new run. The owner's show beats: "Run Over, Again". The restart is the heartbeat of
Swarm's replay value.

## Creative call (made)
- **Approaches to the summary considered:**
  - (A) stats tables;
  - (B) your best moment replayed;
  - (C) the build sentence ("You were a Rigger: 41 swings, 12 room kills");
  - (D) a comparison to your best run;
  - (E) the one thing you never tried, as a nudge.
- **Chosen:** C+D+E, plus a single "best moment" still (B-lite). On the Run Over screen:
  - your build sentence (generated from the style you poured into, using CX-056's templates);
  - three numbers (round reached, room kills, best chain) each with ▲/▼ against your best;
  - one nudge line ("You never used Pin") taken from the verbs the run used least;
  - a still of your best moment: the frame of your biggest multi-kill, captured from the render to a texture when it
    happened, at one capture per run.
- **Anchor:** Hades' death screen: fast, it tells you what you did, and the door back is right there.

## Build
1. **Again in ≤ 5 s:** keep the arena, roster and shader state warm across runs. Reset the sim state, never reload
   the scene. Prove zero program compiles and zero asset loads on Again.
2. **The summary** as above. The still is captured with no hitch: a pre-allocated render target and one draw on the
   kill frame.
3. **Input:** Again is the default focus. Enter, A, Space or a tap triggers it. Esc or B goes to the title.

## Targets
| Target | Measure |
|---|---|
| Again → first control ≤ 5 s on the owner's laptop, ≤ 3 s median | the probe (`--capture=swarm` with Again) |
| 0 shader compiles and 0 network requests on Again | the counters |
| Ten consecutive Agains: no heap climb (CX-008) and no frame-time drift | the soak |
| Bench shot `game-over` passes the bench, and the lead's look in the receipt | the bench |

## Don'ts
- No ads-style pop-ups and no "rate this game". No stat tables longer than three rows.
