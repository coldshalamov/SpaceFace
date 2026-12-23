# Pillars: what the game is

Numbers marked (start) are first guesses. Play may change them. Unmarked numbers are settled or live.

### PIL-01 What is the game in one line?

**Decision.** You swing dead ships on your Rope until you dare to let go. Everywhere a buyer looks, the line is "Every wreck sticks to your wrecking ball."

**Why.** It says what you do, why it grows and what goes wrong.

**Check.** A stranger reads the line, sees three seconds of play and can say what the player does.

**Now.** Partly — the line is settled in `plans/first-hour/briefs/dir.hit-game.md` section 11. The haul it describes is not built.

**Picture.** Yes: P10

### PIL-02 Which feelings does every change serve?

**Decision.** Weight: the thing on the line is heavy. Greed: one more, or let go. Release: what follows is big and clearly your doing. After release comes a moment of relief. A job names the one it serves. If it serves none, it waits.

**Why.** These are the reasons to press Again. Everything else is dressing.

**Check.** Remove the words, voices and sparks. The choice must still be there.

**Now.** Partly — the Rope, launch and telekinesis are live, `docs/systems/massline.md`. The haul that carries greed is not (SIM-HAUL-STICK).

**Picture.** No

### PIL-03 What does the player choose, over and over?

**Decision.** One question at three sizes: grow the haul or throw it (seconds), take Kiln's bet or not (a round), walk out or stay (a run). New systems must sharpen one of those three or change what a throw does.

**Why.** One question asked three ways is a game. Thirty questions is a list.

**Check.** Ask a player what they were deciding in the last minute. They name one of the three.

**Now.** Partly — run and bet choices exist in older forms, `src/systems/survivalRun.js`. See RUN-07 and RUN-08.

**Picture.** No

### PIL-04 What is the tone?

**Decision.** A gig in a scrapyard at three in the morning. The danger is real and the people are cross about it. In the Pit nobody dies: beaten pilots are towed off and come back. Losing gets a sentence and a joke, never pity. Adventure can hurt people, and stops joking when it does.

**Why.** Comedy makes a loss worth telling somebody about.

**Check.** Read a full run's text aloud. No line begs, cheers or mourns.

**Now.** Partly — Kiln's lines and the round names are live. The charge sheet is not (RUN-13).

**Picture.** No

### PIL-05 Which game ships first?

**Decision.** Swarm alone, as a finished 1.0. Adventure keeps opening, saving and getting crash fixes, but gets no new content until five strangers have started a second run unasked. Its first shift is the milestone after the sale.

**Why.** One finished small game sells the next one.

**Check.** No priority 60 to 89 job is started while a job under 40 is free.

**Now.** Partly — `plans/first-hour/fh2-jobs.json` priorities already follow this order.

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

### PIL-08 What do we never do?

**Decision.** No heat or reload on guns. No steering the ship with the mouse. No tool locked behind a card. No attack queue for enemies. No power bought between runs. No camera shake. No quality changes during play. No scripted win. No glowing rings except the one selection marker. No steam pipes, brass, runes or torches.

**Why.** Each was tried or proposed, and each breaks one of the three feelings or an owner ruling.

**Check.** A new job that needs one of these is sent back.

**Now.** Partly — `AGENTS.md` and the rulings hold most of it. Shake and a quality option still exist, see CAM-08 and PERF-07.

**Picture.** No

### PIL-09 What wins when two good things fight?

**Decision.** In this order: your hands answer at once; weight is honest; one more or let go; you can read it in a glance; it is funny because everyone in it is serious. Spectacle comes last. It is the reward for the other five.

**Why.** Most arguments between builders are this argument.

**Check.** A brief that adds a feature says which it serves and which it risks.

**Now.** Partly — a rule for reviews from now on, beside the one in `AGENTS.md`.

**Picture.** No

### PIL-10 How long does it take?

**Decision.** Ten rounds: 10 to 12 minutes, a whole snack with its own ending. Thirty: 25 to 30 (start). Never asked for up front, because the doors at 10 and 20 make it three short decisions. A bad first run is about three minutes. An Adventure evening is one job and one surprise in 25 minutes.

**Why.** People have a gap, not an evening.

**Check.** Three people's play logs. Never stretch a run to hit a number.

**Now.** Partly — the course is live, `src/data/swarmCourse.js`. Lengths with a haul are unknown.

**Picture.** No

### PIL-11 Rope games already exist. Why this one?

**Decision.** We sell the ball and the people in it, never "rope physics". *Physics*, *tether*, *roguelite* and *momentum* stay out of the first line of every page, clip and post. They are fine as store tags.

**Why.** A rope game has shipped and sold little. A rolling heap of the people who tried to kill you has not been seen.

**Check.** Read the capsule, the first line and the first three seconds. All three are the ball.

**Now.** Parked with selling. DIRECT-STORE-PAGE and DIRECT-CLIP-A-WEEK stay out of ordinary work.

**Picture.** Yes: P10
