# fh2-look-bodies-hitch-ghost-and-deed-panel: The Hitch's ghost, tallies and earned deed tags each get a panel and none erase another

- **Player gets:** The B.T. ghost rides the Hitch's nose, the kill tallies run along the aft starboard rail, and the tag the yard paints for your deeds (concord, frontier, industrial) sits on its own forward starboard panel. Do more, the hull says more; nothing you earn paints over the grin.
- **Feel / skill / environment:** Feel: a hull that is a ledger of its own history. Skill: deeds read as skill gain on the ship itself, readable from the berth. Environment: tags are painted on metal in hull space, lit like the plate, never a HUD badge.
- **Design call:**
  - Advisor call 2 (voice): "The Hitch keeps a fixed personal mark; deed decals go on a second panel and never erase it. Keep both mascots: the B.T. ghost is the Hitch's nose art, and the smiley is the crews' tag." Dossier 08 decisions 5 and 6, option A and B.
  - Panels in sheet space (+u nose): aft panel u 0.14-0.46, v 0.34-0.66 is the grin (previous job); ghost panel u 0.62-0.80, v 0.42-0.58 (small, white with a dark outline); tally rail u 0.18-0.42, v 0.60-0.68 with the 13 strokes of drawBorrowedTime; deed panel u 0.50-0.88, v 0.52-0.70 where the active deed decal is drawn offscreen at 512 px and drawImage-scaled into the rect.
  - The deed decal stays in appearance.decalId and the history:decal handler in ships.js is left exactly as is. The ghost and tallies become part of the personal layer (always drawn); "borrowed_time" as a decal choice (an ace kill, or picked in Shipworks) draws its B.T. tag in the deed panel like any other.
  - No save shape change and no sim change; no golden moves.
- **Build:**
1. illustratedStencils.js: split drawBorrowedTime into drawHitchGhost (nose panel) and drawHitchTallies (rail panel) feeding the personal layer; add composeDeedPanel(id) that renders STYLE_DRAWERS[id] to an offscreen canvas and scales it into the deed panel rect; replace the previous aft-panel clip with clips for every reserved panel.
2. visualFactory.js ~line 1579: the nose art draw is gated on pal.decalId === "borrowed_time"; make the procedural path read the same personal rule (kestrelWearsPersonalMark) so there is one rule, and leave the procedural Shipworks preview working.
3. Test in test/hull-stencil-decals.test.mjs and test/faction-stencil-identity.test.mjs: each of the five deed decals composes with the personal layer; ink inside the grin, ghost and tally panels is identical across decals; deed ink is confined to the deed panel.
4. Shoot the Shipworks bench frame for concord and frontier, open both PNGs and confirm grin, ghost, tallies and the tag all read and do not overlap.
- **Files:** src/render/illustratedStencils.js, src/render/visualFactory.js, test/hull-stencil-decals.test.mjs, test/faction-stencil-identity.test.mjs. **Lane:** render
- **Deletes:** The decal-id gate on the ghost and tally draw (pal.decalId === "borrowed_time") and the whole-sheet drawing of the deed decals (they draw only into the deed panel).
- **Done means on:** Always on for the player's Hitch; deeds repaint only the deed panel.
- **Check:** node --test test/hull-stencil-decals.test.mjs test/faction-stencil-identity.test.mjs; node scripts/ui-bench.mjs --shot=<Shipworks id> for two decals, open both.
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** fh2-look-bodies-hitch-bold-mark
- **Wave:** 1
