# CX-040: Refining. Raw ore becomes worth more, if you have the skill, the building and the right neighbour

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
