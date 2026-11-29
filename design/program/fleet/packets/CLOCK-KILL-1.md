# CLOCK-KILL-1 — the death burst never plays before the killing bolt arrives

Seat: DeepSeek V4.1 Flash (cursor). Precise fix with a harness test. Commit when green (stage only your
own hunks). RECEIPT.md with RAW output. Do not boot the game.

ONE-CLOCK-2 (f8eae11546, 1a1a841a3c, e191684846, a8bdc89bf9, 39550c2555, review fix 1fb38c89e1) put
bolts, ships and hit cues on the snapshot fence's clocks: the PLAYER's own fire/hits ride the fence's
lead clock (where the player ship is drawn); everything else rides the presented clock. An Opus review
confirmed one wrong case: EVERY `entity:killed` cue releases on the lead clock, so when an ENEMY bolt
kills the player (or any non-player kill), the burst plays while the killing bolt is still drawn up to
~100 ms short of the target.
Fix: release a kill cue on the lead clock only when its `killerId` is the player (the outcome record keeps
killerId — see src/runtime/requiredCombatOutcomes.js); otherwise on the presented clock, like the hit cue
of the same bolt. Before changing anything, extend the playout harness test that ONE-CLOCK-2 committed
(grep test/ for the "Bolts never hang still" / combat playout harness) with: an enemy bolt killing the
player and an NPC killing an NPC -> the burst's frame equals the frame the bolt reaches the victim, and the
victim's wreck/ship stays drawn until that frame; a player kill still bursts on the lead clock. Run that
test, test/hits-on-time.test.mjs, test/combat-presented-clock.test.mjs and `npm run check:sim`.
