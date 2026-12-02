# CX-040: Refining. Raw ore becomes worth more, if you have the skill, the building and the right neighbour

**Director's note · 2026-12-02:** the `LEAD-QUESTION`s in this plan are settled in `LEAD-ANSWERS.md`. Where an answer changes a target or a table here, the answer wins.

Chunk: F · Wave 5 (after CX-033) · Owners: CX-033's asteroid works (the Refinery building), the market, and the
Industry branch

## The owner's words
"you maybe can refine or process the stuff if you have the skills and its worth more... Some materials come from
asteroids or from stations sales, or have to be processed, or have to be bought like special reagents or tech or
something, skills unlock these things so it's not confusing too much at any one time and gets more complex."

## The lead's call: three tiers, never a recipe tree
| Tier | Input | Output | Needs |
|---|---|---|---|
| 1 Smelt | ore (iron, copper, silver) | ingots (2.2× value) | Refinery plus power |
| 2 Alloy | 2 ingot types | alloy (3.5× combined value) | Refinery next to crystal, plus Industry 3 |
| 3 Reagent-grade | alloy plus a bought reagent | tech parts (feeds Forged guns, CX-023) | Industry 5 plus a reagent from a faction vendor |

## Build
1. **Refinery behaviour** in CX-033's rules engine (inputs from adjacent Silos through conduits, outputs to the Silo).
2. **Market values** feed CX-037's curve. Refining is the Claim → Capital bridge.
3. **Reagents** sold by one faction vendor per region. Prices respond to market events.
4. **The UI** shows input → output with the value multiplier as one line per refinery: no flowchart screen.

## Targets
| Target | Measure |
|---|---|
| A refining yard raises income by 1.8-2.5× over a raw-ore yard of equal size | `economy-sim` |
| Tier 3 requires all three gates (skill, adjacency, reagent): each gate's absence blocks it | the rules tests |

## Don'ts
- No more than 3 tiers. No 40-item recipe tree (a refusal: no crafting treadmill).

## Grounding (DeepSeek, 2026-12-01 night)

**Owners, exact**
- The Refinery and its recipes are already live in `src/data/sites.js`: `sm_refinery` :124-134 (power -8, modes), `sm_fabricator` :140-152, `SITE_RECIPES` :278-345 (`sr_smelt_iron`, `sr_fuse_silica`, `sr_blend_alloys`, `sr_synthesize_fuel`, plus fabricator recipes), `CLAIM_REFINERY_RECIPES` :481-496 (the claim-side table that reuses the site recipes), `RAID_RULES` :69-72.
- Production math: `src/systems/siteProduction.js` (395 lines) — `contactProfile` :33-60, recipe rate/plan `:148-170`; the site owner `src/systems/asteroidSites.js` (4,185 lines), placement `template === 'refinery'` :2385-2410, per-tick machines :3620-3656.
- The UI already shows the recipe as modes: `src/ui/asteroid/inspector.js` (contact/geology copy :411), `src/ui/asteroid/progressionGuide.js:139-169` (refinery recipe alternatives and the "find refinery bay" hint), `src/ui/asteroid/industryPlanner.js`, `src/ui/asteroid/asteroidScreen.js`.
- Market prices: `src/data/commodities.js` (`cmdty_ore_iron` 14, `cmdty_refined_metals` 91, `cmdty_alloys` 143, `cmdty_silicate` 7, `cmdty_purified_silica` 58, `cmdty_electronics` 109, `cmdty_ore_titanium` 51, `cmdty_ore_copper` 24). Price math lives in `src/economy/*` and `src/systems/economy.js`.
- The tech branch is `src/data/tech.js:104-133` (`tech_industrial_mining`, `tech_focused_extraction`, `tech_deep_core_mining`, `tech_bulk_logistics`, `tech_matter_compression`), not a numbered "Industry 3/5".
- The economy measurement that exists is `scripts/economy-hour-table.mjs` (headless, 60-minute cells, 3 seeds; package has no `economy-sim`). Other price gates: `npm run check:economy:curve`, `check:known-vs-live-prices`, `check:price-forecast`, `check:balance`.

