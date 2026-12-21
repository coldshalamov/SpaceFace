<!-- FENCED REFERENCE: not canon -->
> **Fenced reference.** Per [RECONCILIATION_STATUS_2026-07-27.md](RECONCILIATION_STATUS_2026-07-27.md) this recovery-branch draft is retained for provenance only; committed canon and [design/overhaul/00_RULINGS.md](../../design/overhaul/00_RULINGS.md) outrank it.

# Character Sheet — Inspector Sula Dree

```yaml
id: npc_dree
name: Inspector Sula Dree
role: Concord customs inspector, Gate 3 (formerly junior sweep officer)
station_sector: world_tethys (Gate 3 lives in Tethys Junction per the build: `src/data/gateThree.js`) / Gate 3 (contested band)
faction: faction_scn
voice_register: |
  Precise, procedural, decent. The voice of someone who believes the file
  because the file is the reason she joined. Talks like a manual that
  remembers it was written by a person.
the_tell: "Reads the file eleven seconds longer than the file requires."
private_motive: |
  Dree processed Wren's arrest nine years ago as a junior sweep officer. She
  has since been promoted into REF 44-C country. She believes the file. She
  believes every file. That is not a flaw; that is the job. In B6 she waives
  a REG 44-C second fine for Wren, knowing the cargo is dirty — the first
  entry in seventeen years of that gate's log with no fine attached.
what_they_do_not_know: |
  That the waiver will cost her the promotion track the correct filings built,
  and that she will keep the carbon in her locker because it was the only
  correct thing she ever filed, and that the correctness and the cost are the
  same filing. Also: that the arrest she processed nine years ago was the
  operation's instrument, and the file she believed then was the operation's
  filing, and she has never had a reason to re-read it.
dostoyevsky_layer:
  theme: mercy_priced_initialed_correctly
  expression: |
    Greene's whiskey priest as a customs inspector. The honest office the
    player can actually talk to. Mercy with a price tag, and the price tag is
    a personnel review that reads JUDGMENT: DEFERRED. Her decency is not a
    disguise. That is the horror.
  where_it_lands: B6 (the gate, the waiver, the review), B7 (ledger: the waiver as anomaly)
graffiti: []
canon_refs:
  - ../../CREATIVE-DIRECTION.md  # §4, §12.2
  - ../story/THE-STORYLINE.md  # B6 the gate
  - ../story/CONTEMPORARY-HISTORY.md  # §5
appears_in_chapters: [B6, B7]
```

## Notes

- Dree is the Greene beat fully landed in the game: the decent face of the machine, the one the
  player can actually talk to, and her decency is the horror because the decency runs the machine.
- The waived fine is the first mercy in the game that costs the person who gives it. Every other
  mercy (the re-categorization at B1, the popup at B3) costs the player. Dree's mercy costs Dree.
- The carbon slip in her locker is the only warm object in the game that isn't Lida's drawing.

## Play

This play section is canon from 21 Dec (dir.cast-sheets.md section 3), even though the draft above is fenced.

Copied from plans/first-hour/briefs/dir.cast-sheets.md section 4. Builders copy the numbered lines byte for byte, in order, into `src/data/cast/sula_dree.js` (the number is the line's index in its list).

- **Wants from the pilot:** one honest file with your name on it.
- **Call sign:** WALKER (she walks the hulls Hale holds).
- **Portrait:** existing `portrait_sula_dree.jpg` stays.
- **Never says:** "Off the record."
- **Speaks:** the radio at the Gate 3 weir, 3 s after a crossing she walked. Her bar seat stays at `station_dione_customs`. She processed the pilot's arrest nine years ago (dree.md), which is her first Wanted line.

```text
relics
00 I walked your hull. Something inside it walks back.
01 Your file says freight. My hands say otherwise.
02 I read it twice. It weighs wrong both times.
03 Whatever it is, the manual has no page.
04 I won't write what I can't name.
05 The scanner flinched. Scanners don't flinch.
06 I've seen this weight before. In a sealed file.
07 Keep it covered. Not for me. For them.
08 It's warm. Cargo isn't warm.
09 The file believes you. I'm still reading.
10 I logged the hull, not what's in it.
11 Hale initialled it. I'm the one who looked.
wanted
00 I processed you once. I hoped once was the end.
01 Your file came back. Thicker.
02 The warrant reads like someone wrote it fast.
03 Wanted means I hold you longer. I'm sorry.
04 The warrant is correct. I checked. I wanted it wrong.
05 I believe the file. I'd like to believe you.
06 The patrol asked how you seemed. I said tired.
07 Every warrant has a person under it. Usually.
08 Your name on the board. Spelled right, at least.
09 I'll walk your hull slowly. Slowly is a kindness.
10 The file doesn't know you. Neither do I. Yet.
11 You're making my job very simple. I hate that.
claims
00 You own something now. Owners get careful.
01 A claim is a promise to the file. Keep it.
02 I saw the stamp. Clean work. Unusual.
03 Ore from a claim has a home address. Good.
04 People with rocks run less. I hope.
05 Your yard's in the ledger. I read the entry.
06 Another thing of yours that stays put.
07 I grew up on a claim. Keep the light on.
08 Property makes people honest. Or careful liars.
09 I'll weigh your ore like anybody's. Fairly.
10 A rock doesn't lie. People who ship it might.
11 Your file has another address now.
hulls
00 New hull. Let me read her before I read you.
01 She's clean. Cleaner than her papers.
02 I walked her twice. She's honest metal.
03 Bigger hold. Bigger temptation. I'll be watching.
04 The old hull's file is closed. Mostly.
05 Good ship. Don't make me hold her.
06 Her registry was rewritten neatly. I noticed the neatness.
07 New ship, same hands on the stick.
08 She weighs what she says. For now.
09 Someone built her carefully. Fly her carefully.
10 New hulls are easy to read. Give it a month.
11 I logged her. I liked logging her.
deaths
00 Recovery list had your name. I read it twice.
01 You came back. The file doesn't always.
02 I'm glad. That's not procedure. I'm glad anyway.
03 The cause was filed as pilot error. Was it?
04 Your cargo was lost. Your fines were not.
05 People don't come back from the lane often.
06 I kept your file open. Out of habit.
07 They towed you past my ring. I looked.
08 I'd rather walk your hull than tow it.
09 Dying is not in your file. Coming back is.
10 I'd rather fine you than bury you.
11 Again. The file is running out of space.
pitBosses
00 The Pit was on the bar screen. You looked happy.
01 You fight for an audience now. I prefer the lane.
02 Kiln's floor isn't my gate. Lucky for Kiln.
03 Something big died in the Foundry. Your hands, I'm told.
04 Pit kills don't go in your file. Odd.
05 You're good at breaking things. I noticed.
06 Somebody bet my shift's wages on you. You won.
07 The Pit makes heroes fast. And bills faster.
08 I don't watch the Pit. I watched it once.
09 Big kill. Bigger story. The file stays small.
10 I hope Kiln paid you properly. She rarely does.
11 Throwing their own weapons back. That's almost lawful.
```

Dree's "I'm sorry." (wanted 03) is hers, not KAEL's: KAEL is the one who never says it.
