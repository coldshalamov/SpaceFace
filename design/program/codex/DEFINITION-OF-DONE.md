# DEFINITION OF DONE: what "finished" means for every plan (apply before you mark any plan complete)

A plan is done when **all** of these hold on the ordinary player route, not only in a test or a lab.

## Play
- [ ] A CX-007 bot reaches the feature on the ordinary route, with no debug starts, and uses it.
- [ ] The feature's targets table is all green, with before and after numbers in the receipt.
- [ ] Failure paths mutate the situation, never a fail screen (TASTE-RULES §9).
- [ ] It is calm until touched (R11). Nothing in it acts unprovoked, except an advertised machine cycle (CX-012).

## Look
- [ ] A filmstrip of 6-12 frames across the feature's key moment, at the game camera, on the owner's laptop preset Low.
      You looked at every frame and wrote one sentence per frame in the receipt.
- [ ] Every light has a source and lands on a surface (CX-050). No ring, halo blob or billboard. Colours from tokens
      only.
- [ ] Nothing pops in, vanishes or floats (CX-004, CX-053).

## Feel
- [ ] Input responds within 1 frame (CX-005).
- [ ] No new hitch: p99 frame time on the feature's scene is not worse than before by more than 5%.
- [ ] No screen shake, slow-motion or full-screen effect.

## Sound
- [ ] Each new event has a sound from its family (CX-119), or an explicit "none" in the sample table. Loudness within
      ±3 LU of its family target.

## Interface and words
- [ ] Every new control has the six states (CX-121) and is reachable by keyboard, mouse, pad and touch (bench `--walk`).
- [ ] The HUD contract holds (CX-138).
- [ ] Every word comes from COPY.md or the plan's table. `npm run check:plain-words` passes.
- [ ] Phone (844×390) and 150% text size checked on the bench.

## Engineering
- [ ] `npm run check:sim`: unchanged, or re-recorded with the reason in the same commit.
- [ ] `check:src-syntax`, `check:src-imports`, and the clean-build check (CX-104) pass.
- [ ] The CX-006 gate passes.
- [ ] For changes to `src/`, `styles/`, `index.html` or `electron/`, `npm run check:play-route` passes through both title doors.
- [ ] The feature's focused tests pass, and they test the rule, not the implementation's wording.
- [ ] No new per-frame allocation in render or HUD paths. No second system for an existing idea (CX-081).
- [ ] Saves still load: there is a migration test if the saved shape changed.

## Paperwork
- [ ] Receipt at `.devshots/codex/<CX-ID>.RECEIPT.md`, holding:
  - what a player now gets;
  - numbers before and after;
  - frame paths;
  - what is still wrong;
  - every `ASSUMED:` value.
- [ ] Committed by exact paths, pushed, and the build-map index updated if the plan changed its status.
