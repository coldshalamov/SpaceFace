# FH1-LOOK-SCREENS — every screen of the first hour judged by eye, desktop and phone

Seat: neon1.

Changes: no code. You are the art director looking at every screen a new player sees in the first hour and naming what looks cheap, wrong, unclear or unfinished.

THE FIRST HOUR (what a new player meets; judge everything against it):
- Swarm door: title -> Swarm door -> one press -> loading veil -> Foundry round 1 -> first rope/throw within ~15 s -> rounds 2-3 (shops, cards) -> death -> Run Over screen names the killer -> Again within ~5 s.
- Adventure door: title -> New Game -> loading -> Helios harbour opening (first mission: the 47-A sample) -> rope a rock and throw -> fly to the station -> dock -> station hub (Jobs, Market, Shipyard, People) -> take a job -> undock -> do it -> Continue after a reload.
- Always on: flight feel, HUD, aim, the rope (the core verb), pause, settings, controls on keyboard+mouse, controller and phone touch, load times, frame rate, words the player reads, sound.
Classes: A = breaks the session (crash, hang, softlock, dead input, lost save, load over ~20 s, visible garbage or error text). B = wrong, cheap, confusing or weak in the FIRST TEN MINUTES of either door. C = the rest of the first hour. D = not met in the first hour.

Do this:
1. Take fresh shots of the current build with the UI bench (no game boot, seconds per shot). Run each command under the machine lock and one at a time: `node scripts/fleet/game-lock.mjs run -- node scripts/ui-bench.mjs --shot=<ids>` (read docs/UI_VISUAL_ITERATION.md for the shot ids and flags). Cover at least: title, loading, flight HUD, pause, settings, controls/help, station hub, station market, station contracts (jobs), shipyard, people, chart, run over / game over, and anything Swarm-specific the bench has. Desktop 1920x1080, then phone: `--phone --viewports=844x390`. At most 6 shot ids per command.
2. Copy the PNGs you judge into .devshots/codex/deep-review/sweep-0107/look-screens/ and OPEN EVERY ONE yourself.
3. Judge each against a released game today: hierarchy (what to look at first), legibility (size, contrast), alignment and spacing, clipped or overlapping text, empty bands, jargon or developer words, buttons that do not look pressable, inconsistent styles between screens, phone fit (44 px targets, nothing under bars or past edges).

Number: shots taken and judged; findings by class.
Budget: 75 minutes.

Write your findings as a JSON array to .devshots/codex/deep-review/sweep-0107/rows/look-screens.json (create the file; it is the only file you write). One object per problem: {"title": one line in plain words, "door": "swarm"|"adventure"|"both"|"shell", "step": route step and rough minute, "playerSees": what is on screen or felt, "cls": "A"|"B"|"C"|"D", "evidence": PNG path and region, or file:line at HEAD, "fix": the smallest correct fix in one or two sentences (a design call, not "investigate"), "size": "S"|"M"|"L", "files": [paths], "source": "FH1-LOOK-SCREENS"}. Rank inside the file: A first, then B by how early a player meets it. Be concrete and unsparing: the bar is a game released today by a studio. Do not list things that are fine.

## Machine rule
This laptop's SSD link drops under heavy disk I/O and blue-screens the machine. You are READ-ONLY on the repo: no edits to any tracked file, no commits, no tests, no builds, no game boots. UI bench shots are allowed (they boot nothing), one command at a time under game-lock.

## Rules
- Read code with git show HEAD:<path> or your file reader; search only with `git grep` (never grep -r from the repo root, never git log -S/-G/--all).
- Never run git commands that change state (checkout, restore, reset, stash, add, commit, merge, pull, rebase).
- The only file you write is the rows file named above (and PNGs under the folder named, if you take shots).

## Report
Lead with done or not done. Then the rows file path, the count by class, and the three worst findings in one line each.
