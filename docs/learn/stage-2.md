# Stage 2: how it works

## Accounts

- Passwords are hashed with scrypt, which is slow and needs 32 MB per guess. That makes stolen hashes expensive to crack.
- Logging in creates a random token. The browser keeps it in a cookie that scripts cannot read. The database keeps only its hash.
- A wrong password and an unknown email give the same answer and take similar time, so nobody can test which emails have accounts by logging in. Sign-up does reveal it, because it must say the email is taken.

## One workspace cannot see another

There are four layers, and each would catch a mistake in another:

1. Every endpoint under `/api/orgs/:slug` must declare its roles. The server refuses to start if one does not.
2. A guard finds the caller's membership. No membership gives 404.
3. Database functions need an `orgId`, so forgetting it is a type error.
4. A test lists every workspace endpoint from the running server and attacks each one. A new endpoint without a test line fails the build.

School workspaces are always private. The database has its own rule for this, so even a wrong query cannot break it.

## Links that work once

Invite and reset links hold a random token after the `#`. Browsers do not send that part to servers, so it stays out of logs. Using a link is one `UPDATE` that succeeds only if the link is unused, so two people cannot both use it.

**The trap in password resets.** An owner may reset a member's password. If that person also belongs to another workspace, the owner could use the link to get in there. So the server refuses, both when the link is made and when it is used.

## Choices

| Choice | Instead of | Why |
|---|---|---|
| Sessions in the database | JWT | Removing a member works at once. A JWT stays valid until it expires |
| Node's own scrypt | bcrypt or argon2 package | No extra dependency or native build |
| Roles checked on each request | Role stored in the session | A role change works at once |
| Reset link made by the owner | Reset by email | Sending email reliably needs a paid service or a domain |

## Bugs found while building

- The development proxy changed the site address, so our own security check blocked the sign-up form. The check was right and the proxy was fixed.
- Database errors contain the values of the query, such as emails. The log now keeps only the safe parts.

## What can break

- Emails are not verified, so someone can sign up with an address that is not theirs.
- Rate limits count in the server's memory. They reset on restart and would not be shared by two servers.
- Rate limits depend on the host telling us the visitor's real address. Check this after deployment.

## Interview questions

**Sessions or JWT, and why?** Sessions, because we must end access immediately, for example when a driver leaves a school. The cost is one database read per request, which is small here.

**How is one tenant's data kept from another?** The four layers above.

**Why 404 and not 403?** 403 says "this exists, but not for you". That would let someone find out which schools use the app. Inside your own workspace, 403 is fine because you already know it exists.
