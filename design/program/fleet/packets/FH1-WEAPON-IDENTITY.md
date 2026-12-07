# FH1-WEAPON-IDENTITY — every weapon and power looks, sounds and reads as itself

Seat: builder (deepseek, neon or flash; whichever the lead seats).

Changes: src/data/vfxProfiles.js becomes the one table of what each weapon and power is: delivery, picture (VFX profile), voice (audio recipe) and state beats.
- The five Swarm weapons that fall through to the generic kinetic/plasma picture today get their own picture and voice ids: wpn_disc_launcher_m, wpn_glaive_s, wpn_singularity_mortar_m, wpn_debris_orbit_s, and the fifth one the code shows falling through (classifyWeaponFamily / PROVENANCE_PICTURE around vfxProfiles.js:10-32). wpn_arc_caster keeps its EMP picture.
- The Disc and Glaive audio fallthrough is fixed in src/data/audioRecipes.js.
- rockCueLine (src/combat/rockCueLine.js) reads the table.
- The wpn_siege_lance_l kick is NOT yours: it changes the simulation, and the throw builder is the one simulation writer right now. Leave it and name it in your report.
- The powerFx._signatureImpact substring fallbacks are deleted once their readers read the table.
- New: the Rearm cards show EMP Disruptor M and RCS Disruptor M with the SAME icon. Give each weapon in the table an icon id and make the card read it. If two weapons truly have no distinct icon art, say which, and give the RCS Disruptor the closest existing distinct icon (a thruster or helm part), never a blank.
Number: the count of weapons and powers whose picture or voice falls through to a generic family, before and after (must reach 0), and the count of weapon ids sharing an icon on the Rearm cards (must reach 0).
Budget: 180 minutes.

## Read first
- The job record `gameplay.weapon-identity-data` in plans/first-hour/jobs-v2.json (intent + RESOLUTION).
- src/data/arsenalIdentity.js (each weapon's family and one-line read).
- docs/systems/weapons.md and docs/systems/powers.md.
- The Rearm screen: `node scripts/ui-bench.mjs --shot=crucible-rearm` and `--shot=crucible-refit-swarm`. Open the PNG and look; shoot it again after.

## Files
- Yours: src/data/vfxProfiles.js, src/combat/rockCueLine.js, src/data/gunFamilies.js, src/data/weapons.js, src/data/audioRecipes.js, the powerFx file that holds _signatureImpact (find it with git grep), the Rearm card's icon read (find it with git grep in src/ui/screens/crucibleDraft.js or its helpers), and the tests that pin them.
- Before editing ANY file run `git status --short -- <file>`. If someone else has it modified, leave their hunks alone, and if you cannot work around them, skip the file and report it.
- NEVER `git checkout --` or `git restore` a file you did not edit in this job; never build a revert list from git status or git diff.
- Live writers right now:
  - Settings builder: src/ui/screens/settings.js, pause.js.
  - Render builder: src/render/*, src/ui/loadingPresenter.js.
  - Throw builder: src/systems/tetherGameplay.js, masslineThrow.js, onboarding.
  - zcode: the asset index.
  - Ember: clip/replay/theater overlays, tools/ui-bench.js, scripts/lib/uiBenchCatalog.mjs.
- Line endings: check `git ls-files --eol <file>` and keep each file's ending; never `sed -i`.

## Checks
- Tests only through the watchdog, at most 8 files per call: `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <files>`. Run every test that names a file you touched (find them with `git grep -l`), before and after.
- `node --check` every edited file; `npm run -s check:src-imports`.
- `npm run -s check:sim` prints 63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e (a second sha starting 63f86ca9 is telemetry).
  - This job must not move it. If it moves, find which of your changes moved it and undo that change.
- Behaviour lock: `node scripts/engine/behaviour-lock.mjs check --jobs=2`. It is 17/17 on HEAD with no known reds. Report any replay that moves, and why. Do NOT re-record; the lead does.
- No game boots. ui-bench shots only.

## Rules
- Never `git merge`, `pull`, `stash`, `add -A` or `commit -a`, and no tree-wide reset, restore, `checkout -- .` or clean.
- Never `grep -r` from the repo root; never `git log -S/-G/--all`.
- Commit by exact paths: `git commit -m "<msg>" -- <paths>`. The message says what a player now sees or hears in plain words.
- Do not push. Never write the word "demo".

## Report
Lead with done or not done. Then give:
- the commit shas;
- the two numbers before and after;
- the before and after Rearm PNG paths;
- tests with pass/fail;
- check:sim and behaviour lock results;
- anything left red, with proof it was red before you.
