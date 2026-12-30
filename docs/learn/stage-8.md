# Stage 8: how it works

The results are in [load-test.md](../load-test.md), [security.md](../security.md) and [decisions.md](../decisions.md).

## Three limits, three lessons

**1. A limit can be wrong in both directions.** 300 requests a minute looked careful. It refused the sixteenth person on a school's Wi-Fi. The right question is not "what is a normal number?" but "who shares an address, and what is worth attacking?". So pages are generous, and logging in is strict.

**2. "Who is asking?" is hard behind proxies.** A request passes Cloudflare, then Render, then us. Each writes the address it saw into the header `X-Forwarded-For`:

```
what the visitor claims,  the visitor (seen by Cloudflare),  Cloudflare (seen by Render)
```

We read from the right and skip machines that we trust. The first other address is the visitor. Reading from the left would let anyone claim to be anyone. Not trusting Cloudflare made Cloudflare the visitor.

**3. Check on the live site.** All local tests were green while the login limit did nothing.

## Load test

`npm run load` measures from the moment a phone sends a position until a rider's connection receives it. We look at the 95th percentile and not only the average, because an average hides the few who wait long.

An early run failed: some viewers could not connect. It was tempting to blame the app. In fact the operating system refuses a thousand new connections in the same instant. The test now connects in groups of 50.

## Accessibility

`e2e/accessibility.spec.ts` opens every kind of page in both themes and lets a program look for faults. We made the grey text too light on purpose to prove that the test notices. A program finds perhaps a third of all faults. It cannot say whether a page makes sense when read aloud.

## Interview questions

**What fails first at 10 times the load, and what would you change?** On a laptop nothing did. On the free server it would be the processor: every position makes the server work out the state of the route and write it to each viewer. First step: send at most one message per second for each route. Next: a larger server. Last: several servers with `LISTEN` and `NOTIFY`, because that is the first step that makes the code harder.
