# N-FOUNDRY-SPRAY-1 — stencils and spray tags on the Foundry hall

Seat: neon1. Build it, commit by exact paths. Do not push. No game boots.
Checklist row: Looks: the Foundry hall in the punk drift (plans/first-hour/README.md).

Changes: The Foundry is a factory hall. Add stencils and spray tags on its floor plates, crates and walls in the punk drift: hazard stencils, bay numbers, arrows, a few X-eyed smiley tags like graffiti on factory metal (the X-eyed spray smiley is the game's logo; reuse the existing mark). Decals and textures only: never change the hall's shape, its gravity law or its collision. Find the Foundry's assets and its decal/texture path first (docs/visual-assets/README.md, git grep -il foundry -- src/render src/world assets docs/visual-assets). Keep it sparse and worn: tags sit where a worker would put them (door frames, crate sides, pillar bases), weathered, never a wallpaper. Tools: read docs/visual-assets/README.md and the forge-graphics skill notes (.claude/skills/forge-graphics/) first for the Forge kit, textures and decal paths. Judge with stills: `node scripts/engine/world-stills.mjs` (read its header for the scene ids and usage); no game boots. Take BEFORE and AFTER stills of the same camera, open both PNGs, and fix what you see. Only gemini-4-neon-xhigh runs on this seat; never run a Claude or Opus model through agy.

Number: Before/after Foundry stills (two or more camera angles) in the receipt; the hall reads as lived-in punk factory metal, shape unchanged.

Budget: 90 minutes.

## Files
Foundry decal/texture sources and the file that applies them (find them; add new texture files rather than rewriting existing ones). Skip any dirty file and report it.

Shared checkout: several agents edit this folder at once. Before editing any file run `git diff --quiet -- <file>`; if it is not clean, someone else has uncommitted work there: skip that file and list it in the receipt. Preserve line endings (`file <path>` before and after; some src files are CRLF). Never run git reset, restore, checkout --, clean, stash, merge or rebase; stage exact paths and commit with `git commit -m "<msg>" -- <paths>`. Check through `node scripts/test-kit/own-tree.mjs --own=<your files> -- <command>`; a red that shows only without --own is someone else's in-flight work.

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Check
world-stills before and after, opened and looked at. node --check on any JS you touched. `node scripts/test-kit/own-tree.mjs --own=<files> -- node --import ./scripts/test-kit/register.mjs --test <the asset/manifest tests that name the files you touched>`. check:sim stays exact if you touched any src/core, src/systems or src/sim file (you should not).

## Do not touch
The Foundry hall geometry, its gravity, its colliders, and any ship, HUD or title file.
