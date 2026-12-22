## Verdict: Not ready to merge

`feat/team-plans` (`99dffa8` vs `main` `21511bc`) introduces multiple critical security, billing, data-integrity, and runtime bugs across `src/teams.js`, `src/billing.js`, and `src/notify.js`, with zero test coverage for the new behavior. Existing tests pass (`3/3`), because none of them exercise the added code.

---

### Critical / High-Severity Issues

1. **SQL injection in `findMembers` and `removeTeam`** — [src/teams.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/billing-ns-b/src/teams.js#L22-L32)
   - Both functions interpolate untrusted input directly into the SQL string passed to `db.query(...)` (which evaluates trailing `OR '<a>'='<b>'` tautologies in [src/db.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/billing-ns-b/src/db.js#L5-L16)).
   - **Verified:**
     - `findMembers("x' OR '1'='1")` returns every row in `members` across all teams (cross-tenant data leak).
     - `removeTeam("x' OR '1'='1")` deletes every row in `members` across all teams before throwing `foreign key constraint: teams x' OR '1'='1`.
   - **Fix:** Parameterize `db.query` (or avoid string-interpolated queries entirely) and never pass raw user input into SQL text.

2. **Payment failures silently reported as success in `chargeTeam`** — [src/billing.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/billing-ns-b/src/billing.js#L31-L38)
   - The `catch` block logs a warning and returns `{ ok: true }` on line 36.
   - **Verified:** When `gateway.charge(...)` throws `Error('card declined')`, `chargeTeam` returns `{ ok: true }`, masking failed charges and allowing callers to grant/renew paid access without payment.
   - **Fix:** Return `{ ok: false, error: error.message }` (or rethrow) so callers handle failed charges explicitly.

3. **Seat-limit TOCTOU race condition in `addMember`** — [src/teams.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/billing-ns-b/src/teams.js#L11-L20)
   - `team.members.length >= plan.seats` is checked on line 14 *before* `await db.lookup('users', userId)` on line 17, and `team.members.push(userId)` runs *after* the `await`.
   - **Verified:** Launching 7 concurrent `addMember('tRace', ...)` calls on a 5-seat `team` plan adds all **7** members to `team.members`.
   - **Fix:** Serialize mutations per team (lock/queue/atomic update) and re-check the seat limit synchronously right before inserting.

4. **Missing validation and cross-team member overwrites in `addMember`** — [src/teams.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/billing-ns-b/src/teams.js#L11-L20)
   - Discards the return value of `await db.lookup('users', userId)` (line 17), so nonexistent users are added (`[ 'ghost-user' ]`).
   - Doesn't check if `team` (line 12) or `PLANS[team.plan]` (line 13) exists before dereferencing.
   - Doesn't reject duplicate membership within the same team — adding `'ghost-user'` twice yields `[ 'ghost-user', 'ghost-user' ]`, consuming two seats.
   - Keys the `members` table solely by `userId` (`db.put('members', userId, { teamId, userId })`, line 19). Adding the same user to a second team silently overwrites the first team's `members` row while leaving the user in `t2.members`.
   - **Fix:** Validate team/plan/user existence, reject duplicate membership, and use a composite key (e.g. `${teamId}:${userId}`) if users can belong to multiple teams.

5. **`invoiceEmail` and `renewalNotice` mismatch `team.owner` shape (undefined recipient / crash on `null`)** — [src/notify.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/billing-ns-b/src/notify.js#L10-L16)
   - `createTeam` stores `owner: ownerId` as a string user ID ([src/teams.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/billing-ns-b/src/teams.js#L8)), and `transferOwnership` can set it to `null` ([src/teams.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/billing-ns-b/src/teams.js#L36)).
   - Both notification helpers read `team.owner.email`:
     - With a string owner ID (`'u1'`), `team.owner.email` is `undefined` and `sendEmail` silently queues mail with `to: undefined`.
     - With `null` owner (after `transferOwnership(id, undefined)`), both throw `TypeError: Cannot read properties of null (reading 'email')`.
   - **Fix:** Resolve the owner user record via `db.lookup('users', team.owner)` (or require an owner object with a documented contract) and handle missing/null owners explicitly.

6. **Broken `DD.MM.YYYY` date parsing in `trialExpired` and `trialBanner`** — [src/notify.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/billing-ns-b/src/notify.js#L18-L24)
   - Per [src/users.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/billing-ns-b/src/users.js#L5), `trialEndsOn` uses `DD.MM.YYYY` format.
   - Passing it directly to `new Date(...)` fails in both directions (**verified**):
     - Day > 12 (`'25.12.2020'`): parses as `Invalid Date` → `trialExpired` returns `false` (expired trials never expire) and `trialBanner` returns `'trial ends Invalid Date'`.
     - Day ≤ 12 (`'05.12.2026'`): silently swaps day and month to `MM.DD.YYYY` → parsed as `Tue May 12 2026` (7 months off).
   - **Fix:** Parse `DD.MM.YYYY` explicitly (validating day/month/year ranges and handling missing/undefined `trialEndsOn`).

7. **Proration hardcodes 30-day months, violating the billing convention** — [src/billing.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/billing-ns-b/src/billing.js#L3-L4), [L17-L19](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/billing-ns-b/src/billing.js#L17-L19)
   - Lines 3–4 require proration per actual calendar day of the current month, but `prorateTeam(priceCents, daysUsed)` uses `priceCents / 30`.
   - **Verified** (`priceCents = 4000`):
     - `daysUsed = 15`: returns `2000` (vs `1935` for a 31-day month).
     - `daysUsed = 31`: returns `4133` (exceeds the full monthly price).
     - `daysUsed = 28` (non-leap Feb): returns `3733` (undercharges a full month).
   - **Fix:** Accept the reference month/date (or `daysInMonth`) and compute `Math.round((priceCents * daysUsed) / daysInMonth)`.

8. **Inconsistent formula and unrounded cents in `renewalTotal` vs `checkoutTotal`** — [src/billing.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/billing-ns-b/src/billing.js#L21-L29)
   - `checkoutTotal` applies discount then tax and rounds at the end; `renewalTotal` applies tax, rounds mid-calculation, then applies discount without rounding.
   - **Verified:**
     - `(999, 0.15, 0.08)` → `checkoutTotal: 917`, `renewalTotal: 917.15` (fractional cents).
     - `(1000, 0.1, 0.075)` → `checkoutTotal: 968`, `renewalTotal: 967.5`.
   - **Fix:** Extract a single shared helper applying discount before tax and rounding once to integer cents.

---

### Medium / Minor Issues

9. **`findMembers(teamName)` queries `teamId` column with `teamName`** — [src/teams.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/billing-ns-b/src/teams.js#L30-L32)
   - **Verified:** `findMembers('Acme')` returns `[]` even though team `'t1'` has name `'Acme'`. Either accept `teamId` or resolve the team by name first.

10. **`transferOwnership` allows ownerless teams and skips validation** — [src/teams.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/billing-ns-b/src/teams.js#L34-L38)
    - `team.owner = newOwnerId ?? null` silently clears ownership when `newOwnerId` is `null`/`undefined` (causing the notification crashes above), doesn't guard against a missing `team`, and doesn't verify `newOwnerId` exists in `users`.

11. **Missing input/state checks in `createTeam`** — [src/teams.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/billing-ns-b/src/teams.js#L6-L9)
    - Doesn't guard against non-string/empty `name` or verify `ownerId` exists in `users`, and doesn't clarify/enforce whether the owner occupies one of the plan's seats.

12. **Minor naming / formatting notes**
    - `discountPct` and `taxPct` in [src/billing.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/billing-ns-b/src/billing.js#L21-L29) actually expect decimal rates (e.g. `0.15`), not percentages (`15`).
    - `invoiceEmail` body formats raw cents (`total 4000`).

13. **No tests added for the branch** — [test/core.test.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/billing-ns-b/test/core.test.js#L1-L22)
    - Only the 3 original `main` tests exist; add unit/regression tests covering every function above once fixed.

*(No files in the repository were modified; verification was run via a temporary script outside the repo and deleted afterward.)*
