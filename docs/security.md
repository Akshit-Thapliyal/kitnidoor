# Security check

Done on 31 December 2026 against section 9 of [SPEC.md](../SPEC.md). "Live" means checked on kitnidoor.onrender.com, "test" means that an automated test covers it.

| Point | Result | How |
|---|---|---|
| Passwords and sessions | scrypt with a salt, sessions stored as hashes | test |
| Requests from other sites | refused, also for WebSockets | live, test |
| Another workspace's records | "not found", over every workspace endpoint | test |
| Guessing passwords | 10 tries a minute for each visitor, also with a faked address | live, test |
| Calling addresses given by strangers | only four push services over HTTPS | test |
| Security headers | content policy, HTTPS only, no framing | live |
| Private pages in search engines | asked to leave out | live, test |
| Secrets in the code or its history | none found by a text search | by hand |
| Known faults in dependencies | none (`npm audit`, production packages) | by hand |
| Driver location | only during a trip, deleted after 14 days | test |

## Found and fixed during this check

- **The login limit did nothing on the live site.** Render puts Cloudflare in front of the server. We trusted Render's machines but not Cloudflare's, so each Cloudflare machine counted as a visitor, and those change with every request. No local test could show it. There is one now that sends requests as they arrive on Render.
- **Private pages were not hidden from search engines**, although the spec asks for it.
- **A limit that was too low is also a fault:** the sixteenth visitor behind one school's address was refused.

## Different from the first plan

- **The Android token is not in the system keystore.** The location plugin keeps its own readable copy, because it must go on sending after Android has stopped the app. A second, encrypted copy would only look safer. What protects the token: other apps cannot read private storage, backups leave it out, it can only drive in one workspace, and an owner can cancel it at once. Someone with a rooted phone in their hand can read it.

## Not done

- No outside person has tested it.
- No review against India's data protection law. A real school pilot needs one first.
- Styles may be written inside pages (`unsafe-inline` for styles), because the map library needs it. Scripts may not.
- The database has not been restored from a backup. Neon's free plan can go back a few hours, and trying it needs the owner's account.
