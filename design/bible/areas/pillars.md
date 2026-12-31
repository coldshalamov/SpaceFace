# Pillars: what the game is

These are working answers. A number may describe today's build or an experiment someone thought worth trying. [The owner's latest direction](../../overhaul/00_RULINGS.md#current-direction--31-december-2026) explains the feeling behind them.

### PIL-01 What is the game in one line?

**Decision.** You fly a prison tug that can turn the thing trying to kill you into a tool.

**Why.** The wrecking ball makes that promise visible. It leaves room to discover other uses.

**Check.** A stranger reads the line, sees three seconds of play and can say what the player does.

**Now.** The [haul](rope-and-haul.md) can catch, carry and release wrecks. The owner's first swing is still the open question.

**Picture.** Yes: P10

### PIL-02 What feels good?

**Decision.** Feel the weight, get greedy, pick the instant to let go. Or spot a trick. The most interesting thing a pilot can say after a miss might be “Wait, could I do that on purpose?”

**Why.** A new idea for the next attempt can be as satisfying as a perfect hit.

**Check.** Give the pilot the same approach again. What do they try differently, and why?

**Now.** The Rope, launch, telekinesis and haul give us a comparison. Try the same pack with [a different load](weapons.md#wpn-12-what-are-hazard-totems).

**Picture.** No

### PIL-03 What does the player choose, over and over?

**Decision.** “One more or let go?” carries from a swing to Kiln's bet to walking away with your winnings. “What else could I do with this?” can change the whole approach. A shield on a short line lets you fly into fire. Leave it behind and you might cover somebody else's escape.

**Why.** The room and the player's plan can supply variety even when the enemies are familiar.

**Check.** Ask what the pilot was trying to do before explaining what we had in mind.

**Now.** Partly — run and bet choices exist in older forms, `src/systems/survivalRun.js`. See RUN-07 and RUN-08.

**Picture.** No

### PIL-04 What is the tone?

**Decision.** A gig in a scrapyard at three in the morning. The danger is real and the people are cross about it. In the Pit nobody dies: beaten pilots are towed off and come back. Losing gets a sentence and a joke, never pity. Adventure can hurt people, and stops joking when it does.

**Why.** Comedy makes a loss worth telling somebody about.

**Check.** Read a full run's text aloud. No line begs, cheers or mourns.

**Now.** Partly — Kiln's lines and the round names are live. The charge sheet is not (RUN-13).

**Picture.** No

### PIL-05 Which game ships first?

**Decision.** Swarm gets the first play decision. Adventure shares the tools and keeps its own work on jobs, ownership and persistence. The owner has parked selling.

**Why.** Swarm lets us try the same fight again quickly. Adventure reveals what happens when the object involved was somebody's property.

**Check.** What carries across the two modes, and where should a different stake change the pilot's choice?

**Now.** The [build map](../../../build_map.md#work-in-progress) describes the current split.

**Picture.** No

### PIL-06 How do we know the swing is fun?

**Decision.** Let the owner fly an ordinary build through the first three rounds and decide whether the swing deserves the rest of the game. Then let five fresh pilots play unaided, including one on a pad. The sample is for finding problems. A handful of restarts cannot tell us how many players will love the game.

**Why.** A pilot can restart to escape a bug, keep playing out of politeness or stop after one superb run. Watch the choice that led there.

**Check.** Ask what they were trying to do before a miss. Could they point to the contact that spoiled it, recover control and try a different approach? What would they do with one more turn? Look for an unprompted experiment, a deliberate risk, a reason to come back or a specific reason to quit. Treat even one lost input, unavoidable spawn death or unreadable attack as worth fixing. Keep a useful surprise even when it takes longer.

**Now.** DIRECT-OWNER-FLIES-THE-HAUL and DIRECT-FIRST-STRANGERS own the play decisions. Until people play, the answer is open.

**Picture.** No

### PIL-07 What if the swing is dull?

**Decision.** Find the instant that failed. For weight, try a change to the recovery or visible line. For greed, ask what an extra catch buys and what it risks. For release, follow the real contact and the path of what comes out. Try the relevant alternative from [the fight sheet](../../../plans/first-hour/briefs/dir.hit-game.md) on the same approach.

**Why.** A guaranteed catch can hide a hard-to-read collision while making the swing less satisfying. Changing pickup and impact together makes that easy to miss.

**Check.** Let the owner play the revision. If another tool makes for a better fight, show the difference and decide what deserves to lead. A calendar date never chooses the mechanic.

**Now.** DIRECT-OWNER-FLIES-THE-HAUL owns the decision.

**Picture.** No

### PIL-08 Which decisions are worth reopening?

**Decision.** Look for the assumption that costs the player the most. Keep the purpose in view. The owner wants independent aim and reliable guns. The exact burst angle, the list of things that stick and the way we represent a crowd are design and engineering choices.

**Why.** This entry once rejected any lasting power between runs. The owner later chose [small permanent upgrades](between-runs.md#meta-01-what-do-i-keep). An old rejection can outlive its reason.

**Check.** What would we try if the current solution didn't exist? Compare the strongest alternative, including taking something away, where the player would feel the difference.

**Now.** [Owner direction](../../overhaul/00_RULINGS.md), [controls](controls.md) and [guns](weapons.md) give context for those choices.

**Picture.** No

### PIL-09 What wins when two good things fight?

**Decision.** Start with what the pilot meant to do. If help makes a good attempt easier to execute, try it. If it makes two different attempts come out the same, ask what skill the player has left to learn.

**Why.** A wide fire trail can forgive poor aim while leaving the pilot in charge of where it goes.

**Check.** Try an early release, a late release and a deliberate miss. Could the pilot predict which side of the pack is now safe?

**Now.** [The haul burst](rope-and-haul.md#rope-14-when-does-it-burst) already helps with both timing and direction. How much help feels right is open.

**Picture.** No

### PIL-10 How long does it take?

**Decision.** Ten rounds: 10 to 12 minutes, a whole snack with its own ending. Thirty: 25 to 30 (start). Never asked for up front, because the doors at 10 and 20 make it three short decisions. A bad first run is about three minutes. An Adventure evening is one job and one surprise in 25 minutes.

**Why.** People have a gap, not an evening.

**Check.** Three people's play logs. Never stretch a run to hit a number.

**Now.** Partly — the course is live, `src/data/swarmCourse.js`. Lengths with a haul are unknown.

**Picture.** No

### PIL-11 Rope games already exist. Why this one?

**Decision.** Show a move a pilot would want to try. A rolling heap of the ships that came to kill you is a strong first candidate.

**Why.** Seeing where the wrecks came from makes the payoff personal.

**Check.** After three seconds, what trick would a stranger like to try?

**Now.** Parked with selling. DIRECT-STORE-PAGE and DIRECT-CLIP-A-WEEK stay out of ordinary work.

**Picture.** Yes: P10
