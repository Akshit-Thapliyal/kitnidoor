# Stage 11: from messy GPS to roads

Open `/dehradun/ride` and press "Try a simulated ride". The orange dots are what a phone measures. The solid line is what our code makes of it.

## The problem

A phone is wrong by 5 to 15 m, and more between houses. So the nearest road is often the wrong one: the service road beside the highway, or a side street at a crossing. Measured: with a typical phone, "take the nearest road" gets **66 %** of the metres wrong.

## The idea: look at the whole ride

One fix proves nothing. But a chain of fixes does, because you can only drive along roads. This is a **hidden Markov model** (method of Newson and Krumm, 2009):

1. Each fix has up to 12 **candidates**: roads nearby, in each direction that is allowed.
2. A candidate is good if it is **close** to the fix. Errors follow a bell curve, so twice as far is four times as bad.
3. A step between two candidates is good if the **way by road is about as long as the straight line**. Jumping to a parallel street would need a detour.
4. The **Viterbi algorithm** finds the best chain. It remembers only the best way to reach each candidate, so the work grows with the number of fixes and not with the number of possible chains.

## What we added

- **Errors drift.** Two fixes a second apart have the same error, so the second is not new evidence. A fix counts in full only after 60 s. For poor phones this halved the mistakes (4.6 % to 2.3 % on the rides used for tuning).
- **Impossible jumps** (more than 137 km/h) are thrown away.
- **After 4 minutes of silence** a new piece starts. We do not guess what happened in between.
- **Time by road:** between two fixes the speed is taken as even. This gives real speeds for each road, which stage 14 uses.

## How good is it?

`npm run rides:measure`, 40 simulated rides. The settings were chosen on other rides.

| Fix every | Phone error | Wrong metres | Nearest road |
|---|---|---|---|
| 1 s | 8 m | 1.3 % | 81.3 % |
| 5 s | 8 m | 2.8 % | 65.6 % |
| 30 s | 8 m | 3.6 % | 63.7 % |
| 60 s | 8 m | 4.4 % | 74.5 % |
| 5 s | 4 m | 0.6 % | 37.2 % |
| 5 s | 15 m | 5.3 % | 96.7 % |
| 5 s | 25 m | 12.4 % | 125.5 % |

More than 100 % is possible, because wrong roads count as well as missed ones. One ride takes about 10 ms.

**Simulated** means: we know which roads were driven, and we made up the errors. Real errors can be worse, for example under bridges. The number to trust will come from real rides.

## Privacy

- Matching runs **on the phone**. Raw GPS never leaves it.
- Only places on public roads are sent, and only after you have seen them and pressed "Share".
- The database has no name, account, phone or address. The secret to delete a ride stays on your phone, and the server keeps only its hash.
- The server matches the ride **again**. Never trust what a client sends: somebody could send a line through houses, or 100 invented rides. So there are limits for speed, length, age and number per hour.

## What can break

- A road that OpenStreetMap does not have cannot be found.
- Two roads above each other (a flyover) look the same from above.
- A browser stops recording when the screen goes off. The Android app could go on, but does not record city rides yet.
- One person can still send believable false rides. So a route needs several rides that agree (stage 12).

## A bug worth telling

A ride at six times the speed was accepted. Matching had thrown away the impossible jumps, and the rest looked fine. So the server now judges the ride **as it was sent**, before cleaning it. A test found it.

## Interview questions, with answers

**Why not simply the nearest road?** 66 % wrong. Single fixes know nothing about how roads are connected.

**What is hidden in a hidden Markov model?** The road that was really driven. We only see the fixes, and look for the chain of roads that explains them best.

**What does Viterbi save?** With 12 candidates and 400 fixes there are 12^400 chains. Viterbi needs 400 × 12 × 12 steps, because the best chain to a candidate always contains the best chain to the one before.

**How do you know it works, without real rides?** On simulated ones the truth is known. I tuned on some rides and measured on others. I say clearly that real rides are still missing.
