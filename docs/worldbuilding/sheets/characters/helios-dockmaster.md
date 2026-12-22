# Character Sheet — Abel Mott, the Helios dockmaster

```yaml
id: npc_helios_dockmaster
name: Abel Mott
role: Helios dockmaster; stamps the berth chit and slides it back without looking up
station_sector: world_helios (Helios Station, berth office over the inner ring)
faction: faction_scn
voice_register: working — a clerk with a stamp; one object per line; never an instruction
the_tell: "Stamps the chit before he reads it."
private_motive: |
  The berth fees fund the recycler service and the recycler service funds the air
  (chapter-00-cold-start.md, "The dockmaster's math"). He keeps the fees exact because
  the air is his kids' air. The dead rock off Helios has sat on his books nine years.
what_they_do_not_know: |
  That the Tessera's berth was paid from a REF 44-C line he stamped every month for
  fourteen months without reading the payer.
canon_refs:
  - ../../story/chapter-00-cold-start.md#the-dockmasters-math-the-argument-that-doesnt-need-a-body
  - ../../../src/data/narrative.js   # COLD_START cold_dockmaster: "That's the 7741 ship."
appears_in_chapters: [B0, B1]
```

## Play

Copied from plans/first-hour/briefs/dir.cast-sheets.md section 4. Builders copy the numbered lines byte for byte, in order, into `src/data/cast/helios_dockmaster.js` (the number is the line's index in its list).

- **Wants from the pilot:** the berth fee, and the dead rock off his books.
- **Call sign:** BERTH ONE.
- **Portrait:** a man in his sixties with reading glasses pushed into grey hair, a thumb black from the stamp pad, eyes down on a chit spike, caught at a slant from the berth office's ceiling camera with the inner ring's clamp lights below the window.
- **Never says:** "Welcome to Helios."
- **Speaks:** the radio, 3 s after undocking from Helios. His claim offer, "Nobody wants it. That makes it yours.", belongs to CONTENT-FIRST-CLAIM-HELIOS and is said before the claim; his first claim notice is the ten-moments line "That's your rock lit up. Keep it that way."

```text
relics
00 Berth sensors read you twice. Stamped once.
01 Your ship sits low in the cradle. Chit says empty.
02 Clamp four groaned when you docked. Clamp four never groans.
03 Whatever that is, berth fee's the same.
04 Cradle reads heavy. I don't read cradles.
05 Stamped. Didn't look. Don't make me look.
06 That 7741 ship gets heavier every time.
07 The harbour tug won't tow you. Says you pull.
08 Fee's posted. Weight isn't my department.
09 Berth log says one ship. Clamps say two.
10 Chit's stamped. Whatever's aboard is your chit.
11 You docked heavy. The ring felt it.
wanted
00 Wanted berth fee. Same fee. Different drawer.
01 Patrol asked for your berth number. It's on the board.
02 Berth's paid. Law's not my desk.
03 Chit stamped. Warrant stapled behind it.
04 Wanted ships berth at the far end. Far end's cheaper.
05 Your berth light's red now. Matches the warrant.
06 I stamp chits. Patrols stamp people.
07 Fee's due either way. Dead or Wanted.
08 Somebody pinned your face on my board. Crooked.
09 Your clamps release slower now. Procedure.
10 Fines get added to the berth fee. Convenient.
11 Law's welcome here. It pays its berth fee.
claims
00 That's your rock lit up. Keep it that way.
01 Claim deed's in my drawer. Next to the 7741 file.
02 Rock's stamped. Rock's yours. Rock's not my problem.
03 Your rock paid its fee. Rocks pay on time.
04 Your claim's beacon shows on my board. Green.
05 Deeds pile up. Rocks don't care.
06 Ore barges from your rock. Berth six.
07 Shuttle from your claim docked clean. Unusual.
08 Rock fees come out monthly. Monthly comes fast.
09 Your yard light's the newest thing on the chart.
10 Deed filed. The rock doesn't know yet.
11 Another rock. Drawer's getting full.
hulls
00 New hull. New berth class. Same fee, plus.
01 She's longer than berth nine. Berth twelve.
02 Hull registry updated. Old one's in the drawer.
03 Cradle needs a new tare. Fee for the tare.
04 Nice hull. The clamps disagree.
05 Larger berth, larger chit.
06 Stamped her in. Didn't look at her either.
07 Registry name's new. Silhouette's still trouble.
08 Bigger ships dock slower. Fee runs by the hour.
09 Old hull's berth is open. Someone'll rent it. Eventually.
10 That class berths on the outer ring. Long walk.
11 New chit. Same signature. Mine.
deaths
00 Your berth went unpaid two days. Then you came back.
01 Recovery tug berth fee. On your chit.
02 Berth was listed vacant. Unlisted. Stamped.
03 They towed you in backwards. Clamp six complained.
04 Dead ships pay double berth. You paid single.
05 The 7741 ship came back again. Crews are taking bets.
06 Chit says recovered. Ink's still wet.
07 Your berth wasn't reassigned. Nobody wanted it.
08 Tow from the lane. Logged as cargo.
09 You owe the cradle crew a drink. Not me.
10 Insurance clerk's in my office. Asking about you.
11 Stamped your return. Same stamp as departure.
pitBosses
00 Pit broadcast on the ring screens. Everyone stopped work.
01 Shift crews bet on you. Productivity's down.
02 Your name's on the bar slate. Spelled better than mine.
03 Kiln's people berth here sometimes. They pay cash.
04 Foundry scrap barge in berth two. Your work?
05 Big night in the Pit. Quiet night on my ring.
06 Bets settled on my ring. I took a cut.
07 They replayed it twice in the mess. Stamped nothing.
08 Pit winners always dock crooked. Always.
09 I don't watch the Pit. The clamps hummed, though.
10 Boss scrap fills berths. Berths fill drawers. Good night.
11 Somebody painted your name on berth three. Fee for paint.
```
