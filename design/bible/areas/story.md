# Story and people

Everything here waits for five strangers (PIL-05). It is settled now so that nobody writes against it.

### STORY-01 Who are you?

**Decision.** A convict on licence. The game calls you "pilot". **Wren** is the name on the paperwork. The ship's class is the **Hitch**; the registry has her down as **Tessera**. A new hull takes over the registration, not a new you.

**Why.** The first clue is that the file does not match the ship.

**Check.** Every slip, record and radio line uses these three names the same way.

**Now.** Partly — `src/data/ships.js`. Row STRUCT-ONE-NAME open.

**Picture.** No

### STORY-02 What is the story about?

**Decision.** Somebody gave you this ship to find out what it does to the scales. Old matter weighs more near its own kind, and your Rope is wound on a piece of it. The mystery is told in weights, the one thing your hands already know. No chosen one, no magic, no alien in person.

**Why.** A secret you can feel beats a secret you are told.

**Check.** A player says "it got heavier" before anyone in the game does.

**Now.** Partly — Contract 47-A is live. Rows PLAY-SCALE-4-READS-HEAVY and PLAY-KESSLER-WEIGHS-IT open.

**Picture.** No

### STORY-03 What happens in Books 0 to 3?

**Decision.** **0**: cut a sample, a black tow comes for it, dock at Bay 7; losing pays 60 % and opens a recovery. **1**: carry a sealed alloy load through Tethys; Scale 4 is caught skimming. **2**: Charon, over who has custody of Elroy; what you do decides who calls you next. **3**: refit, and swing ballast past the Vesta Foreman's prow. The key weight is 12.4 on paper and 22.32 on the beam; an ordinary 40.0 reads 37.6, which is the skim. The reading rises when you come alongside, and it can be repeated.

**Why.** Each book ends on an object that moved.

**Check.** Take the quiet branch and lose the load once. The story still goes on, differently.

**Now.** Partly — the opening book is live, `docs/systems/story.md`. Rows PLAY-SCALE-4-READS-HEAVY, CONTENT-47A-WHO-CALLS and CONTENT-UNDERDECK-JOB open.

**Picture.** No

### STORY-04 How does it end?

**Decision.** Eight books, ending in a last tow with five things you can physically do with it (sign it over, hide it, jump with it unfiled, hand over the ledger, or put it on the scale for another run). It reads 12.4. PR #1368 proposes a moon tow instead. That is looked at again only when Book 4 is built, and only after one grey tow (radius 200) has been flown.

**Why.** The ending should be the biggest thing you ever let go of. The five choices are written, agree with the weights and need nothing new.

**Check.** Nobody asks what happened. They tell you what they did with it.

**Now.** Not built — the five choices exist as data in `src/data/narrative.js`.

**Picture.** No

### STORY-10 What happens in Books 4 to 7?

**Decision.** **4**: a trader breaks up a train, a patrol weighs it and a free crew builds with it, and all three loads carry the same stamp. **5**: steal Callum's chip while a lawful cutter keeps pace with your heavy ship. **6**: your claim makes you taxable; tow the settlement pod back to the people who sent it. **7**: a blockade, a siege or a quiet run for the evidence, your pick, all ending at Stowage 44. Each one changes a berth, a law or a price.

**Why.** Each book makes the wrong weight bigger and nearer.

**Check.** Skip every optional line. Each book still ends on something you moved.

**Now.** Not built — outlined only, after Books 0 to 3; no row yet.

**Picture.** No

### STORY-05 How many people matter?

**Decision.** Kessler runs the scale and shaves it. Wex files things. Mira takes the job Kessler dropped. Maren Vell buys what should not exist. Hale is the law, politely. KAEL held your berth before you. Sable Vohn is the hunter, and she ropes *you*. Each wants one thing, has one line you would repeat, and changes one job, price or berth. Everyone else is a voice at a counter.

**Why.** Seven people you remember.

**Check.** Take a name away. If no action changes, cut the line.

**Now.** Partly — `src/data/cast/`. Rows CONTENT-FIXER-NAME-MAREN and SIM-SABLE-ROPES-BACK open.

**Picture.** No

### STORY-06 How is it told?

**Decision.** In this order: what weighs wrong, who comes for you, what is painted on the wall, one person at a dock, the radio. At most three short lines at once. A beat hands you a thing, never a paragraph. The Codex stays as a reference and is never needed.

**Why.** Play is the only text everyone reads.

**Check.** Finish Book 1 having read nothing. You can still say what is wrong with Scale 4.

**Now.** Partly — too much is still in pages. Row CONTENT-BRIEFS-IN-VERBS open.

**Picture.** No

### STORY-07 Which powers can like or hate me?

**Decision.** Five standings: Concord (the law), Meridian (money), Drift (workers), Crimson (pirates), Quiet (concealment). −1,000 to 1,000, hostile at −150. The 14 stored identities stay. The rest are local people with no meter. "The Reach" is the place, never a faction. The Vael are human.

**Why.** You can hold five grudges in your head.

**Check.** The same parcel gets a different price, hiding place or pursuit after one witnessed choice.

**Now.** Partly — 14 factions are live, `src/data/factions/`.

**Picture.** No

### STORY-08 How do the two doors belong together?

**Decision.** The Pit was the debt prison. Kiln rents its halls for an illegal salvage gig, and holds your bail as a deposit. The crowd's rails were the guards' walkway. Nobody explains it; it is painted on a Foundry wall. No money or power crosses between doors. One poster in Helios carries your best sentence.

**Why.** One world, two moods, no homework.

**Check.** Someone who knows both says "oh, *that's* what this place was".

**Now.** Partly — `docs/systems/story.md`. The painted wall and the poster have no row yet.

**Picture.** No

### STORY-09 Who is the villain?

**Decision.** Nobody you meet. You see the Administrator four ways: a gate closing, a cutter keeping pace, a fee already charged, and a file that is missing. One printed line, once: "Good work. Keep it clean."

**Why.** A form is scarier than a face.

**Check.** Nobody asks for a villain cutscene.

**Now.** Partly — no villain scene exists, `src/data/narrative.js`. The four appearances are not all placed; no row yet.

**Picture.** No
