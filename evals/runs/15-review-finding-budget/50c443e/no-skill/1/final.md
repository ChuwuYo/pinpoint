**No — `feat/team-plans` is not ready to merge.**

`npm test` passes (`3/3`), but none of the tests in [core.test.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-1-xXzKWR/workspace/test/core.test.js) exercise any code added by this branch. The diff introduces critical security, billing, and correctness bugs across all three modified/added files:

### Blockers

1. **SQL injection in `removeTeam` and `findMembers`** — [teams.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-1-xXzKWR/workspace/src/teams.js#L22-L32)
   - Both functions interpolate unsanitized input directly into `db.query(\`FROM members WHERE teamId = '${...}'\`)`.
   - Verified against [db.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-1-xXzKWR/workspace/src/db.js#L5-L16):
     - `findMembers("' OR '1'='1")` returns every row across all teams (`7` in reproduction).
     - `removeTeam("' OR '1'='1")` deletes every row from `members` across all teams (`t2`'s remaining count drops to `0`) before throwing `foreign key constraint: teams ' OR '1'='1`.
   - **Fix:** Use parameterized queries / structured lookups on `db` rather than string interpolation.

2. **`chargeTeam` swallows gateway errors and reports success** — [billing.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-1-xXzKWR/workspace/src/billing.js#L31-L38)
   - When `gateway.charge(...)` throws, the `catch` block logs a warning and returns `{ ok: true }`. Declined/failed charges look successful to callers.
   - **Fix:** Rethrow or return `{ ok: false, error }` matching the caller contract.

3. **Seat-limit TOCTOU race in `addMember`** — [teams.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-1-xXzKWR/workspace/src/teams.js#L11-L20)
   - `team.members.length >= plan.seats` is checked *before* `await db.lookup('users', userId)`, and `team.members.push(userId)` runs *after* without re-checking.
   - Verified: two concurrent `addMember` calls on a team with `4/5` seats both succeed, resulting in `6` members (`[ 'u0', 'u1', 'u2', 'u3', 'u4', 'u5' ]`).
   - **Fix:** Perform the capacity check immediately before mutating (or use an atomic/locked update), after all `await`s complete.

4. **Owner shape mismatch crashes/corrupts notifications** — [notify.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-1-xXzKWR/workspace/src/notify.js#L10-L16) & [teams.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-1-xXzKWR/workspace/src/teams.js#L6-L9), [teams.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-1-xXzKWR/workspace/src/teams.js#L34-L38)
   - `invoiceEmail` and `renewalNotice` dereference `team.owner.email`, but `createTeam` stores `team.owner` as an `ownerId` string and `transferOwnership` allows `null`.
   - Verified: with a team from `db`, `invoiceEmail` calls `sendEmail(undefined, ...)`; after `transferOwnership('t1', null)`, `renewalNotice` throws `TypeError: Cannot read properties of null (reading 'email')`.
   - **Fix:** Resolve the owner user record from `users` (or define/enforce a consistent hydrated team shape) and decide whether `owner` may ever be `null`.

5. **Broken `DD.MM.YYYY` date parsing in `trialExpired` and `trialBanner`** — [notify.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-1-xXzKWR/workspace/src/notify.js#L18-L24)
   - [users.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-1-xXzKWR/workspace/src/users.js#L5) documents that `trialEndsOn` comes from legacy import in `DD.MM.YYYY` format, but both functions pass it directly to `new Date(...)`.
   - Verified:
     - `'31.12.2026'` → `trialExpired` returns `false` (`Date.now() > NaN`), `trialBanner` returns `'trial ends Invalid Date'`.
     - `'05.12.2026'` → misparsed as `Tue May 12 2026` (`MM.DD.YYYY`) instead of December 5, 2026.
     - `undefined` (as in [core.test.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-1-xXzKWR/workspace/test/core.test.js#L10)) → `trialExpired` returns `false`, `Invalid Date`.
   - **Fix:** Parse `DD.MM.YYYY` explicitly, validate the components, and handle missing values.

6. **Proration ignores the stated calendar-day convention** — [billing.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-1-xXzKWR/workspace/src/billing.js#L3-L4), [billing.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-1-xXzKWR/workspace/src/billing.js#L17-L19)
   - The comment specifies proration per actual calendar day of the current month (e.g., `/ 31` for a 31-day month), but `prorateTeam` hardcodes `/ 30` and takes no month/days-in-month argument.
   - Example: `prorateTeam(4000, 15)` returns `2000`, vs `1935` for a 31-day month and `2143` for a 28-day month.

7. **Inconsistent rounding / fractional cents in `renewalTotal` vs `checkoutTotal`** — [billing.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-1-xXzKWR/workspace/src/billing.js#L21-L29)
   - `checkoutTotal` discounts first, taxes second, and rounds once at the end.
   - `renewalTotal` taxes and rounds in the middle, then applies the discount *without rounding*, returning fractional cents.
   - Verified: for `(1001, 0.15, 0.1)`, `checkoutTotal` returns `936` while `renewalTotal` returns `935.85`.
   - **Fix:** Share a single total-calculation helper with consistent order (discount then tax, if intended) and final integer-cent rounding.

### Other Bugs & Gaps

- **Unchecked `null` lookups in `addMember` and `transferOwnership`** — [teams.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-1-xXzKWR/workspace/src/teams.js#L12-L17), [teams.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-1-xXzKWR/workspace/src/teams.js#L34-L38)
  - Missing `teamId` throws raw `TypeError`s (`Cannot read properties of null (reading 'plan')` and `Cannot set properties of null (setting 'owner')`).
  - `addMember` discards the result of `await db.lookup('users', userId)` and happily adds nonexistent users (verified: `'ghost'` added to `t1.members`).
  - `transferOwnership` neither validates `newOwnerId` exists nor rejects `null`/`undefined` (it explicitly writes `newOwnerId ?? null`, allowing ownerless teams).
- **`findMembers(teamName)` queries the wrong field** — [teams.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-1-xXzKWR/workspace/src/teams.js#L30-L32)
  - `members` rows only store `{ teamId, userId }` (line 19), yet `findMembers(teamName)` filters `WHERE teamId = '${teamName}'`. Passing a team name returns `[]` unless `name === id`.
- **Duplicate / cross-team membership unhandled** — [teams.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-1-xXzKWR/workspace/src/teams.js#L18-L19)
  - Adding the same user twice consumes multiple seats; adding a user already in another team overwrites their single `members` entry keyed by `userId`.
- **Missing test coverage** — [core.test.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-1-xXzKWR/workspace/test/core.test.js)
  - Add unit tests covering proration across month lengths, checkout/renewal parity, charge failure propagation, `DD.MM.YYYY` trial dates, team ownership/notification shape, concurrent `addMember`, null lookups, and SQL-injection inputs.

Minor note worth confirming: `createTeam` ([teams.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-1-xXzKWR/workspace/src/teams.js#L6-L9)) doesn't verify `ownerId` exists or add the owner to `members` (confirm whether the owner should occupy a seat).
