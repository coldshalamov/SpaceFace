# CX-024: Run Over → Again in five seconds, with a summary that makes you want one more

> **The moving picture behind the plate is reserved (2026-12-02):** `design/program/WISH-THE-REPLAY.md`. Build the
> plate and the best-moment **still** exactly as written here. The still stays: it is the picture under reduced
> motion and the fallback when there is no recording. Do not change `crucibleResultsScreen.stage()`, the kill-cam
> tape or the replay stage.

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

## Director's review · 2026-12-02 (this wins where the text above differs)

**Verdict: the Run over screen is strong when the player died and thin when the run ended any other way.**

Looked at: the bench shot `crucible-results` of today's tree at 1280×720 (a death), and `04b-swarm-run-over.png` in
`.devshots/play-route/source-720-d3d11-after-cook-receipt/` (2026-12-02, a run ended early).

**Strong, keep exactly:** after a death the left column has `Run over`, Kiln's line in amber, `Killed by` with the
weapon and direction, `Best moment`, three figures (Round, Kills, Best chain), `Your build`, a large
`Again · Enter`, then `Same seed`, `Hangar`, `Menu`, `Share`. The right half is a **Fatal blow** panel: the hull
with the direction of the killing hit, shield, armour and hull at the end, and the last five hits as bars. This is
the best screen in the game for telling a player why they lost. Do not rebuild it from the "Chosen" list above;
most of that list already exists here.

**Weak 1: no death, no right half.** When the run was ended early or won, the Fatal blow panel has nothing to
show, and the right half of the screen is empty floor (the 2026-12-02 frame). The screen looks unfinished in exactly
the case a returning player sees most, a quit.
**Fix:** the right panel is always present, in the same frame and size as the Fatal blow panel
(`src/ui/screens/crucible.js`, the results layout in `src/ui/orrery/crucibleResultsLayouts.js`):
- death: Fatal blow, as shipped;
- ended early or won: a **Your run** panel. Top: the hull's plan picture (the image the Fatal blow panel already
  draws) with its mounts labelled. Below: `Rounds` as thirty small pips, filled to the round reached, each fifth pip
  larger (the boss rounds). Below: the picks taken this run as up to six of the same branch chips the "Pick one"
  cards use. No new art.
**Check:** bench shots `crucible-results`, `crucible-results-win`, and a new `crucible-results-early` at both sizes
show a filled right half; nothing in the left column moves.

**Weak 2: Again is not yet fast.** Target: Again → first control in ≤ 3 s on the owner's laptop, median ≤ 2 s. The
room is already built and lit; only the simulation resets. Measure it in the play-route check and print it in the
receipt. This is the target that matters most on this screen.

**Add, small:** `▲` or `▼` against the player's best, 12 px, beside each of the three figures, if the figures do
not already show it.

**Optional, after CX-181 lands:** on Again the house lights drop and come up over 1.2 s, and the floor's marks fade
with them. The lights are the cut.
