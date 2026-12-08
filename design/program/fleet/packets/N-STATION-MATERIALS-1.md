# N-STATION-MATERIALS-1 — material depth for Adventure stations

Seat: neon2. Build it, commit by exact paths. Do not push. No game boots.
Checklist row: Looks: Adventure stations (plans/first-hour/README.md).

Changes: Adventure stations read flat-lit, as pale boxes. Give them material depth in the Foundry's language (worn painted metal, grime in the seams, lit trims, panel breaks, a little emissive on windows and signage) without changing their shapes or collision. Find how stations are built and textured (docs/visual-assets/README.md, the forge-graphics skill, git grep -il "station" -- src/render assets docs/visual-assets) and use the existing material/texture path; add textures rather than rewriting shared code. Start with Helios Prime (the first dock), then the other stations that share its kit. Tools: read docs/visual-assets/README.md and the forge-graphics skill notes (.claude/skills/forge-graphics/) first for the Forge kit, textures and decal paths. Judge with stills: `node scripts/engine/world-stills.mjs` (read its header for the scene ids and usage); no game boots. Take BEFORE and AFTER stills of the same camera, open both PNGs, and fix what you see. Only gemini-4-neon-xhigh runs on this seat; never run a Claude or Opus model through agy.

Number: Before/after stills of Helios Prime and one other station at two angles; stations read as worn metal with depth, shapes unchanged.

Budget: 90 minutes.

## Files
Station texture/material sources and the file that applies them (find them). Skip any dirty file and report it.

Shared checkout: several agents edit this folder at once. Before editing any file run `git diff --quiet -- <file>`; if it is not clean, someone else has uncommitted work there: skip that file and list it in the receipt. Preserve line endings (`file <path>` before and after; some src files are CRLF). Never run git reset, restore, checkout --, clean, stash, merge or rebase; stage exact paths and commit with `git commit -m "<msg>" -- <paths>`. Check through `node scripts/test-kit/own-tree.mjs --own=<your files> -- <command>`; a red that shows only without --own is someone else's in-flight work.

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Check
world-stills before and after, opened and looked at. node --check on any JS you touched. Run the asset/manifest tests that name the files you touched through own-tree with your files as --own. check:sim stays exact if you touched any sim file (you should not).

## Do not touch
Station geometry and collision, the Foundry files (neon1 owns them), any ship, HUD or title file.