**What already exists**
- Three tiers already exist in substance, not as plan tiers: smelt/fuse (tier 1), blend alloys/synthesize fuel (tier 2), fabricator parts (tier 3). The `sm_refinery` runs four modes; the `sm_fabricator` runs six.
- Real input→output and value multipliers are live (2 iron → 1 refined metal; 2 iron + 1 titanium → 1 alloy; 3 silicate → 1 purified silica; 2 silica + 1 metal → 3 electronics).
- Adjacency is real but by contact geology, not "next to crystal": each recipe has `contactOres` / `contactKinds` and geology accelerates; bare floor still works (`sm_refinery` desc :128-130).
- The claim-side refinery already reuses the site recipes (`CLAIM_REFINERY_RECIPES` :481-496), so there is one recipe book, not two.
- The UI is already one screen per machine with a mode picker and a guide; no separate flowchart screen.

**Current numbers**
- Base market ratios at equilibrium prices: iron smelt 91/(2x14) = **3.25x**; silica fuse 58/(3x7) = **2.76x**; alloy blend 143/(2x14+51) = **1.81x**; electronics 3x109/(2x58+91) = **1.58x**; regocrete 2x91/(2x7+91) = **1.73x**.
- The plan's targets are 2.2x smelt and 3.5x alloy; the live equilibrium ratios are 3.25x and 1.81x. The plan's "refining yard raises income 1.8-2.5x over raw" therefore cannot be evaluated against the current prices without deciding whether the target is per-unit or per-hour.
- Refinery power draw 8 MW; machine cost 4 regocrete + 1 control unit + 2 refined metals; install 7 s. Fabricator 10 MW.
- Industry tech nodes: 5, with prerequisites; costs range 1,400 cr + 0 RP to 10,500 cr + 14 RP. They unlock ships/mining modules, not refinery modes.
- No `reagent` commodity exists in `src/data/commodities.js`; no faction vendor system exists (`grep vendor src` finds only the GPU vendor string).

**Contradictions**
- LEAD-QUESTION: the plan's "Refinery next to crystal, plus Industry 3" does not match the live adjacency (titanium contact for alloy; matrix/basalt for silica; geology accelerates, bare floor works) or the live tech model (a 5-node tree with prerequisites, no rank 3/5). Is "Industry 3" the third industry tech row (`tech_deep_core_mining`), a new numeric rank, or something else?
- LEAD-QUESTION: the plan's 2.2x smelt and 3.5x alloy conflict with the live equilibrium ratios (3.25x smelt, 1.81x alloy). If the plan's numbers are the target, the price table or the recipe ratios must move; if the live numbers are correct, the plan's targets need to be restated per hour, not per unit.
- The plan's tier 3 "alloy plus a bought reagent → tech parts" has no reagent and no vendor. The closest live chain is fabricator parts from refined materials (`sr_fab_*`), and the closest "reagent" is a rare ore contact (`cmdty_ore_titanium`, `cmdty_ore_goldium`) fed by geology, not bought.
- The plan says "no flowchart screen"; the live UI is already a per-machine inspector with a mode list, but `src/ui/asteroid/industryPlanner.js` has a network/route view. "No flowchart" may forbid the planner view; state which screen is meant.
- The plan names an `economy-sim` tool; there is no such script. The live measurements are `economy-hour-table.mjs`, `check:balance` and the `check:economy:*` gates.
- The plan's "one faction vendor per region" is a new economy system; R20 says prices are closed-form and events end regimes, and there is no vendor owner today. It would need a data row per faction and a UI, not just a price.

**Risks and order**
- `src/data/sites.js` and `src/systems/siteProduction.js` are shared with CX-033/CX-034/CX-103; the recipe table is the one owner. Do not add a second refinery table.
- Any price/recipe change moves `check:balance`, `check:economy:curve` and the prospect/economy hour numbers. Measure with `economy-hour-table.mjs` before and after rather than asserting a multiplier.
- If a reagent vendor is added, it must ride the existing station market UI and the R20 price model; a new vendor screen fights the market screen for the player.
- Order: (1) decide per-unit vs per-hour targets and the "Industry" meaning; (2) make the three tiers explicit labels over the existing recipes (no new recipes); (3) if needed, add one reagent as a rare-ore commodity and a faction stall on the existing market; (4) UI line per refinery; (5) measure the yard-hour ratio with the existing script.
