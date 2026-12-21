<!-- FENCED REFERENCE: not canon -->
> **Fenced reference.** Per [RECONCILIATION_STATUS_2026-07-27.md](RECONCILIATION_STATUS_2026-07-27.md) this recovery-branch draft is retained for provenance only; committed canon and [design/overhaul/00_RULINGS.md](../../design/overhaul/00_RULINGS.md) outrank it.

# Character Sheet — Wex

```yaml
id: npc_wex
name: Wex
role: Depot manager, Helios Bay 7
station_sector: world_helios (S1, Helios Prime — Bay 7 industrial depot)
faction: faction_scn
voice_register: |
  Cheerful efficiency. The only person in the game who genuinely likes his job.
  Talks about throughput the way other people talk about weather.
the_tell: "Filed the smell ticket. Status: CLOSED — NO ACTION REQUIRED. Didn't look up."
private_motive: |
  Wex shelved a 12.4-tonne catalyst grid in year 3 because Helios already had
  a better one. The install crew came Monday, left Thursday. Wex filed the
  lounge-air complaint about the machine-oil smell for that one week. The
  complaint is the only record the grid was ever physically present. Wex does
  not think about the grid. Wex thinks about throughput.
what_they_do_not_know: |
  That the grid he shelved was stolen from a station whose air is now poison,
  and the grid he issued in year 17 was the same grid, and the pilot who
  hauled it killed a man to do so, and Wex filed the issue ticket on a
  Thursday and went home.
dostoyevsky_layer:
  theme: the_punchline_that_is_the_indictment
  expression: |
    Ritchie's punchline embodied — the man three rungs up and one week into
    the install who filed the form. Not stupid. Not cruel. Just Thursday.
    The funniest character in the game is also the one whose filing killed
    forty thousand people slowly, and he doesn't know, and the form was
    correct.
  where_it_lands: B5-B6 (Bay 7 discovery), SIDE-STORIES §5 (smell ticket)
graffiti:
  - "RECEIVED YEAR 3. INSTALL PENDING. NO ACTION."
canon_refs:
  - ../../CREATIVE-DIRECTION.md  # §4, §12.5
  - ../story/THE-STORYLINE.md  # smell ticket interlude
  - ../story/SIDE-STORIES.md  # §5
appears_in_chapters: [B5, B6]
```

## Notes

- Wex is the comic-horror hinge. The only funny thing about him is the form. The form is the
  only record of the crime. The crime is the air. The form says NO ACTION REQUIRED.
- Ticket number 88,214. End on the number.
- The grid's full object path (R12): year 3 Pit→Helios (shelved); year 17 issued as TITANIUM
  ALLOY consigned home to the Pit; skimmed in transit; never arrived. Wex's rack is the middle
  fourteen years.

## Play

This play section is canon from 21 Dec (dir.cast-sheets.md section 3), even though the draft above is fenced.

Copied from plans/first-hour/briefs/dir.cast-sheets.md section 4. Builders copy the numbered lines byte for byte, in order, into `src/data/cast/wex.js` (the number is the line's index in its list).

- **Wants from the pilot:** every ticket closed, throughput up.
- **Call sign:** BAY SEVEN.
- **Portrait:** existing `portrait_wex.jpg` stays: an old man behind the depot cage, install-pending tags clipped down his jacket, files stacked to the wire. His cheer is in the words, not the face.
- **Never says:** "That's my fault."
- **Speaks:** at the Helios bar (`station_helios`). His greeting seed, "Bay 7. Don't scratch it. It's already scratched.", is his first new-hull line.

```text
relics
00 Funny ticket on your ship. Filed it. Closed it.
01 Shelf in Bay 7 hums now. Filed a hum ticket.
02 Whatever you're carrying, it's not in my system. Love that.
03 Your hold reads weird. Weird is a category. Filed.
04 Bay 7 has a shelf for that. Install pending.
05 Nineteen years, I've seen everything. Not that.
06 Smells like machine oil. I'll ticket the smell.
07 Don't leave it here. Things left here stay forever.
08 Strange cargo, strange paperwork. My favourite kind.
09 Status received. Install pending. Action none. Perfect.
10 It made my clipboard heavier. Is that normal?
11 Your ticket's in the big drawer now. Prestigious drawer.
wanted
00 Wanted pilots get a red tag. Yours is lovely.
01 Patrol filed a request for your berth log. Processing!
02 Processing times for Wanted pilots: generous. Very generous.
03 I don't do law. I do throughput.
04 Your berth stays yours. Bay 7 doesn't judge.
05 Wanted, unwanted, it's all inventory to me.
06 Concord wants your manifests. I lost them. Efficiently.
07 Flagged pilots move faster. I respect the throughput.
08 New tag on your file. Red. Pops nicely.
09 I filed you under pending. Pending lasts years.
10 Somebody asked where you were. Bay 7, I said. Eventually.
11 Wanted's just a status. Statuses change. Mine never do.
claims
00 A claim! Inventory with a view.
01 Your rock's output routes through Bay 7. Lucky rock.
02 Owners get a priority lane. It's the same lane.
03 Ore in, ticket out. Best rhythm there is.
04 I made your claim a folder. Lovely thick folder.
05 Raiders are just unscheduled pickups.
06 Your yard's on my board now. Green light.
07 Every rock needs a depot. You've got me.
08 I ticketed your rock. It's officially a rock.
09 Throughput's up four percent. That's you, that is.
10 Another rock, another slip. I'll frame this one.
11 A yard. Bay 7 thinks that's beautiful.
hulls
00 Bay 7. Don't scratch it. It's already scratched.
01 New hull! New berth tag! Wonderful day for tags.
02 She's longer than the slot. We'll file a slot.
03 Lovely lines. Terrible clearance. I'll manage.
04 Old hull's in the system forever. Nothing leaves.
05 Bigger ship, bigger shelf. I have shelves.
06 I'll need two forms. I've already filled them.
07 Docking clamps hate her. Clamps hate everyone.
08 New registry, same pilot. Throughput doesn't care.
09 Ooh. Bay 7 hasn't seen one of those.
10 You traded up. I filed the old one under memories.
11 Parked her crooked. Filed it as straight.
deaths
00 Your berth was flagged vacant. I unflagged it.
01 Rescue tug filed you as freight. Fixed it. Mostly.
02 Death certificate pending. I'll leave it pending.
03 Back from the dead! Paperwork says otherwise. Paperwork's wrong.
04 Lost a pilot, found a pilot. Net zero. Lovely.
05 Your locker almost got reassigned. I'm fast, though.
06 I closed your ticket. Then I opened it again.
07 Recovery fees came through. I sorted them alphabetically.
08 You died. Bay 7 didn't. Bay 7 never does.
09 They towed you in at shift change. Rude timing.
10 Welcome back. Your parking's paid through Thursday.
11 Status deceased. Crossed out. Status back. Initialled.
pitBosses
00 Pit result came over the board. Big throughput, that.
01 You took down a boss? I filed a celebratory ticket.
02 Kiln's crowd moves faster than my queue.
03 Scrap from the Pit doesn't route through me. Shame.
04 The bar was loud. I filed a noise ticket. Closed.
05 Boss down! That's a lot of salvage nobody tickets.
06 Foundry wreckage goes where? Nobody files it. Fascinating.
07 You're on the Pit board now. Lovely font.
08 Big kill. Big cleanup. Somebody's busy tonight.
09 Kiln's people never fill in forms. Never.
10 I watched the tape twice. Logged it as training.
11 Somebody should depot that Foundry. I volunteer.
```
