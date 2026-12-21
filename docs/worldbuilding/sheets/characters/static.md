# Character Sheet — The Static

```yaml
id: npc_static
name: The Static (the voice of Lane Nine)
role: pirate radio host; the only person on the band who reads the news the clerks file
station_sector: nowhere fixed; "Nobody owns this frequency." (src/data/flavor/040-band.js the_static)
faction: unaffiliated (rides Crimson Reach tolerance)
voice_register: overdriven pirate roast; talks about "somebody", "a certain rope", "the 7741 ship", never to the pilot by name
the_tell: "Laughs a half second before the joke."
private_motive: |
  Ratings. A lane with a pilot worth roasting is a lane people tune in to, and people
  who tune in pay the Static's tolls in gossip.
what_they_do_not_know: |
  That the static between the stars (SYMBOLISM-MOTIFS.md) is the pile pulling, and the
  frequency hums louder every time the pilot docks.
canon_refs:
  - ../../vibe/SYMBOLISM-MOTIFS.md#the-static
  - ../../../src/data/flavor/040-band.js   # the_static
appears_in_chapters: [B0, B1, B2, B3]
```

## Play

Copied from plans/first-hour/briefs/dir.cast-sheets.md section 4. Builders copy the numbered lines byte for byte, in order, into `src/data/cast/static.js` (the number is the line's index in its list).

- **Wants from the pilot:** a pilot worth roasting on air.
- **Call sign:** LANE NINE.
- **Portrait:** never a full face: a grinning lower jaw and a hand on a foam-taped mic in a pirate broadcast booth, a spray-painted smiley on the pop shield, blown out by a red on-air lamp on a cheap webcam.
- **Never says:** "Concord confirms."
- **Speaks:** the radio, 40 s after an undock, only when KAEL said nothing on that undock. Existing event lines on the band (static_77 "Lights came up at the Pit last night.", static_85 "New light in the belt. Somebody's home.") stay; nothing below repeats them.

```text
relics
00 Rumour on Lane Nine: somebody's hauling haunted mass.
01 Scales are crying all down the lane. Somebody's heavy.
02 A certain rope found a certain something. Hush.
03 Concord lost a crate it never had. Ha.
04 Every scale in Helios just flinched. Coincidence.
05 The Tessera's riding low tonight. Ask her why.
06 Grave robbing's a strong word. Archaeology's weak.
07 Old junk, new owner, loud radio. Love it.
08 Somebody looked down. Nobody looks down.
09 That ship's hauling ghosts. Ghosts don't pay tolls.
10 The Quiet wants it. Lane Nine wants an interview.
11 Mass with no manifest. Our favourite genre.
wanted
00 New face on the board. Ugly poster. Great pilot.
01 Concord's chasing a rope again. Place your bets.
02 Wanted list updated. Lane Nine approves.
03 That rope's worth money now. Don't tell the Reach.
04 Patrol lights on. Somebody's popular.
05 Another warrant. The printer's overheating.
06 Bad news for Concord, good news for ratings.
07 That's a bounty with a sense of humour.
08 The law's on somebody's tail. Lane Nine's on theirs.
09 Back on the board. Same bad photo.
10 Fines stacking like crates. Somebody's having a week.
11 Lane Nine's own outlaw. We'd print a shirt.
claims
00 Somebody staked a rock off Helios. Raiders, take notes.
01 Another rock lit. Landlord season.
02 A pilot with a deed. Deeds burn nicely.
03 Rock off Helios changed hands. Hands look shifty.
04 The rock was nobody's. Now it's somebody's. Drama.
05 Claim beacon pinging. Raiders love a ping.
06 Ore barge out of a new claim. Tasty.
07 Real estate. In this economy.
08 Raiders sharpening. Rock owners sweating.
09 New yard on the chart. Plumbing's a mess.
10 Somebody's farming rocks. Adorable.
11 Property's just loot that sits still.
hulls
00 New hull on the lane. Fresh paint, same pilot.
01 Somebody traded up. Insurance weeps.
02 That ship's too nice for this lane.
03 Big new hull. Big new target. Ratings up.
04 Old hull's up for sale. Ghost included.
05 Shiny registry. We give it a week.
06 The 7741 crew upgraded. Superstition downgraded.
07 Heavy hull spotted. Mind your toll booths.
08 New ship smell. Lane smell wins.
09 Rope on a bigger hull. Hide the freight.
10 Somebody bought a fast one. Patrols, stretch first.
11 That's not a ship. That's a statement.
deaths
00 The 7741 ship died again. Refuses to stay dead.
01 Tug hauled a pilot home. Still breathing. Lucky.
02 Somebody met a rock at speed. Rock's fine.
03 Recovery crews earned overtime tonight. You know who.
04 Obituary drafted. Obituary deleted. Busy night.
05 Lane claims another. Lane gives it back.
06 That pilot dies more than our ratings.
07 Wreck on the lane. Pilot not in it. Mystery.
08 Insurance pirates are circling. Ask Meridian.
09 Somebody died loud. We played it twice.
10 Ghost ship, ghost crew, ghost pilot. Same hull.
11 Dead and back by supper. Showbusiness.
pitBosses
00 Kiln's headliner got scrapped. Lane Nine had money on it.
01 Foundry boss in the skip. Kiln's buying a new one.
02 Boss ate its own ordnance. Lane Nine weeps with joy.
03 Pit tape's on every bar screen. Ratings up.
04 Kiln lost a big one. She'll invoice someone.
05 Another boss down. The Pit needs bigger bosses.
06 Crowd noise from Helios to Tethys. Big night.
07 The bookies are crying. Lane Nine is laughing.
08 Pit champion on our frequency. Wipe your feet.
09 That pilot makes the Foundry look easy. It isn't.
10 Scrap barge leaving the Pit. Heavy with boss.
11 Somebody's collecting Kiln's bosses. Kiln isn't amused.
```
