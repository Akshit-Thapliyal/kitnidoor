# The five biggest decisions

Each one with what it costs, and what would make us change it.

## 1. One server, with live state in its memory

A position goes from the API to the riders' WebSockets inside one process. **Instead of** Redis or a message broker.
**Why:** nothing to pay for or operate, and 0.3 seconds from phone to screen.
**Price:** a second server would not hear of changes on the first, and a restart disconnects everyone for a few seconds.
**Change it when** one server cannot hold all viewers. PostgreSQL's `LISTEN` and `NOTIFY` would be the first step.

## 2. Medians of past trips

**Instead of** a neural network or a service such as Google's.
**Why:** a new route has 20 trips and not 20,000. Every number can be explained. The error is half that of average speed.
**Price:** it knows nothing of rain, festivals or a closed road until the bus is in it.
**Change it when** there are thousands of trips per route, and only if it wins on the same test days.

## 3. PostgreSQL inside Node for development

PGlite, with PostGIS. **Instead of** Docker.
**Why:** `npm install` is the whole setup, and every test run gets its own real database.
**Price:** it is not quite the same program as in production. So CI runs all tests against a real PostGIS server too.

## 4. A web app with a thin Android shell

Only the location service is native. **Instead of** a separate Android app, or React Native.
**Why:** riders and parents install nothing, and there is one set of screens.
**Price:** drivers must install an APK by hand, and phone makers' battery savers can still stop it.

## 5. Private unless stated otherwise

Every workspace endpoint must declare who may use it, or the server does not start. Another school's record answers "not found" and never "forbidden".
**Instead of** checking inside each function.
**Why:** a forgotten check must fail loudly in development and not quietly in a school.
**Price:** some ceremony for each new endpoint, and a table of calls that the isolation test needs.
