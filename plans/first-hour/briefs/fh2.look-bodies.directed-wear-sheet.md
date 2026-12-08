# fh2-look-bodies-directed-wear-sheet: One directed-wear sheet gives the Hitch and raiders streaks, scorch and dock rash, never noise

- **Player gets:** The Hitch and enemy raiders look used: engine streaks, scorch behind the nozzles, bright rash on the leading edges; a civil trader beside them stays clean.
- **Feel / skill / environment:** Feel: lived-in metal. Skill: wear tells a veteran or a raider from fodder and from civil traffic. Environment: wear sits where flow and impacts would put it.
- **Design call:**
  - Advisor call 2: "one directed-wear trim sheet for the player, raiders, wrecks and Foundry props. Helios civil hulls stay clean. Never noise." FORGE rule 6 bans broadband grime noise, so every mark below is a placed, directed shape, and no value-noise or fbm layer exists in the sheet. This job covers the PLAYER Hitch and hostile raiders only; wrecks, props and stations take the sheet in fh2-look-bodies-wear-by-class.
  - Sheet content (code-drawn, seeded by CLASS id so every hull of a class shares ONE 1024 sheet, never one per hull; +u is the nose): (1) streaks along u: 18 tapered streaks, length 0.15 to 0.45 of u, width 0.004 to 0.012 of v, each starting at a seam line and fading toward the tail; (2) scorch: 3 radial gradients behind the nozzles at u below 0.18, v 0.30, 0.50 and 0.70, alpha up to 0.55 times strength; (3) dock rash: 60 short bright bites along v below 0.06 and above 0.94 and on the nose edge u above 0.9, length 0.01 to 0.03; (4) 8 seam lines across u at hull panel breaks. All alpha scales by the class wear strength.
  - Draw: one extra texture fetch in the illustratedSurface hook; the sheet is built at admission per class and cached, never per frame.
  - Never applied to civil hulls (strength 0 skips the fetch branch).
- **Build:**
1. New src/render/illustratedWear.js: `wearSheetFor(classId)` with the seeded drawer above and a payload key.
2. Sample it in illustratedSurface.js behind the strength uniform (strength 0 is bit-identical to today).
3. Determinism and payload test (test/illustrated-wear.test.mjs): same class gives the same sheet bytes; two classes differ; strength 0 samples nothing; no pixel of the sheet is uncorrelated noise (assert the streak and scorch rows exist at the positions above).
4. world-stills: open foundry-r12-t700 (raiders and the Hitch) and adv-helios-traffic-t800 (civil traders) and confirm the Hitch and raiders read worn and the traders clean.
- **Files:** src/render/illustratedWear.js, src/render/illustratedSurface.js, test/illustrated-wear.test.mjs. **Lane:** render
- **Deletes:** Nothing.
- **Done means on:** Always on for the player and raiders.
- **Check:** node --test test/illustrated-wear.test.mjs; two world-stills opened.
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** fh2-look-bodies-hitch-ghost-and-deed-panel, fh2-look-bodies-hostile-rim-and-value
- **Wave:** 2
