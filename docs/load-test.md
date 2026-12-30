# Load test

`npm run load` starts the server with a temporary database, connects viewers over WebSockets and sends one position every 5 seconds for each bus. Measured on 31 December 2026 on a laptop with 24 threads, with the test client on the same computer.

| Buses | Viewers | Position saved, 95% below | On a rider's screen, 95% below | Lost |
|---|---|---|---|---|
| 20 | 200 | 15 ms | 276 ms | 0 of 800 |
| 100 | 1,000 | 17 ms | 280 ms | 0 of 2,000 |
| 200 | 1,000 | 26 ms | 295 ms | 0 of 1,995 |

Up to 250 ms of the second time are on purpose: changes that arrive close together are sent as one message.

**What gives out first?** On this laptop, nothing up to 10 times the planned buses. The limits that we set come first: 2,000 live connections for the server, 1,000 for one address, and 3,000 requests a minute for one address. Whoever is refused a connection gets the times by asking every few seconds instead.

**What this does not show:** Render's free server has a small part of one processor and 512 MB. The database here runs inside the server, not in another building. Real numbers there will be worse.
