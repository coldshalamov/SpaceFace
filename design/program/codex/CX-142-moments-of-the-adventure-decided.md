# CX-142: Adventure's crafted moments, decided. The ticket paid, the raid warning, the wingman's voice, and the endings (implements CX-034/035/108)

Chunk: J/I · Wave 5 · Owners: the HUD credits plate, the raid scheduler (CX-034), wingmen (CX-035), and the endings
(CX-108)

## The ticket is paid (the Act II transition; about 2 h into Adventure)
1. The HUD credits plate's line `Ticket owed: {n} cr` rolls down to 0 (CX-055 rolling number) as the payment posts.
2. The line crossfades to `Ticket closed`, holds 3 s, then disappears for good.
3. Radio, Mara: `You made it back. The ticket didn't notice.` Then the Yardmaster, 4 s later: `Ticket closed. Yard
   thanks you for your service.`
4. The ship's stern decal (CX-134: the ticket number) gets a small stamped `PAID` over it. A decal swap with no
   animation beyond a 200 ms fade.
5. The Kestrel Yard town (CX-124) changes: the yard's crusher line lights go from red to amber (CX-038).

No fanfare. The quiet is the point.

## The raid warning (CX-034)
- **2 in-game hours before:**
  - radio, Mara: `Red Wake chatter about your rock. Two hours, maybe less.`;
  - the yard's map glyph gains the danger shading (CX-133);
  - the objective card adds `Defend {yard}` with a countdown.
- **At start:** radio, Kiln (it is a Pit round on your ground): `The floor's come to you. Try to keep your furniture.`
- **After:**
  - on a win: Mara, `Rock's still yours.`;
  - on a loss: Mara, `They took the silo stock. The rock's still yours.`

## Wingman voice (CX-035): replies to commands, one line each, in the hired pilot's register (tired, competent)
| Command | Reply |
|---|---|
| Cover me | `On your six.` |
| Attack my target | `Going in.` |
| Grab that | `Latching.` |
| Hold here | `Holding.` |
| Go home | `Heading in.` |
| Low hull (their own) | `Taking hits. Backing off.` |

## The endings (CX-108)
| Ending | The world changes | Unlock (a cosmetic hull trim) |
|---|---|---|
| **Burn** | every town's ticket boards go dark; the Guild escorts appear on your lanes; Kiln's Pit becomes the "Free Floor" (the round plate prefix `FREE FLOOR`) | **Ash trim:** soot grey with an ember edge |
| **Keep** | towns greet you with Kiln's faction voice; Red Wake hunts you (raids ×1.5); your yards fly a molten stripe | **Ledger trim:** black with gold leaf lines |
| **Return** | Concord patrols double; tolls drop 30%; Helios's sun-ring gains the Concord band | **Audit trim:** white with a navy band |

Each ending's last radio line is CX-108's. The credits (`credits` bench screen) roll over the world as it now is (the
title hangar, CX-131), with the trim on your hull.

## Targets
Each moment's sequence is tested: the order, the lines and the decal or trim swap. The bench shots of the credits pass.
