# Character Sheet — Madame Kiln

```yaml
id: npc_kiln
name: Madame Kiln
role: runs the Pit; host of the Foundry floor (arena id helios_core)
station_sector: the Pit (Swarm)
faction: unaffiliated (the house)
voice_register: promoter — dry, never cheering, never explaining; eight words or fewer
the_tell: "Counts the crowd before she counts the dead."
private_motive: |
  Keep the floor full and the deposits forfeit. Every pilot is a headliner until the
  round that makes them a cleanup bill.
what_they_do_not_know: |
  That the pilot she rents her floor to is carrying the thing every scale on the lane is
  looking for, and that her Foundry is the only room in the game nobody weighs.
canon_refs:
  - ../../vibe/vibe-04-the-pit.md
  - ../../../design/overhaul/09_SOUND.md#5-madame-kilns-lines
appears_in_chapters: [Swarm]
```

## Play

Copied from plans/first-hour/briefs/dir.cast-sheets.md section 4. Builders copy the numbered lines byte for byte, in order, into `src/data/cast/kiln.js` (the number is the line's index in its list).

- **Wants from the pilot:** you back on her floor, losing the deposit.
- **Call sign:** THE HOUSE.
- **Portrait:** a woman in her sixties, cropped silver hair, a welder's leather apron over a sequined promoter's jacket, a ledger pencil behind one ear, shot from the Foundry crane camera high above the floor with spark showers falling past her.
- **Never says:** "Well done."
- **Speaks:** the radio at the first breath of a Foundry run (after round 1). Her lines are capped at eight words. Her seed "New toy. Does it bleed?" is her first relic line.

```text
relics
00 New toy. Does it bleed?
01 You brought something heavy. Floor noticed.
02 Out there they dig. In here, we break.
03 Shiny find. Shinier if it hits something.
04 The old junk suits you. Show me.
05 Relic hunter in my room. How quaint.
06 Bring treasure to a fistfight. Bold.
07 It hums. My floor hates humming.
08 Found another? The floor's still the floor.
09 Your ship's heavier. So is the bill.
10 Precious cargo. Cheap room. Enjoy.
11 Whatever you dug up, it won't save you.
wanted
00 Wanted out there. Welcome in here.
01 The law won't follow you in. Pity.
02 Concord knows your name. So does my bookie.
03 Outlaw in the Foundry. Raises the odds.
04 Your face is on posters. Mine's on money.
05 Run from them. Not from me.
06 Fugitives fight harder. I've checked.
07 Bounty and a deposit. Busy pilot.
08 Fines out there. Deposits in here.
09 Wanted pilots tip better. Keep it up.
10 Nobody hides in my room. Try.
11 The patrols bet on you too. Badly.
claims
00 Landowner. Doesn't help in here.
01 Rock out there. Floor in here. Choose.
02 Own a rock. Rocks don't come here.
03 A yard. Cute. Bring the deposit.
04 Property won't stop a Wasp.
05 Gentry in the Foundry. Mind your boots.
06 Raiders took notes. So did I.
07 Your rock pays. Pay me.
08 Building things now. I break things.
09 A claim. Stake this room next.
10 Rocks don't throw back. Wasps do.
11 Landlord. Fight like a tenant.
hulls
00 New hull. Let's see it dented.
01 Bigger ship. Bigger target. Same room.
02 Fresh paint. My floor loves fresh paint.
03 That's a lot of hull to lose.
04 Nice ship. Shame about the pilot.
05 New frame, same habits. We'll see.
06 Heavy hull. Throws heavy. Dies heavy.
07 Shopping out there? Spend it here.
08 Pretty. Pretty doesn't last six rounds.
09 You upgraded. The room didn't.
10 New hull smell. Gone by round three.
11 Bring the old one. It had character.
deaths
00 Died out there for free? Amateur.
01 Death out there doesn't pay. Here it's ticketed.
02 Back from the dead. Deposit's still due.
03 You died on a lane. Embarrassing.
04 Out there, nobody watched. Here, everybody.
05 Practising dying? Do it here. Paid.
06 Lived again. My bookie's furious.
07 Dying for nothing. Unprofessional.
08 They towed you home. I'd have charged.
09 The lane got you. The wall waits.
10 Dead and back. Popular trick.
11 Died for a crate? Die for a crowd.
pitBosses
00 You dropped my big one. I'll buy another.
01 Another boss. The insurers hate you.
02 Bosses cost me. You cost more.
03 That one had a family. Mechanically.
04 You broke my headliner. Encore.
05 Floor still smells of boss. Good.
06 Big one's in the skip. Next.
07 The crowd remembers. I invoice.
08 Champion's weekend. Don't get comfortable.
09 Boss down. Bets paid. Mostly against.
10 I'll bill you for the cleanup.
11 You killed it. The room liked that.
```
