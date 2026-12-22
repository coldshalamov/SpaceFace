# Character Sheet — Hale

```yaml
id: npc_hale
name: Hale
role: Concord customs inspector, Gate 3
station_sector: world_tethys (S2–S3, Gate 3)
faction: faction_scn   # Solar Concord Navy
voice_register: working — bureaucratic procedural; reads the regulation, not the hold
the_tell: "The handheld unit records the crate contents before the lid opens. Hale initials both entries."
private_motive: |
  None. Hale has no private caper. Hale runs the scanner. The scanner says
  what it says. The regulation says what the regulation says. The double fine
  is not an action Hale takes — it is a provision of REG 44-C that Hale
  correctly applies.
what_they_do_not_know: |
  Nothing — and that is the whole of it. Hale is the thread that ties every
  contract together legally; his blind adherence to REG 44-C validates the
  whole structure. Remove Hale and the double-fine apparatus collapses. The
  villainy routes through the honest man, which is the only villainy you can't
  arrest. Hale does not know this. Hale has never, in seventeen years, failed
  to initial a legally required entry, and would not recognize the failure as
  a possibility, because the category "look in the hold" is someone else's
  department by regulation.
dostoyevsky_layer:
  theme: the_holy_fool
  expression: |
    The deepening (`DOSTOYEVSKY-LAYER.md §III`): Hale's goodness is
    constitutive, not chosen. The holy fool's innocence is what makes him
    indispensable to the corrupt world around him. The priest administers the
    sacrament; the hold is someone else's department. Hale is being asked, by
    the wall, to read his own handwriting — and initials the maintenance
    request to paint over it.
  where_it_lands: B4 (the customs-clearance contract that routes through Gate 3), B7 (the Choice-A mirror)
graffiti:
  - "THE LOG REMEMBERS WHAT THE EYE SKIPPED."
  - "HALE INITIALED BOTH. GATE 3. YEAR 7. THE SECOND ENTRY IS FILED UNDER REG 44-C. GO LOOK."
canon_refs:
  - ../story/NPCs-CANONICAL.md#HALE
  - ../story/NPC-ECOLOGY.md#the-structural-reveal   # "HALE (the systemic anchor)"
  - ../story/ATMOSPHERIC-ECONOMY.md#4-npc-dialog-atmospheric-jargon   # Hale dialog sample (canonical)
  - ../DOSTOYEVSKY-LAYER.md#the-holy-fool
  - ../DOSTOYEVSKY-LAYER.md#iii-two-figures-deepened
appears_in_chapters: [B4, B7]
```

## Notes

- Hale's atmospheric-economy dialog sample is the canonical statement of the holy-fool position and a protected-class line: *"The manifest says titanium. The scan says 12,400 kilograms. The seal is Concord ALA. Under REG 44-C, I don't break Concord seals. If the Pit is short of Silt this cycle, they can file an appeal with Logistics Oversight. I don't change the numbers on the sheet. I just sign it."*
- Hale is `NPC-ECOLOGY.md`'s declared **systemic anchor** (paired with Mira as the physical pivot). The dual-center is the le Carré move: the corrupt structure runs *through* the non-corrupt person.
- Hale and Rook are the year-four-accident pair (`NPC-ECOLOGY.md` — the log formatted to pass Hale's scanner handshake without being read; "they don't talk about it. The format still works.").

## Play

Copied from plans/first-hour/briefs/dir.cast-sheets.md section 4. Builders copy the numbered lines byte for byte, in order, into `src/data/cast/hale.js` (the number is the line's index in its list).

- **Wants from the pilot:** a manifest that matches the scale.
- **Call sign:** GATE THREE DESK.
- **Portrait:** existing `portrait_hale.jpg` stays: plain regulation workwear, careful grooming, face-on through a clean Concord compliance scanner. No outlaw coding.
- **Never says:** "I'll let it slide." Hale never uses a contraction, in any line.
- **Speaks:** the radio at the Gate 3 weir, 3 s after a crossing filed without inspection.

```text
relics
00 Scale reads over. Manifest reads clean. I initial both.
01 Undeclared mass is not my concern. Declared mass is.
02 The hold is another department. I do not visit departments.
03 Your ship weighs more than your ship. Noted.
04 I do not open holds. I read numbers.
05 The difference is recorded. The difference is not explained.
06 A second fine applies. It applied last time also.
07 The regulation does not ask what it is.
08 Weight logged. Origin field blank. That is permitted.
09 I have initialled this entry. Both copies.
10 Seventeen years. The scale has never been wrong.
11 Mass in excess of papers. Filed in the drawer.
wanted
00 Your status has changed. The fine has not.
01 Wanted pilots cross the same ring at the same rate.
02 I am not the police. I am the scale.
03 Your file has another page now.
04 A warrant does not alter tonnage.
05 The patrol requested your weight. I have provided it.
06 Flight from enforcement is a separate form.
07 Status noted. Crossing logged. The ring is indifferent.
08 I do not judge. The regulation does.
09 Your name was read aloud today. Correctly.
10 Wanted is a category. Categories have fees.
11 The fine is the same. The tone is not.
claims
00 A claim is registered under your name. Declarations follow.
01 Owners declare monthly. The form is long.
02 Declared ore is ore. Undeclared ore is a fine.
03 Your yard now appears in my ledger.
04 Property changes the scale. It does not change the regulation.
05 I have added a line for your claim.
06 Ore crossing this ring will be weighed. All of it.
07 Ownership is a privilege. It is also a filing.
08 Your claim was stamped elsewhere. I countersigned.
09 The rock is lawful. What it ships may not be.
10 You have become a supplier. Suppliers are inspected.
11 A claim is noted. My opinion is not recorded.
hulls
00 New hull. New baseline. The old one is archived.
01 Your registered mass has changed. The fine table has not.
02 The scale required a new tare. It has one.
03 Hull change recorded. The prior hull remains on file.
04 A larger hull carries larger declarations.
05 The registry and the scale disagree. I record both.
06 This hull was last weighed under another name.
07 New ship. Same pilot. Same file.
08 Your tonnage has increased. So has your page count.
09 I do not admire ships. I weigh them.
10 Dry mass declared. Wet mass observed. Both initialled.
11 Hull exchange is lawful. It is also paperwork.
deaths
00 Your last crossing had no return. Until now.
01 A recovery was filed. Your file remains open.
02 Deceased pilots leave the queue. You were restored.
03 Your cargo did not survive. The fine did.
04 The incident is recorded. The cause field is blank.
05 Death is not an exemption.
06 I initialled your recovery. Both entries.
07 Your weight is lower. The record explains it.
08 The ring logged you twice. Once was in a tug.
09 Survival is not my department. Weight is.
10 Your fines were suspended for the interval. They resume.
11 Welcome is not a word I file.
pitBosses
00 Pit results are not customs matters. I was informed anyway.
01 The Pit does not declare its mass. It should.
02 I am told you destroyed something large. It was undeclared.
03 Pit salvage crossing this ring will be weighed.
04 The Foundry operates outside the regulation. For now.
05 Your name appeared on a broadcast. I did not watch.
06 Violence for an audience is licensed. Barely.
07 Madame Kiln has never filed a manifest.
08 A large mass was reduced to small masses. Noted.
09 Your reputation has a weight. I cannot read it.
10 The broadcast was loud. The regulation is quiet.
11 Pit winnings are income. Income is declared.
```
