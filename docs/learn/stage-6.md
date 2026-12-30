# Stage 6: how it works

## Noticing problems

Every 15 seconds the server looks at each running trip (`services/watch.ts`). Four rules decide what is wrong (`packages/eta/src/incidents.ts`):

| Problem | Starts | Ends |
|---|---|---|
| Silent | No GPS point for 2 minutes | A point less than 1 minute old |
| Off route | More than 100 m from the road for 1 minute | Back on the road |
| Stalled | Less than 50 m of progress in 4 minutes | It has moved on |
| Late | 5 minutes behind the timetable | Less than 3 minutes behind |

**The start and the end have different limits.** With one limit, a bus that is 4:59, then 5:01, then 4:59 late would open and close a problem all the time.

A rule can also answer "I don't know". If the last point is old, nobody can say whether the bus still stands. Then an open problem stays open, and no new one starts. Only `silent` judges old data.

At the first and last stop a bus may wait as long as it likes.

The rules are pure functions. Tests replay a drive of some minutes in a few milliseconds.

## "Leave by"

Stage 5 measured by how much buses are early. `leaveS` is the moment that only 10% of the buses beat. Subtract the walk, and that is when to leave. On learned routes 89.5% of the buses in the test were caught this way, so the app says "about 9 in 10". On new routes it was 88.5%, so there it only says "an estimate".

With an old position the advice is hidden. A wrong time is worse than none here, because someone would walk for it.

## A message to a closed page

1. The browser asks its own push service (Google, Mozilla, Apple or Microsoft) for a secret address and makes a key pair.
2. The page gives the address and the public key to our server.
3. When it is time, the server encrypts the message with that key and posts it to the address. The push service cannot read it.
4. The browser wakes up `sw.js`, a small script that shows the notification.

It is free and needs no account with anyone. The server proves who it is with its own key pair, which it makes once and keeps in the database.

## Not too many messages

- The table `push_sent` has the key (alert, trip, kind). The server **first** writes the row and **then** sends. A second attempt cannot write the row, so it cannot send.
- If the server stops between the two, that message is lost. The other order would sometimes send twice. A lost message is the smaller problem, because the page still shows the time.
- After "time to leave", other buses of that route are quiet for 3 hours. Otherwise a campus shuttle would send all day.
- An alert ends after 30 days, or at once when the browser takes its permission back.

## Security and privacy

- **The server calls an address that a stranger gives it.** Without a check, someone could give `http://169.254.169.254/` and use our server to look inside a hosting company's network (SSRF). So only HTTPS addresses of the four known push services are accepted.
- **Anyone nearby can read a lock screen.** Messages of private workspaces never contain the route or the stop.
- **Access can be taken away.** It is checked again before every message to a private workspace, not only when the alert is made.

## Choices

| Choice | Instead of | Why |
|---|---|---|
| Browser push | SMS or WhatsApp | Those cost money and need phone numbers |
| The `web-push` library | Our own encryption | Mistakes in cryptography are easy to make and hard to see |
| Key pair in the database | An environment variable | It works after deployment without a step for the owner. The risk: who can read the database can also read the key. With it alone, nobody can send anything. They also need the addresses, which are in the same database either way |
| A check every 15 seconds | A check at every GPS point | A silent bus sends no points, so a timer is needed anyway. One way is simpler than two |

## What can break

- **The server sleeps.** On the free plan it stops after 15 minutes without visitors. During a trip the driver's phone keeps it awake.
- **iPhone.** Push works only after the page is added to the Home Screen. The app explains this.
- **A phone in battery saver** can show a message late. After 5 minutes the push service throws it away.
- **Two servers** would both run the checks. Messages are still sent once, because of the key in the table.

## Interview questions

**How did you choose the thresholds?** By what a dispatcher can act on, and by what GPS can show. A parked phone drifts by some metres, so 50 m is progress and 10 m is not. Four minutes is longer than a normal traffic light. They come from reasoning, not from data, and should be tuned with real trips.

**How do you stop repeated alerts?** A unique key in the database, written before sending. Not a check in memory: a restart would forget it.
