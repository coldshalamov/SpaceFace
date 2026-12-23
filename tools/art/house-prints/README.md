# House prints: how the card posters and the painted rooms are made

One look for everything that is not a fight: **gig posters pasted up in a scrapyard**. Four flat inks, a coarse
halftone, one huge subject, no words in the picture. Rooms are painted, dark on the side where the interface stands.

| You need | Do this |
|---|---|
| **A poster for one new card** | No painter and no sheet: write a subject in `SUBJECTS` in `src/ui/pilotCardPosters.js`. The press there lays the same four inks the same way (a flood, the dot field, a shape in bone and navy, a burst) and the page hangs what it draws; the three subjects already in it are the pattern. A dozen lines, and the subject stays inside x 120 to 360 and y 96 to 384, because the card crops the square. `node --test test/card-posters-hang.test.mjs` fails on a dealt card that has none, and on a subject for a card no table deals yet. |
| Posters for new cards | Write a sheet like the ones in `card-sheets.json`: same first and last sentences, your six subjects in the middle, **one ink for all six cells**, and the `style` line of that file at the end. |
| To paint it | `python tools/art/imagegen_variants.py run --out <temp folder> --name cards-13 --prompt-file p.txt --variants 3 --model gpt-6.3-astra --ref tools/art/house-prints/refs/ships.png tools/art/house-prints/refs/stencils.png`, then `contact`, and open every variant. |
| To cut it | `python tools/art/house-prints/slice_sheet.py <sheet.png> id1 id2 id3 id4 id5 id6`. A cell that belongs to another branch is printed in that branch's ink: `--flood gunner … juggernaut_bow_load=juggernaut`. |
| To hang it | Add the id to `PRINTS` in `src/ui/pilotCardPosters.js` (and to `INK` when the ink is not its branch's). A card that already has a subject there loses it: a card is printed on one press only. |
| A room | `places.json`, `back-rooms.json`, `side-rooms.json`, `save-hall.json`; the crane over the cards is `crane.json`. The references are two rooms that already hang: `assets/ui/generated/places/pit-bay.webp` and `wreck-dock.webp`. 1920 wide, WebP quality 84. |
| A real ship as a print | `python tools/art/house-prints/gig_poster.py <cutout.png> <out.png> --ink "#FFB000"`. |
| A ship dragging its ball of wrecks | `python tools/art/house-prints/gig_poster.py --haul ship_wasp*8,ship_drifter,ship_bastion --ship ship_kestrel <out.png>`. It is the picture of the game: the saved charge sheet (`refs/charge-sheet-poster.webp`, a big haul; `refs/charge-sheet-poster-three.webp`, three aboard) and the store use it. |
| The store pictures | `python tools/art/house-prints/gig_poster.py --store <folder>` prints all seven sizes in half a minute (`refs/store.webp`). Run it again when a ship's picture changes. |

Inks: gunner amber, bruiser coral red, rigger cyan, conjurer violet, juggernaut acid green, ghost steel blue, legendary
tangerine. As words for the painter: "warm amber #F2B030", "hot coral red #FF6240", "electric cyan #3FCDE6", "violet
#A77BFF", "acid green #7FD65F", "pale steel blue #9DB6E0", "hot tangerine #FF901A".

A subject is one sentence and one thing: a joke a person gets at 120 pixels ("a boxing glove on a lazy tong", "a fighter
on crutches with stars round its head"). Throw a cell away when it needs its name to be understood, when it has letters
in it, or when it has a face in the background. Record every set in a `manifest.json` beside it (`tools/art/IMAGEGEN.md`,
step 7).
