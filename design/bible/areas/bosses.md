# Bosses

### BOSS-01 Which boss is where?

**Decision.** Foundry: 5 Iron Maw, 10 Corsair Wing, 15 Foreman, 20 Yardmaster, 25 Anvil, 30 Forge Regent. Lagrange and Cryo change round 5 only, to Tidal Engine and Manifold Warden, and share the rest. The other bosses wait for Overtime and Adventure.

**Why.** Six famous fights beat nineteen forgettable ones.

**Check.** After a run, name all six from memory.

**Now.** Partly — the six are live in `src/data/swarmCourse.js`. The round-5 swaps are rows CONTENT-TIDAL-ENGINE-FIGHT and CONTENT-WARDEN-FIGHT.

**Picture.** Yes: P9

### BOSS-02 What rules hold for every boss?

**Decision.** You find it at work, not posing. Its name is up two seconds while you fly. The gate stays shut but the room feeds you. A blow that can end you is locked for 90 ticks first. It has one body part you can take, and it asks for the ball: no haul ends more than a third of it. You can still win with guns. It dies once, slowly, and leaves its own pieces.

**Why.** Each boss is a joke about the Rope, told once and well.

**Check.** Muted, with the name hidden, a viewer can say what the boss wants.

**Now.** Partly — landed: pieces of the Anvil (aad075e049) and hull parts (57135f9389). Rows PLAY-BOSS-FRAME, PLAY-BOSS-ENTRANCE, SIM-BOSS-SEAMS and CONTENT-BOSS-SPOILS-FIGHT open. Four bosses still wear borrowed hulls: rows FX-BOSS-HULL-FOREMAN, -YARDMASTER, -ANVIL and -REGENT, all before sale.

**Picture.** Yes: P9

### BOSS-03 Iron Maw: what is the joke?

**Decision.** It eats. Feed it until it chokes. Three stages at health 68 %, 30 % and 0. A stage ends when a mouthful of 3, 3, then 5 aboard goes into the open mouth. In the second stage it breathes in: 120 ticks of warning, then 150 ticks of pull in a cone 300 long and about 60 degrees wide. It draws anything with a core of 120 or less, and the pilot at a quarter strength, so full thrust always gets out. Let go then. It swallows for 21 ticks, jams for 180, and grows: radius 28 to 56, mass 420 to 1,200, health 680. Guns do half and stop at the stage line. Extra never carries over. The last meal is given free, on a plate. Every 360 ticks, if fewer than three light ships (24 or less) are alive, enough Wasps come to make three, so you can never run dry.

**Why.** "It ate them, so I fed it more." The best sentence in the game.

**Check.** A new pilot who never feeds it is still taught by the second inhale.

**Now.** Partly — a Maw that eats is live at one size (`src/data/encounters/capital-boss/iron-maw.js`). Rows SIM-MAW-THIRDS, SIM-MAW-MOUTHFUL, SIM-MAW-INHALE, SIM-MAW-BIG and SIM-MAW-SUPPLY open.

**Picture.** Yes: P9

### BOSS-04 Corsair Wing: what is the joke?

**Decision.** A full set. Five aces, 36 each, in five colours. One loose at a time at least 90 ticks apart. Each broken ace takes a seat on your ball, pushing off the newest ordinary ship if you are full. All five on one ball stamps "Full set." and lights the runway. Losing one does not lose the fight.

**Why.** A collection with no menu.

**Check.** All five paint jobs are on the ball in the closing picture.

**Now.** Partly — five aces live with phases. Rows SIM-WING-PHASES and SIM-WING-LAST-ACE open.

**Picture.** Yes: P9

### BOSS-05 Mirrorjaw Foreman: what is the joke?

**Decision.** He does it back to you. After 60 ticks of warning his amber cable takes a loose wreck within 300, or one of his own Wasps within 200, never what is on your Rope. He swings it 110 out at 160 WU/s and it grows. He lets go at 3, 5 then 8 aboard by stage, or after 8 s. A painted lane, 300 long and as wide as his haul, follows you for 36 ticks, stands still for 90, then the haul leaves down it at 300 WU/s. It costs you 6 hull a wreck, 30 at most. Catch his ball whole with F and he hangs open for 180 ticks at half as much damage again. He drops his winch: your line winds twice as fast (start), and it is not a mirror copy.

**Why.** Someone who loves what you love. It should feel like a compliment.

**Check.** Players say "he is doing my thing".

**Now.** Partly — today he copies the last gun that hit him (`src/data/swarmBossTricks.js`). Rows SIM-FOREMAN-MIRROR and CONTENT-BOSS-THE-OTHER-ROPE open.

**Picture.** Yes: P9

### BOSS-06 Yardmaster, Anvil, Forge Regent?

**Decision.** Yardmaster runs the freight lane: he turns it round, late, with every lamp first; throw at his cab from traffic, take the Hook. The Anvil cannot be moved: swing round its foot and use its own swing against it; it dies in five huge ropeable pieces; take Dead Weight. The Regent wears the furnace: it shuts gates and heats floors; feed the crown; take the Furnace Lance.

**Why.** Traffic, weight, heat: the room's three laws, given a face.

**Check.** Each needs the ball for something different.

**Now.** Partly — all three are live with their pieces. Row CONTENT-BOSS-SPOILS-FIGHT open.

**Picture.** Yes: P9

### BOSS-07 What does a boss leave?

**Decision.** One physical spoil that sits in the wreck and works for one round, plus one legendary offer in the breath, plus two seats on the ball (ROPE-15). The Maw leaves its jaw: rope it, it bites.

**Why.** You should be able to swing the boss.

**Check.** Round 6 opens with something new on the line.

**Now.** Partly — a throwable piece of the Maw is live (`src/data/swarmMawOffcut.js`). Rows CONTENT-BOSS-SPOILS-FIGHT and CONTENT-BOSS-SPOILS-FIGHT-JAW open.

**Picture.** Yes: P9

### BOSS-08 How long is a boss fight?

**Decision.** 60 to 90 s for someone who gets it, two minutes for someone learning (start). If nobody has hurt it for 20 s, it comes closer and the room feeds you twice as fast. It never grows more health to last longer.

**Why.** Long enough for three throws. A fourth is a chore.

**Check.** A boss never feels finished before it is.

**Now.** Partly — boss tuning is in `src/data/encounters/capital-boss/`. No person has timed this design.

**Picture.** No

### BOSS-09 What of the other bosses?

**Decision.** Tidal Engine sits over the core and swaps push for pull. Manifold Warden hides inside plates only a heavy hit can spin. After round 30 each boss slot first takes one you have not met. Adventure's capital fights follow the same rules at their own place. No new boss before sale.

**Why.** Nineteen capital encounters are stock. The six are the game.

**Check.** Overtime's first boss is a surprise.

**Now.** Partly — `src/data/encounters/capital-boss.js` holds the stock. The unseen-first order is not built.

**Picture.** Yes: P9
