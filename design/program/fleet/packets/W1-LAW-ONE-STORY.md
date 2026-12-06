# W1-LAW-ONE-STORY — a ram is told as a ram, once, with who and how to clear it

Seat: DeepSeek (grunt builder). The design call is made below; build exactly it. Commit by exact paths when your checks pass (fleet PROTOCOL rule 4). Do not push.

Changes: the law card, the wanted alert and the standing toasts tell one story per incident: a collision is never labelled an attack, same-incident standing changes fold into the one charge receipt, and the wanted line names what you did, to whom, and what to do.
Number: separate player-facing messages the tester got for one harbour ram (issue 1325 Item 3): 4 (two standing toasts, "You rammed …", "Attack on a protected civilian") → 1 receipt card + 1 alert line that agree.
Budget: 3 hours. Presentation only: do not change what law/heat/standing decide (that is a later sim job).

## Why (playtest 1325, findings 10, 11(d), 16; read `.devshots/codex/deep-review/research/playtest-roots-1325.md` Findings 10, 11 and 16 first)
- `causeText` maps `player_piracy` to "Attack on a protected civilian" (`src/ui/sectorLawPresenter.js:152`) even when the incident was a classified collision; the collision classifier lines already exist beside it (`collisionChargeLine` / `collisionResponsibilityLine`, `sectorLawPresenter.js:177-205`).
- Standing toasts ("+6 standing Pitborn / Vael") fire in the same second as the charge.
- The flight alert prints the kind alone (`wantedKindText`, `src/ui/wantedReason.js:148`, used at `src/ui/hud.js:5792`); docked it reads "· paused while docked" (`wantedReason.js:110`), which hides that the hunt resumes on undock.

## Build (the design call)
1. **One cause writer.** When the incident behind a law card came from a collision (the payload's cause is `ship_collision`/`terrain_collision`, or it carries an `impactLink`, or the law event can be joined to the collision event of the same tick and victim — find which the code supports), the card's cause line is the collision classifier's line. Delete the path that re-labels a classified collision through `causeText`. `causeText` keeps its job for gun incidents only.
2. **One receipt.** Standing changes and a charge that come from the same incident within 1.0 s of game time are shown as one card: the charge line first, then one line "Standing: +6 Pitborn, +6 Vael" (whatever changed). The separate standing toasts for that incident are not shown. Standing changes from other causes keep their toasts.
3. **The wanted line says what, who and how.** In flight: `WANTED · rammed <victim name> · leave the search zone` (gun kill: `· killed <victim name>`; theft etc.: the kind word as today). Docked: `WANTED · hunters wait outside — undocking resumes the hunt`. Keep `· clears in Ns` when it is live today. Names come from the incident trace already carried for the save/fine screens (`wantedReason.js:38`).
Files: `src/ui/sectorLawPresenter.js`, `src/ui/wantedReason.js`, the toast owner that shows standing toasts (find it; edit only its standing path), and `src/ui/hud.js` only at the one line that consumes `wantedKindText` if its signature must change.

## Checks
- `node --test` new cases: a collision-caused `player_piracy` distress renders the classifier line and never "Attack on a protected civilian"; a charge plus two standing changes from the same incident render one card with one standing line and no standing toasts; the wanted line in flight names the rammed victim; docked wording as above.
- `node --test` on every existing test that imports the changed files (`git grep -l` them); rewrite any that pin the old wording, new rule in the message. `node --check` on changed files.
- `npm run -s check:sim` sha256 stays `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e` (this is presentation only).
- Known red before you started (not yours): `M2 player slalom…`, three `SFQ-I008 seed 4242…`, `mutation: deleting lane hysteresis…`.

## Rules
Edit only the files named. No game boots, browsers, stills or captures. Never stash, reset, restore, rebase or amend. Receipt: what the player now gets, the files, the commit hash, the test results.
