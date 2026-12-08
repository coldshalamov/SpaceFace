# fh2-content-first-hour-maw-climax: Round 5 is the Iron Maw, and the room is how you kill it

- **Player gets:** An entrance line, the press and furnace feeding the Maw, and a kill beat that pays your first big hand.
- **Feel / skill / environment:** Feel: a climax, not a bigger health bar. Skill: kill it with the room (a thrown rock into the firebox, a tumbled hull into the press). Environment: the press and furnace are the weapons.
- **Design call:** The boss exists. Sim half: the entrance is Kiln's boss-card line (the `swarmBossTricks.js` data pattern, one line of eight words or fewer) with the 60 ms stop from `feel-verbs.hero-beat-world-stop`; the trick the player turns on it is the firebox: a thrown body inside the mouth read by `readIronMawMouth` (`src/combat/capitalBossGeometry.js`) deals 3x damage and stamps `state.swarm.mawFedAt = simTime` (the render half reads that field); the kill beat is the existing `swarm:bossDown` and the legendary hand from `feel-swarm-curve.34`. No new boss. The firebox look is the next job (`maw-firebox-feed-flare`, render lane), not this one.
- **Build:**
  1. Entrance card line and beat in the boss data and `swarmJuice.js`.
  2. 3x thrown-body rule at the mouth, stamping `mawFedAt`.
  3. Kill beat wired to `swarm:bossDown`.
  4. Test the rule, the stamp and the entrance.
- **Files:** `src/data/swarmBossTricks.js`, `src/combat/capitalBossGeometry.js`, `src/systems/swarmJuice.js`, `test/swarm-maw-climax.test.mjs`. **Lane:** sim
- **Deletes:** none.
- **Done means on:** Swarm round 5.
- **Check:** `node --test test/swarm-maw-climax.test.mjs`; `npm run -s check:sim`.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-feel-verbs-hero-beat-world-stop, fh2-feel-swarm-curve-34, fh2-feel-verbs-impact-chain-table, fh2-feel-verbs-mastery-marks, fh2-feel-verbs-rank-up-moment, fh2-content-first-hour-zone-plate-data
- **Wave:** 4
