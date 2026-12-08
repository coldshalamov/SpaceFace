# Z-FH2-RETRO-2 — the retro-thruster test reads today's brake, and the dead jet picker goes

Seat: zcode. One scoped fix, commit by exact paths. Do not push. No game boots.
Checklist row: receipt review of FH2-LOOK-BODIES-RETRO-WRAPPER-DELETE (12-08 09:45) follow-ups.

Changes: test/retro-thruster-integration.test.mjs:376 fails at HEAD: it expects the brake to call ['zoom', 'kick'] (an impact kick that tugs the view against forward velocity). Find what `_updateRetroVolume` does today and which commit changed it (`git log -5 --format='%h %s' -- src/render/thruster/systems/playerRetroVolume.js` and the vfx file that owns `_updateRetroVolume`; never -S, -G or --all). If the kick was removed on purpose, rewrite the assertion to today's behaviour and name the commit in the message; never weaken the "brief, restrained tightening" check. If the kick was lost by accident, say so in the receipt and change no src. Then delete `selectRetroJets` (src/render/thruster/systems/playerRetroVolume.js:141): no src file calls it (`git grep -n selectRetroJets -- src` must show only its definition). Remove the cases in test/pq-193-02-reverse-jets.test.mjs that test only that function; keep every other case. One commit with [fh2:fh2-look-bodies-retro-wrapper-delete] in the message.

Number: test/retro-thruster-integration.test.mjs and test/pq-193-02-reverse-jets.test.mjs pass at HEAD plus your edit; `git grep -n selectRetroJets` prints nothing.

Budget: 25 minutes.

## Files
test/retro-thruster-integration.test.mjs, src/render/thruster/systems/playerRetroVolume.js (the selectRetroJets function only), test/pq-193-02-reverse-jets.test.mjs

Shared checkout: several agents edit this folder at once. Before editing any file run `git diff --quiet -- <file>`; if it is not clean, someone else has uncommitted work there: commit only your own hunks with scripts/fleet/own-commit.sh, or skip that file and list it in the receipt. Preserve line endings (`file <path>` before and after; some src files are CRLF). Never run git reset, restore, checkout --, clean, stash, merge or rebase; stage exact paths and commit with `git commit -m "<msg>" -- <paths>`. Check through `node scripts/test-kit/own-tree.mjs --own=<your files> -- <command>`; a red that shows only without --own is someone else's in-flight work. Never run `grep -r` from the repo root.

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Check
`node scripts/test-kit/own-tree.mjs --own=<your files> -- node --test test/retro-thruster-integration.test.mjs test/pq-193-02-reverse-jets.test.mjs`

## Do not touch
Anything in playerRetroVolume.js beyond selectRetroJets, the vfx file that owns _updateRetroVolume, and anything outside the files above.
