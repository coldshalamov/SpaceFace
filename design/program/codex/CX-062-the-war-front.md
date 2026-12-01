# CX-062: The war is a front line on the map that moves because of what players do

Chunk: G · Wave 6 · Owners: the faction systems, CX-038's world memory, the chart (CX-043), and `05_ADVENTURE.md`

## Creative call (made)
- **Contextualize:** "you're fighting these pirates and stuff in an actual ongoing war" (the owner). A war must be
  visible and must respond to the player without becoming a strategy-game dashboard (a refusal).
- **Approaches considered:**
  - (A) a scripted war;
  - (B) territory tiles that flip;
  - (C) a front line made of real battles you can fly into;
  - (D) supply convoys that decide the front;
  - (E) a war ticker in the radio.
- **Chosen:** C+D, with E as flavour.
  - The front is a set of contested sectors.
  - Each holds a live, calm battle that escalates only if you engage (R11).
  - Supply convoys (physical haulers, CX-028) feed each side. Kill or escort them, and the sector's control shifts.
- **Amplified:** **your yard can become a front.** If the front reaches your claim, your yard raids (CX-034) become war
  raids. Defend it, and the front stops there.
- **Anchor:** Freelancer's faction warfare, and Mount & Blade's moving fronts, at a scale of 6-10 sectors.

## Build
1. **Sector control** (sim, saved): 6-10 contested sectors with a control value of 0-100, and its drift from convoy
   outcomes.
2. **Battles in sectors:** calm composed encounters (CX-020's composition language) between factions, engaging when
   the player fires or is fired upon.
3. **The chart shows the front** as shaded sectors with a line, never rings.
4. **Act IV** of the campaign (CX-060) uses the front.

## Targets
| Target | Measure |
|---|---|
| Escorting 3 convoys shifts a sector's control by ≥ 15 points | a sim test |
| Battles never escalate without player involvement in 30 min | the bot |
| The chart shows the front readably (bench and the lead's look) | the bench |

## Don'ts
- No dashboard of numbers. No sector flip off-screen without a visible cause on the radio (E).
