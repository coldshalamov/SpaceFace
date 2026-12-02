# CX-144: Level-up cards, decided. What a card shows, how three are chosen, and how the six seconds feel (implements CX-022/023)

Chunk: C/I · Wave 3 · Owners: the Swarm level-up and Crate card UI (bench `swarm-teach`, `pilot-tree-swarm`), the pilot
cards CSS (`src/ui/pilotCardsCss.js`), and the offer logic

## A card's face (the CX-121 states; the finish tokens; no rarity colours)
- **Top:** the icon (from the kit) of the item's family (gun, power bend, head, hull, node), 32 px.
- **Middle:** the name in the label face (CX-116, CX-115 or CX-029 names), 18 px.
- **Below:** one effect line, ≤ 48 characters (e.g. `Fire rate +6%.`, `Two Lines at once.`). From the data's
  description; never improvised.
- **Bottom left:** the branch tag (Gunner, Bruiser, …) at 12 px, in that branch's accent (from the tokens).
- **Bottom right:** the price in scrap (Crate) or `Free` (level-up); tabular figures.
- **Keycap:** `1`, `2`, `3` (keyboard) or the pad glyph, top right of the card.

## Choosing the three (deterministic with the run seed)
1. One card from the branch with the most points (if more than 2 points are invested). Otherwise any.
2. One card from a different branch that has a synergy with your current guns or powers (CX-022's build table).
3. One "wild" card from the unlocked pool (CX-027), weighted toward verbs you have not used this run, the nudge
   (CX-024).

No duplicates. No rerolls in v1.

## The six seconds
- The world runs at 25% speed (enemies only: CX-023's rule) while the cards are up. Your ship is still controllable.
  If R14 is read to forbid this, use a full pause (CX-023's question) and log it.
- **A thin countdown bar** (2 px, the lit fill) drains along the bottom edge of the card row over 6 s. At 0, card 1 is
  taken.
- **Choosing** presses the card (the CX-121 pressed state), plays the confirm sound (CX-067), and closes in 180 ms.

## Targets
The bench shots pass at desktop and phone sizes. The choosing rules are tested with seeds. The card-open-to-close median
is ≤ 3 s for the bot.
