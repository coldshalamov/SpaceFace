# Difficulty

### DIFF-01 What are the stakes?

**Decision.** Four: Matinee, House Rules, Late Show, No Refunds. Pressure 0.65, 1, 1.15, 1.30. Clear Scrap 0.75, 1, 1.25, 1.5. Score 0.5, 1, 1.5, 2. Wrecks lost to a knock 1, 3, 4, 5. The entry purse stays zero for all. Harder means more ships and dearer mistakes, never shorter warnings or spongier hulls.

**Why.** More trouble is also more ammunition.

**Check.** Beat round 5 on all four. The warnings looked the same.

**Now.** Partly — `src/data/swarmStakes.js`. A knock takes three on every stake (SIM-HAUL-KNOCKS) until SIM-STAKES-KNOW-THE-HAUL.

**Picture.** No

### DIFF-02 When does the game ask?

**Decision.** Never on the first run: it is House Rules with the quiet help in OPEN-07. If three runs in a row end before round 5 the sheet offers Matinee once, as Kiln's idea ("There's a matinee. Smaller crowd."), and never brings it up again. Matinee opens everything the others do.

**Why.** Asking a stranger how good they are insults half of them.

**Check.** No one was asked before flying.

**Now.** Partly — House Rules is the default, `src/data/swarmStakes.js`. The single offer has no row yet.

**Picture.** No

### DIFF-03 Does the game help me secretly?

**Decision.** Only as written in OPEN-07 and BOSS-03. No rubber band, no dodge luck, no enemies that miss on purpose at low health. After round 5 a hit is a hit.

**Why.** A player who finds one lie stops believing the wins.

**Check.** Every rule that changes with a player's record is in this file.

**Now.** Partly — `src/data/swarmFeelProfile.js` is the only live helper. The Maw's supply is row SIM-MAW-SUPPLY.

**Picture.** No

### DIFF-04 What can I turn down without changing stakes?

**Decision.** Game speed from 70 % to 100 %, aim help, orbit help, hold or tap for every held key, one-press dodge timing. They work at any stakes and mark a leaderboard run as assisted, plainly. They close no door.

**Why.** Ease of use is not ease of play.

**Check.** Win at 80 % speed. Everything opened.

**Now.** Partly — speed, orbit and hold settings are live in `src/core/defaultSettings.js`.

**Picture.** No

### DIFF-05 How hard is Adventure?

**Decision.** Casual, Standard, Veteran, Ironman: you deal 1.30, 1.15, 1, 1 and take 0.40, 0.50, 1, 1. Prices, weights and timers never change. After losing twice in twenty minutes on the first two, the next recovery is gentler and says so. Ironman locks after play and ends that career only.

**Why.** Fighting may be tuned. The world may not.

**Check.** Change it at a dock. The same tow weighs the same.

**Now.** Partly — the four factors are live in `src/data/difficulty.js`. The gentler recovery is not confirmed; no row yet.

**Picture.** No

### DIFF-06 How hard should the first evening be?

**Decision.** A new pilot dies at round 3 to 5 on run one, meets the Maw by run two, beats it by run three or four, and leaves at 10 by run six to eight (start). A first clear of 30 takes 8 to 15 hours. Fix a miss with placement and supply, not health.

**Why.** Each evening should end one step further on.

**Check.** Read ten strangers' run lists one by one. Do not average them.

**Now.** Not built — no stranger has played this version. Row DIRECT-FIRST-STRANGERS open.

**Picture.** No
