# CX-013: The tumble: knocked ships go end over end like TIE fighters, and the Tumbler gun makes it a build

Chunk: B · Wave 3 · Owners: the tumble presentation (TUMBLE-ANIM-1, REVIEW-RENDER-1 and COMBAT-READ-2 receipts in
`.devshots/director/marathon/`), the weapon data, and `src/combat/**`

## The owner's words (01 §9, verbatim)
"that long-distance gravity blast laser thing that shoots pretty far away and doesn't do any damage but it sends them
tumbling, triggering a satisfying animation wherein the enemies are tumbling like a Tie Fighter end over end adn they do
get damage though when they smash into an object or crash into a black hole."

Destination build *The Undertaker*: Ghost · Tumbler gun · gravity well: "punt them into the dark from out of sight".

## Creative call (made)
- **Contextualize:** the tumble is the payoff of every big hit. Today it reads weak in stills (SHIP-TRIAD-1). A tumble
  must read in motion at the top-down camera, where end-over-end rotation is foreshortened.
- **Approaches considered:**
  - (A) exaggerate the pitch axis so the hull visibly flips toward the camera;
  - (B) a spin smear (a motion-blur shell along the rotation arc);
  - (C) thruster sputters and a sparking hull;
  - (D) a shadow on the deck that strobes with the flips;
  - (E) the HUD marks the tumbled ship as "loose".
- **Chosen:** A+B+D.
  - (A) The tumble axis is chosen so the flip faces the camera: rotate about the ship's lateral axis projected
    perpendicular to the view, never about the view axis.
  - (B) A cheap arc smear: two trailing transparent copies at -30° and -60°, fading.
  - (D) The ground shadow visibly strobes long, short, long as it flips.
- **Amplified:** **the tumbling ship is a weapon with a fuse.** Anything it hits while tumbling takes damage scaled by
  its spin energy, and the hit sparks and twangs like a bowling strike (CX-066 sound). The kill feed prints the strike
  count when one tumbler kills two or more ("STRIKE ×2" style; CX-056 gives the exact words).
- **Anchor:** the TIE fighter in A New Hope tumbling end over end after a hit. You can read it at a glance even as a
  silhouette, because the flip shows its wings face-on.

## Build
1. **The tumble's look:** A, B and D above. Recovery (REVIEW-RENDER-1 fixed the wrong-way flip) ends with a visible
   thruster stabilisation burst.
2. **Tumble damage:** spin kinetic energy above a threshold turns into collision damage on whatever it hits (both
   bodies). This is sim, so re-record the golden and say why.
3. **The Tumbler gun:**
   - long range (≥ 900 WU), 0 direct damage;
   - an impulse with a strong torque component, so the target spins ≥ 3 rad/s and drifts;
   - a 1.1 s charge with a thin aim line (no ring), on the gun-family table (CX-011) as "kick only";
   - offered in Swarm from the Crate (CX-023) at round 6+, and in Adventure from a mid-game vendor (CX-036 catalogue).
4. **The Undertaker check:** a Ghost bot (CX-007) with the Tumbler next to a gravity well (CX-014) kills ≥ 3 enemies a
   minute without firing a damage gun.

## Targets
| Target | Measure |
|---|---|
| In a 6-frame filmstrip of a Thump hit on a Wasp, 5 of 6 frames show the hull at a clearly different flip angle | the frames |
| A tumbling Wasp hitting a second Wasp kills it at ≥ 3 rad/s | a sim test |
| The Undertaker bot makes ≥ 3 kills a minute with the Tumbler alone | the bot |

## Don'ts
- No slow-motion on tumbles (R14).
- No screen shake.
- A tumble is never a cutscene; physics stays authoritative.
