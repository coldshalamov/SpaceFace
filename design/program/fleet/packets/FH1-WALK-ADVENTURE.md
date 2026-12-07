# FH1-WALK-ADVENTURE — walk the Adventure door in code from New Game to the first job and Continue, and name every weak point

Seat: deepseek.

Changes: no code. Trace, in the code at HEAD, exactly what runs from the title's New Game through the Helios opening, the first mission (47-A sample), roping and throwing a rock, docking, the station hub, taking a job, undocking, and Continue after a reload, as a player would meet it.

THE FIRST HOUR (what a new player meets; judge everything against it):
- Swarm door: title -> Swarm door -> one press -> loading veil -> Foundry round 1 -> first rope/throw within ~15 s -> rounds 2-3 (shops, cards) -> death -> Run Over screen names the killer -> Again within ~5 s.
- Adventure door: title -> New Game -> loading -> Helios harbour opening (first mission: the 47-A sample) -> rope a rock and throw -> fly to the station -> dock -> station hub (Jobs, Market, Shipyard, People) -> take a job -> undock -> do it -> Continue after a reload.
- Always on: flight feel, HUD, aim, the rope (the core verb), pause, settings, controls on keyboard+mouse, controller and phone touch, load times, frame rate, words the player reads, sound.
Classes: A = breaks the session (crash, hang, softlock, dead input, lost save, load over ~20 s, visible garbage or error text). B = wrong, cheap, confusing or weak in the FIRST TEN MINUTES of either door. C = the rest of the first hour. D = not met in the first hour.

Start at src/ui/titleEntry.js and src/core/newGameStartTransition.js; follow onboarding (src/systems/onboarding.js and its beats), the 47-A contract (git grep -n 47-A -- src/systems src/data src/ui), docking, the station app (src/ui/station/), jobs/contracts, undock, and save/Continue (the restore in src/save/saveSystem.js). At each step name concrete weak points: a dead end or a control that does nothing; a wait that blocks the player; a piece built but not wired into this path; two systems deciding the same thing; words a player reads that are jargon, developer-speak or wrong; missing feedback; a mission beat that can stall (the player does something unexpected and the guidance never updates). Note: tests test/contract-47a-worker-guidance.test.mjs and test/helios-first-shift-ui.test.mjs fail at HEAD; read them and the code they test and say what a player would see because of it. Cite file:line at HEAD for every row.

Number: route steps walked; findings by class.
Budget: 60 minutes.

Write your findings as a JSON array to .devshots/codex/deep-review/sweep-0107/rows/walk-adventure.json (create the file; it is the only file you write). One object per problem: {"title": one line in plain words, "door": "swarm"|"adventure"|"both"|"shell", "step": route step and rough minute, "playerSees": what is on screen or felt, "cls": "A"|"B"|"C"|"D", "evidence": PNG path and region, or file:line at HEAD, "fix": the smallest correct fix in one or two sentences (a design call, not "investigate"), "size": "S"|"M"|"L", "files": [paths], "source": "FH1-WALK-ADVENTURE"}. Rank inside the file: A first, then B by how early a player meets it. Be concrete and unsparing: the bar is a game released today by a studio. Do not list things that are fine.

## Machine rule
This laptop's SSD link drops under heavy disk I/O and blue-screens the machine. You are READ-ONLY on the repo: no edits to any tracked file, no commits, no tests, no builds, no game boots. 

## Rules
- Read code with git show HEAD:<path> or your file reader; search only with `git grep` (never grep -r from the repo root, never git log -S/-G/--all).
- Never run git commands that change state (checkout, restore, reset, stash, add, commit, merge, pull, rebase).
- The only file you write is the rows file named above (and PNGs under the folder named, if you take shots).

## Report
Lead with done or not done. Then the rows file path, the count by class, and the three worst findings in one line each.
