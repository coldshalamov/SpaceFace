# Character Sheet — Kessler

```yaml
id: npc_kessler
name: Kessler
role: cargo weigher, Tycho Relay
station_sector: world_tethys (S2–S3, Tycho Relay)
faction: faction_mts
voice_register: working — clipped transactional; never varies the formula
the_tell: "Thumb twice on the seal. Manifest logged before scan clears."
private_motive: |
  Saving the skim for nineteen years to buy his daughter a berth on a Core
  station where the air is warm. He has the number. The number is precise.
  He has never told the daughter. The daughter is nine and thinks her father
  weighs cargo.
what_they_do_not_know: |
  The six years the number assumes will become twelve, then twenty. The
  daughter will grow up breathing Tycho air, marry someone who weighs cargo,
  and her son will stand at a scale. Also: his under-weighing feeds the
  eight-node runoff that keeps the Pit's air Chalk. The skim that buys his
  daughter's berth is the same skim, by volume, that keeps forty thousand
  people he's never met breathing slow.
dostoyevsky_layer:
  theme: suffering_as_epistemology_redeemed_and_refused
  expression: |
    "The savings is the prayer. The prayer is the only honest thing on the
    scale." (Protected line.) Kessler knows the air is bad. He saves anyway.
    The dignity is in the continuation, not the resolution. The truth the
    suffering reveals (the scale is rigged) does not redeem the sufferer —
    it just keeps him on the scale.
  where_it_lands: B1 (first contract at Tycho), B6 (the number that never arrives)
graffiti:
  - "THE SCALE LIES WHEN THE THUMB IS ON IT."        # first visit
  - "KESSLER. SCALE 4. TYCHO. TWENTY-TWO MONTHS. LOOK IT UP."  # second visit, different hand
canon_refs:
  - ../story/NPCs-CANONICAL.md#KESSLER
  - ../story/NPC-ECOLOGY.md#the-graph
  - ../story/ATMOSPHERIC-ECONOMY.md#4-npc-dialog-atmospheric-jargon
  - ../DOSTOYEVSKY-LAYER.md#suffering-as-epistemology-redeemed-and-refused
appears_in_chapters: [B1, B6]
```

## Notes

- The ongoing ore skim Kessler runs is the **sub-tonne, under-audit-threshold** bleed. The 12.4-tonne recycler grid was never his to hide (that left legally on VALE-ALA-47A). His crime is the death-of-a-thousand-cuts that the audit threshold is calibrated to miss.
- His daughter is the off-frame load-bearing innocent. She is nine. She is why the caper has a shape that looks, from inside Kessler's head, like love.

## Play

Copied from plans/first-hour/briefs/dir.cast-sheets.md section 4. Builders copy the numbered lines byte for byte, in order, into `src/data/cast/kessler.js` (the number is the line's index in its list).

- **Wants from the pilot:** your freight on his scale, weighed once, never twice.
- **Call sign:** SCALE FOUR.
- **Portrait:** existing `portrait_kessler.jpg` stays: orange scale coat, the daughter's braided cord on his chest, his thumb and the seal reader intruding into a grimy compliance-camera frame.
- **Never says:** a weight he did not read off the scale.
- **Speaks:** at the Helios bar, Scale 4 on the freight deck (`station_helios`).

```text
relics
00 Scale's fine. Scale's always fine.
01 You weigh different. Don't come to Scale 4 like that.
02 Thumb twice on the seal. Yours too, today.
03 Whatever it is, it's not on my manifest.
04 Hull reads heavy. I logged it as paint.
05 I don't weigh ships. I weigh what's in them. Mostly.
06 The needle moved when you docked. Needles don't move.
07 Twelve-four reads twelve-four. You read wrong.
08 Keep it in the hold. My scale gets ideas.
09 Nineteen years on this scale. Never this.
10 I wrote down nothing. Thumb twice. Done.
11 Heavy's not a crime. Heavy and quiet is.
wanted
00 Your name's on a list. Lists weigh nothing. Scale's fine.
01 Wanted doesn't change your tonnage. Get on.
02 Patrol asked about you. I weighed the patrol.
03 Concord fines by the tonne now. You're light. Good.
04 I don't see faces. I see numbers.
05 Wanted pilots pay the same rate. Plus a little.
06 You came in hot. Scale doesn't care. I might.
07 Keep the law off my deck. It's a small deck.
08 Hale's going to love you. He loves everyone equally.
09 They'll weigh you at Gate 3 twice now.
10 My daughter asks why pilots run. I say weight.
11 Logged you as late, not Wanted. Same thing here.
claims
00 A claim. Now you're a supplier. Suppliers get skimmed.
01 Ore from your rock comes through Scale 4. Remember that.
02 Rocks are honest. People who weigh rocks aren't.
03 New rock, new load. I weigh it fair. Once.
04 Owners pay the scale fee. Welcome to owners.
05 I'll know what your rock makes before you do.
06 Every claim's short in its first month. Every one.
07 Moisture loss. You'll hear that a lot now.
08 Bring it wet, I weigh it wet. Your call.
09 A yard. Nice. My daughter wants a yard.
10 Your rock, my scale. We'll get along.
11 Drift buys ore too. Drift rounds down.
hulls
00 New hull. Empty weight's wrong on the papers. Always is.
01 Bigger hold. Bigger number. Scale's fine with it.
02 I'll need her dry weight. I'll guess.
03 Registry says one tonne lighter. Registry lies.
04 That one's been through Scale 4 before. Different name.
05 Nice hull. Somebody's insurance paid for that.
06 You'll haul more. I'll weigh more. Everyone's happy.
07 Thumb on the seal. New ship, same thumb.
08 Heavy hulls skim easier. I'm just saying numbers.
09 Bring her round the back. Scale 4's the honest one.
10 New ship smell. That's coolant. Get it checked.
11 Logged. Hull, one. Pilot, same as before.
deaths
00 Thought I'd be weighing what was left of you.
01 You came back light. Lost some cargo. Lost some nerve?
02 Recovery bill came through Scale 4. I didn't skim it.
03 Dead pilots don't pay the scale fee. Stay alive.
04 Scale's fine. You look terrible.
05 I logged you as delayed. Delayed's cheaper than dead.
06 Last pilot who died twice stopped coming in.
07 My daughter drew you. You had more hull.
08 Insurance asked me your weight. I said average.
09 You're back. Your cargo's on a list somewhere.
10 Nobody weighs the dead here. That's Pit business.
11 Same thumb, same seal. Different pilot? No. Same.
pitBosses
00 Pit tape's on the bar screen. You, throwing scrap.
01 Kiln pays in Scrap. I pay in credits. Choose.
02 They say you dropped a big one in the Foundry.
03 Pit fighters come back heavier. Must be the ego.
04 Heard the crowd from here. Helios doesn't cheer.
05 My daughter bet on you. She's nine. She won.
06 Boss went down in the Pit. Tonnage of it? Unrecorded.
07 You fight for Kiln, you haul for me. Busy.
08 Nobody weighs what you kill in there. Shame.
09 Foundry's got a scale too. Nobody reads it.
10 Big one down. Scale's fine. Everything's fine.
11 Whatever Kiln pays, it's not enough. It never is.
```
