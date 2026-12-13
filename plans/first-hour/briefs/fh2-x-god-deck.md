# The first hand you earn in Swarm is the deal, and powers combine

**Player gets.** The ordinary Swarm route deals +1 Shot / Long Reel / a Mind choice in the first earned hand, and rope, telekinesis and ram gain real combinations on the existing pilot tree.

**Design call** (director, 12-13, from Codex Astra's adversarial check AST-R6 of the wave-2 plan; line numbers are at e8dca149a56 — re-read before editing):

`ui/screens/mainMenu.js:1029,1045–1086` opens setup. `ui/screens/crucible.js:2556–2572` passes a selected gun through `ui/crucibleLaunch.js:520–545`. `ui/sandbox/sandboxSetup.js:1135–1159,1488–1510` fits and records it. With `retryEquipmentReady`, `systems/survivalRun.js:518–527` skips the shop. `ui/screens/crucibleDraft.js:1875–1907` paints a conditional equipment shelf. Changing that title cannot give the ordinary pilot a card.

Keep the chosen gun. Cut the extra pre-flight stop. Deal +1 Shot, Long Reel and one eligible seeded Mind choice on the first earned hand at `systems/runSession.js:1233–1248`, which currently permits no Long Reel or two Mind choices. For an explicit pre-wave deal instead, fund exactly one fresh-start pick in that same owner, enter the existing hand flow from the approved loadout before wave start, and account for the moved first reward. Round one banks zero today, checkpoint starts bank catch-up picks, resumes restore pilot progress (452–473,1647–1662). Preserve retry, paid reroll, boss trophy, shares and checkpoint behavior. Use the existing worker intent and card face (`runSession.js:303,871–963`, `ui/pilotCards.js:165–245,503`). Extend `data/pilotTree.js:216–230` and `data/swarmRanks.js:267–277`. Wire actual eligible nodes in `data/pilotLive.js:8–29,107–117`. Freight Train already pairs ram and Line. Grant only distinct missing combinations with real throw, mind and collision effects. Cut a second deck, duplicate evolution and purely descriptive synergy.

**Rules.** Root AGENTS.md (shared checkout, machine safety: tests via own-tree, sim via game-lock + own-tree with check:sim:quick and behaviour-lock --dir=.devshots/lock/x-god-deck; own-commit begin/commit for any file already modified before you start). Replay-moving changes: report moved replays, never re-record; the director publishes one baseline at a time. No new plan documents, no off switches, no second path; delete what you replace in the same change.

**Check** focused tests through the live producer · tier 3 · seat Opus

**Files:** src/systems/runSession.js, src/data/pilotTree.js, src/data/swarmRanks.js, src/data/pilotLive.js, src/ui/pilotCards.js (plus the live callers the design call names; list every file you touch in your report)
