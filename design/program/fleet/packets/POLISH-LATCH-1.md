# POLISH-LATCH-1 — the Line latches what the pilot means

Seat: Gemini Neon (implementation). Commit your work when it is green (stage exact paths only, never
`git add -A`; merge never rebase; several agents share this checkout, so touch only the files below).
End with a short RECEIPT.md in your run folder (what changed, what you checked, raw command output).

## The problem (owner's words, condensed)
The Line (the rope/"massline" the player fires to hook rocks, wrecks and enemies) often grabs the wrong
thing. It used to be calibrated between "nearest my ship" and "nearest my cursor", and it gets it
wrong both ways:
- Flying fast past an enemy, the pilot often DOES want the thing right next to the ship.
- Aiming clearly off to the left, the pilot never wants the thing on the right — but the Line takes it.
- The real question is "what do I actually want to latch?" Usually the thing I'm pointing at, but
  pointing is imprecise. If I point near two things that are close together, I most likely mean the
  closer one (to the ship) — unless I'm dead-centre on the farther one.

## Where to look
- `src/combat/masslineTargetScoring.js` (scoreMasslineTarget and friends) and whoever calls it for the
  player's Line (grep the callers; also gamepad/touch aim paths and any "assist"/"magnet" radius).
- Tests that pin today's scoring (grep `masslineTargetScoring` in test/).

## What to build
An intent model, not a distance blend. Suggested shape (improve it if you see better):
1. Aim ray from ship toward the cursor (mouse), or stick direction (pad), or touch point.
2. Hard gate: candidates more than ~35-45 degrees off the aim direction (angle measured from the ship)
   are never chosen, unless the cursor sits directly on the candidate's screen silhouette/radius.
3. Inside the cone, score = angular error normalised by the candidate's apparent radius (a big rock is
   easier to "be pointing at"), plus a small distance-from-ship term so that of two candidates the pilot
   is pointing between, the nearer wins; a candidate the cursor is DEAD-CENTRE on (within its radius)
   beats a nearer one that is only near the ray.
4. Speed-aware close pass: when the ship is moving fast and a candidate is within a short range of the
   ship and on the aim side (not behind the aim), widen its acceptance a little — the fly-by grab.
5. Hysteresis: if the player holds the aim steady and a candidate was best last frame, keep it unless
   another beats it clearly (no flicker between two close targets in the reticle preview).
6. Whatever highlight/preview shows the chosen target before firing must show exactly the same choice.
Keep it cheap: one pass over a pre-culled candidate list; no allocation per frame.

## Determinism
If target choice runs inside the simulation, `npm run check:sim` may move. If the recorded flight's
outcome moves BECAUSE of this intended change, re-record the golden in the same commit and say so in
the receipt. If it moves for any other reason, that is a bug in your change.

## Verify
- Add a focused test file with the owner's scenarios as cases: aim-left-never-right; two close targets
  -> nearer wins; dead-centre on the farther -> farther wins; fast fly-by close target on the aim side
  -> close target; target behind the ship never chosen; hysteresis holds between near-equal candidates.
- Run the existing massline tests and `npm run check:sim`. Paste raw output in the receipt.
- Do not boot the game.
