# CX-fh2-show-tether-pointer-and-spin-F — Fix round on the tether pointer and held-spin commit
**Changes:** the files of commit c2bcb6de792 (src/systems/tetherGameplay.js, src/systems/input.js, src/core/inputCapture.js, src/core/simLaneMain.js, src/systems/mobile/*, src/core/flight/orbitAssist.js, src/systems/flightV3.js, src/core/flight/propulsionKernel.js, src/ui/line/model.js, src/ui/masslineHud.js, src/render/selectionSigil.js) and test/tether-pointer-pick.test.mjs, test/orbit-held-spin.test.mjs
**Number:** the refutation findings below, each fixed or answered with a test; the committed tests green; check:sim:quick twice, same hash.
**Budget:** 40 minutes. One round only; do not commit.

Read packet CX-fh2-show-tether-pointer-and-spin.md first (owner words, design call, owner correction "CLOSEST to the pointer", no pick radius, no fallback while the pointer is active, only in-reach filter; scope rules: only the F latch pick and preview change). A read-only reviewer refuted commit c2bcb6de792. Its report follows. Fix 1, 3, 5, 6, 7. For 4: the release solver must pick the same aim target it did before this commit for the same lock and release cursor (the Shift-Tab object stays what release aims at); make the pointer pick not swap which body the throw solver excludes, or make the throw solver read the Tab-side selection as before. For 2: if a hostile being roped switches guns to it under the existing tether fire control no matter how it was picked, that is existing tether behaviour, not new: add a test pinning it and say so; only fix if the new pick alone caused it. No pick radius anywhere: rank all in-reach bodies by pointer distance; a pointer-picked body past reach refuses only if no body is in reach.

# Receipt CX-fh2-show-tether-pointer-and-spin-R
Result: DONE
Commit: none

## What the player now sees or feels

**REFUTED** · reviewed `c2bcb6de7923ea3f62f6afb283666f25f8de368d`. The must-fix findings are ranked by player impact.

1. **F can grab the lock across the screen or refuse while another body is in reach.** The pick searches within 24 world units of the pointer (plus the body's radius). On a miss it goes back to lock-weighted and ship-centred ranking. On a hit it chooses the body before testing rope reach. The committed out-of-range test explicitly expects that refusal with a nearer body available. The review packet requires ranking the in-reach bodies by pointer distance without a pick radius. (`src/systems/tetherGameplay.js:3248`, `:3282`, `:3412`, `:3480`, `:3782`; `test/tether-pointer-pick.test.mjs:144`)
2. **The guns can switch to the newly roped hostile while the selection ring stays put.** Production tether fire control follows the attached hostile and gates when the mounts can fire. With a Shift-Tab rock selected, a live input probe roped the pointed hostile and changed `gunTargetId` from 2 to 3, while Tab selection stayed 2. The committed gun regression ropes a rock, which leaves this hostile-only override untested. (`src/runtime/runtimeProfiles.js:28`; `src/systems/weapons.js:369`, `:973`, `:1607`; `src/combat/tetherFireControl.js:127`)
3. **The worker can show one body and latch another. Touch taps can be ignored and controller picks can follow gun magnetism.** The worker receives `cursorProjection.tetherPointer` and the mobile frame contains `linePointer`, but the input reducer drops both. The standing preview falls back to the weapon's `aimWorld`, including sensitivity, invert-Y, and stick magnetism. A keyboard press can carry the dedicated world point in `tetherPreview.aim`. If the mouse moved since the last draw, the press deliberately discards the pictured body and recomputes. If the mouse stays on the same screen pixel, `sameLineAim` can instead accept a mark from a different world point. The touch test failed with body 2 previewed for a tap on body 3. The controller test passed in its linear-stick case. (`src/core/simLaneMain.js:3134`, `:3158`; `src/core/inputCapture.js:186`, `:212`; `src/systems/input.js:1212`, `:1277`, `:2501`; `src/systems/mobile/laneTouchSurface.js:73`; `src/systems/tetherGameplay.js:3926`)
4. **The same lock and cursor can send an F release in a different direction.** The existing throw solver excludes the body on the rope from its aim targets. The new pick can swap which candidate is excluded. With lock A and the release cursor at B, the live fixture threw A toward B when A was attached, then threw B toward A with the same lock and release cursor after attaching B. The original commit's parent forces the eligible Shift-Tab object ahead of the pointer. (`src/systems/tetherGameplay.js:618`; `src/systems/masslineThrow.js:591`, `:626`, `:1252`)
5. **F can still pick from the last cursor location after the cursor leaves the canvas.** The worker's capture checks for finite ray coordinates and a remembered cursor. The window listeners store positions without checking the canvas boundary. Canvas exit and blur leave those screen coordinates available to the next F press, so a hidden cursor can still select a body. (`src/core/simLaneMain.js:2142`, `:3120`, `:3134`, `:3460`, `:3860`)
6. **A slow, steady aim-steered orbit can lose its hold as the nose passes a parked cursor.** At 0.08 rad/s a fixed-step probe kept the rope loaded, the nose tangent and the forward key and aim bearing unchanged. The hold captured at tick 12 and fell back to swing carry at tick 182. The heading spent 0.25 s inside the neutral aim band even though the pilot never changed the command. (`src/core/flight/orbitAssist.js:46`, `:165`–`:184`; `src/systems/input.js:2896`)
7. **During a held turn, reverse and strafe can go dead until the pilot drops the orbit.** Direct hold continuation checks the turn sign but ignores throttle and strafe changes. A fixed-step probe applied full reverse and strafe during a settled hold, and the assist still sent zero acceleration while keeping the same held rate. The propulsion kernel substitutes that vector for the manual command, including bypassing the reaction drive governor. (`src/core/flight/orbitAssist.js:167`, `:305`–`:355`; `src/systems/flightV3.js:611`; `src/core/flight/propulsionKernel.js:516`, `:693`, `:1357`)

## Files changed

This receipt.

## Checks run and their output

- Ran `test/tether-pointer-pick.test.mjs` and `test/orbit-held-spin.test.mjs` through `own-tree`. 11 passed and 1 failed. The failure was the worker touch frame test at line 166, which selected 2 for a tap on 3. The four 12-second held-spin cases passed with up to 0.90% radius error, 0.10% angular-rate error and 1.30° tangent error. The untethered replay matched the pinned pre-change trajectory.
- Ran focused headless probes through the flight input reducer and the real weapons and throw systems. A hostile latch switched the gun target with Tab unchanged. The same lock and release cursor yielded opposite target IDs when the two bodies swapped roles as payload. Fixed-step orbit probes reproduced the slow aim hold dropping and the reverse/strafe override.
- Ran `npm run -s check:sim:quick` through `own-tree`, directly and without the game lock. 47-A reported `deterministic: true` over two passes, SHA-256 `11c49cd0b37d924866ee7238a315ef0ea2a9c06903017f2db1af4ac0fba579ff`. The added orbit logic uses fixed-step time and contains no random or wall-clock reads.

## Decisions I made

Used the reviewing packet's no-radius, in-reach rule as the verdict criterion. The producer packet described a different reach and fallback rule.

Tab and Shift-Tab still select through the existing path. The physical Line pointer does not directly write to the gun aim, lead solver, RMB or throw aim. The changed attachment still changes gun targeting, shot eligibility and F release aim as shown above. The Tab/gun/release test with an asteroid payload passed. Key edges, hold windows and RMB dispatch retain their ordering. The F press can now also skip the existing immediate visual acknowledgement if it discards the submitted mark and sends a point-only request. (`src/core/simLaneMain.js:2200`; `src/ui/masslineHud.js:1148`)

FlightV3 clears orbit command fields before evaluating a fresh step. The propulsion substitutions require the orbit acceleration command, which the helper emits only inside the taut hold. The untethered replay and source trace support isolation from ordinary untethered flight.

## What I could not look at or verify

The cursor-exit and mark timing findings are from the captured DOM and worker paths. Browser, device and propulsion-model feel were outside the headless review.

## What is left

The seven findings above remain open.

## Wonky

No out-of-packet player-facing issue was observed during this review.
