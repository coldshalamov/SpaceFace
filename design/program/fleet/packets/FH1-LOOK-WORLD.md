# FH1-LOOK-WORLD — the world of the first hour judged by eye: Foundry rounds, Helios harbour, station, a boss

Seat: zcode.

Changes: no code. You are the art director judging how the playing field looks in the first hour: can a player read their ship, enemies, rocks, the rope and hits at a glance, and does it look like a game released today.

THE FIRST HOUR (what a new player meets; judge everything against it):
- Swarm door: title -> Swarm door -> one press -> loading veil -> Foundry round 1 -> first rope/throw within ~15 s -> rounds 2-3 (shops, cards) -> death -> Run Over screen names the killer -> Again within ~5 s.
- Adventure door: title -> New Game -> loading -> Helios harbour opening (first mission: the 47-A sample) -> rope a rock and throw -> fly to the station -> dock -> station hub (Jobs, Market, Shipyard, People) -> take a job -> undock -> do it -> Continue after a reload.
- Always on: flight feel, HUD, aim, the rope (the core verb), pause, settings, controls on keyboard+mouse, controller and phone touch, load times, frame rate, words the player reads, sound.
Classes: A = breaks the session (crash, hang, softlock, dead input, lost save, load over ~20 s, visible garbage or error text). B = wrong, cheap, confusing or weak in the FIRST TEN MINUTES of either door. C = the rest of the first hour. D = not met in the first hour.

Do this:
1. Use the existing world stills first: .devshots/world-stills/*.png (foundry-r1-t100, foundry-r1-t900, foundry-r12-*, boss-iron-maw-t800, adv-helios-traffic-t800, adv-helios-station-t500) and .devshots/codex/deep-review/research/neon-look-png/ if present. OPEN EVERY ONE.
2. Take fresh stills of the current build where the existing ones are older than today: `node scripts/fleet/game-lock.mjs run -- node scripts/engine/world-stills.mjs show <id>` one at a time (the script header lists its commands; the ids are the replay stills it knows). Only show, never record or check. Copy what you judge into .devshots/codex/deep-review/sweep-0107/look-world/.
3. Judge: silhouette and readability of the player ship vs enemies vs rocks at play zoom; colour and value separation; lighting (flat, muddy, blown out); effects (hits, thrusters, the rope); scale cues; background; anything that reads as placeholder, procedural stand-in or a missing texture; camera framing.

Number: stills judged; findings by class.
Budget: 75 minutes.

Write your findings as a JSON array to .devshots/codex/deep-review/sweep-0107/rows/look-world.json (create the file; it is the only file you write). One object per problem: {"title": one line in plain words, "door": "swarm"|"adventure"|"both"|"shell", "step": route step and rough minute, "playerSees": what is on screen or felt, "cls": "A"|"B"|"C"|"D", "evidence": PNG path and region, or file:line at HEAD, "fix": the smallest correct fix in one or two sentences (a design call, not "investigate"), "size": "S"|"M"|"L", "files": [paths], "source": "FH1-LOOK-WORLD"}. Rank inside the file: A first, then B by how early a player meets it. Be concrete and unsparing: the bar is a game released today by a studio. Do not list things that are fine.

## Machine rule
This laptop's SSD link drops under heavy disk I/O and blue-screens the machine. You are READ-ONLY on the repo: no edits to any tracked file, no commits, no tests, no builds, no game boots. world-stills show is allowed (it renders fixed states, no game boot), one command at a time under game-lock.

## Rules
- Read code with git show HEAD:<path> or your file reader; search only with `git grep` (never grep -r from the repo root, never git log -S/-G/--all).
- Never run git commands that change state (checkout, restore, reset, stash, add, commit, merge, pull, rebase).
- The only file you write is the rows file named above (and PNGs under the folder named, if you take shots).

## Report
Lead with done or not done. Then the rows file path, the count by class, and the three worst findings in one line each.
