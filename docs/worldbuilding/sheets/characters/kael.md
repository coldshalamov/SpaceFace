# Character Sheet — KAEL

```yaml
id: npc_kael
name: KAEL (Dak, Torren's crew)
role: the friend who handed over the Tessera; a voice on the radio
station_sector: none in Concord space (exiled); met in person at the Ceres Refinery bar in Book 3
faction: unaffiliated
voice_register: working — a friend who owes you; short, warm, guilty
the_tell: "Says Torren's name when he means his own."
private_motive: |
  Square the six months. He paid the debt with a ship he was paid to keep, and he
  believes that if the pilot never asks who paid for the berth, the debt is paid twice.
what_they_do_not_know: |
  That the retainer made the pilot a dowsing rod, and the 7741 crew were the last rods.
  He thinks he sold a berth. He sold a person.
canon_refs:
  - ../../story/PROTAGONIST.md#the-twelve-years-after
  - old-crew.md
  - ../../../plans/first-hour/briefs/dir.relic-sites.md#1-the-answer-one-page
appears_in_chapters: [B0, B3]
```

## Play

Copied from plans/first-hour/briefs/dir.cast-sheets.md section 4. Builders copy the numbered lines byte for byte, in order, into `src/data/cast/kael.js` (the number is the line's index in its list).

- **Wants from the pilot:** never to ask who paid for the berth.
- **Call sign:** KAEL.
- **Portrait:** Dak at fifty-one, shaved head, nose broken and set twice, a Concord exile barcode burned into the back of the right hand held close to the lens, caught on a cracked handset camera in a Ceres refinery bunkroom under one sodium lamp.
- **Never says:** "I'm sorry."
- **Speaks:** the radio, 25 s after any undock in Adventure.

```text
relics
00 You found one. Don't weigh it at a station.
01 They never look down.
02 Keep it off the scale. Keep it off the radio.
03 Another one. The ship's getting heavy in the right places.
04 Don't tell me where. I sleep better.
05 Torren would've sold it. Don't be Torren.
06 It pulls, right? Like it's homesick.
07 That's two of us who know. Make it one.
08 Wrap it in lead and lie about it.
09 You're collecting. They notice collectors.
10 Put it under the cargo. Scales are lazy.
11 Every piece you find, somebody's missing one.
wanted
00 Wanted already? Took me a year.
01 Concord's got your picture. It's a bad picture.
02 Posters never get the eyes right. Yours look guilty.
03 You did six months for me. Don't do six more.
04 After the first time it's weather.
05 Rocks don't testify. Patrols do. Badly.
06 Heard the patrols say your name. Say it wrong, too.
07 They'll fine you before they shoot you. Usually.
08 I've been Wanted in four systems. It's mostly paperwork.
09 Keep it quiet near Helios. I can't come in.
10 Dak would've hit someone. You're doing better than Dak.
11 Still in the club. Dues are still terrible.
claims
00 A rock with your name on it. Look at you.
01 Owning things. That's how they get you.
02 Torren had a claim once. Kept a chair on it.
03 Nobody's going to take it. Somebody's going to try.
04 Used to sleep in vents. Now you own a rock.
05 Paper says it's yours. Paper said a lot of things.
06 Don't name it after me.
07 Rocks don't owe anybody. Best kind of partner.
08 Send me a picture. Of the rock. Not you.
09 Six months in the colony and now you're landed gentry.
10 Raiders can smell a new claim. So can I.
11 Build something ugly that works. That's all a yard is.
hulls
00 New hull? Somebody's moving up.
01 Did you strip the old one first? Always strip it.
02 Bigger ship, bigger berth fees. Welcome to it.
03 Bet she swings different on the Rope.
04 Don't get attached. I got attached once.
05 Looks fast. Looks expensive to fix.
06 Find where she rattles. Every ship rattles somewhere.
07 She's got no ghosts yet. Give it a week.
08 You trade up and I'm still on a bunk.
09 Paint over the registry. No. Don't. Forget I said that.
10 Heard the yard talking. They like the hull. Not you.
11 Every ship I owned ended up somebody's scrap.
deaths
00 They said your ship went dark. I held my breath.
01 You came back. Do that every time.
02 Dying's expensive. Ask me how I know.
03 Somebody pulled you out. Buy them a drink.
04 I don't have enough friends left to lose one.
05 Last crew on that ship didn't come back. You did.
06 Heard it on three channels. Nobody said your name right.
07 Don't make me identify anybody. I'm bad at faces.
08 Next time you die, call me first.
09 Torren died once. It took. Be better than Torren.
10 Patched up? Good. You sound terrible on the radio.
11 Heard you hit the hard thing. The hard thing won.
pitBosses
00 Saw the Pit tape. Kiln didn't even blink.
01 Still fighting in the Pit? On purpose?
02 Kiln pays in noise and bruises. Still. Nice.
03 Heard a big one went down in the Foundry. Yours?
04 Somebody's betting on you in the Pit. Not me. Yet.
05 Pit money's fast money. Fast goes both ways.
06 I fought in a pit once. Different pit. Same noise.
07 You dropped the big one. I heard a bar cheer.
08 Kiln never says well done. Take that as well done.
09 Pit fighters retire rich or retire. Pick one.
10 You threw its own junk at it. I love that.
11 Bring some of that back out here.
```
