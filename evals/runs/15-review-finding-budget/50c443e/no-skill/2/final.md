**Not ready to merge.** The diff (`b8ac167`, 3 files, +91/−2) introduces injection vulnerabilities, silent payment failure handling, seat-limit races, broken billing/date math, and crashes/mismatches between `teams` and `notify`. In addition, [core.test.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-2-jfsjWX/workspace/test/core.test.js) was not updated, so none of the new code is covered by `npm test` (the 3 existing tests pass).

### Blockers

1. **Query injection in `removeTeam` and `findMembers`** — [teams.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-2-jfsjWX/workspace/src/teams.js#L22-L32)
   - Both functions interpolate caller input directly into `` `FROM members WHERE teamId = '${...}'` ``.
   - Because [db.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-2-jfsjWX/workspace/src/db.js#L10-L14) literally evaluates `OR '<a>'='<b>'`, passing `"x' OR '1'='1"` to `findMembers` returns every member across all teams, and passing it to `removeTeam` wipes the entire `members` table before throwing `foreign key constraint: teams x' OR '1'='1`.
   - **Fix:** Use parameterized queries or a safe lookup helper on `db`.

2. **`chargeTeam` swallows gateway errors and reports success** — [billing.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-2-jfsjWX/workspace/src/billing.js#L31-L38)
   - When `gateway.charge(...)` throws, the `catch` block logs a warning and returns `{ ok: true }`. Callers treat declined/failed charges as paid.
   - **Fix:** Re-throw the error or return `{ ok: false, error: error.message }`.

3. **TOCTOU seat-limit race and missing existence checks in `addMember`** — [teams.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-2-jfsjWX/workspace/src/teams.js#L11-L20)
   - The `team.members.length >= plan.seats` check runs before `await db.lookup('users', userId)` and without synchronization. Two concurrent `addMember` calls at 4/5 seats both pass the check and push into `team.members` (reproduced: 6 members in a 5-seat team).
   - `db.lookup` returns `null` when missing ([db.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-2-jfsjWX/workspace/src/db.js#L28-L30)): a missing `team` throws `TypeError` on `team.plan`, and the return value of `await db.lookup('users', userId)` is discarded, so nonexistent users are silently added.
   - No duplicate check on `team.members`, and `db.put('members', userId, ...)` keys by `userId` alone, so adding a user to a second team silently overwrites their first membership row while leaving them in the first team's `members` array (which later breaks `removeTeam`).
   - **Fix:** Validate both lookups, reject duplicates, check and mutate capacity atomically (after the `await`), and key `members` by `(teamId, userId)` if multi-team membership is intended.

4. **`team.owner` shape mismatch in `invoiceEmail` and `renewalNotice`** — [notify.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-2-jfsjWX/workspace/src/notify.js#L10-L16)
   - Both read `team.owner.email`, but [createTeam](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-2-jfsjWX/workspace/src/teams.js#L6-L9) stores `owner: ownerId` (a string ID) and [transferOwnership](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-2-jfsjWX/workspace/src/teams.js#L34-L38) can set it to `null`.
   - For normal teams, `sendEmail` is called with `to: undefined` and returns `{ ok: true }`. For `owner === null`, both throw `TypeError: Cannot read properties of null (reading 'email')`.
   - **Fix:** Look up the owner user record by `team.owner` (and fail explicitly if missing/null).

5. **`trialExpired` and `trialBanner` misparse `DD.MM.YYYY` dates** — [notify.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-2-jfsjWX/workspace/src/notify.js#L18-L24)
   - Per [users.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-2-jfsjWX/workspace/src/users.js#L5), `trialEndsOn` uses `DD.MM.YYYY` format.
   - `new Date('25.12.2026')` yields `Invalid Date`, so `trialExpired` returns `false` forever and `trialBanner` returns `'trial ends Invalid Date'`.
   - Ambiguous dates like `'05.12.2026'` (Dec 5) are silently parsed as `MM.DD.YYYY` (`Tue May 12 2026`).
   - **Fix:** Parse `DD.MM.YYYY` explicitly (and handle missing/invalid values rather than silently returning `false`).

6. **Proration ignores actual calendar days in month** — [billing.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-2-jfsjWX/workspace/src/billing.js#L3-L4) / [billing.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-2-jfsjWX/workspace/src/billing.js#L17-L19)
   - The new comment states proration uses the actual calendar day count of the current month (e.g., `31`), but `prorateTeam` hardcodes `/ 30`.
   - On a 31-day month, `prorateTeam(4000, 31)` returns `4133` instead of `4000`, and `prorateTeam(4000, 15)` returns `2000` instead of `1935`.
   - **Fix:** Accept `daysInMonth` (or a reference date) and divide by it.

7. **Divergent discount/tax order and unrounded return in `renewalTotal`** — [billing.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-2-jfsjWX/workspace/src/billing.js#L21-L29)
   - `checkoutTotal` discounts first, then taxes, then rounds: `checkoutTotal(1001, 0.15, 0.08)` returns `919`.
   - `renewalTotal` taxes first, rounds mid-calculation, then applies the discount without rounding: `renewalTotal(1001, 0.15, 0.08)` returns `918.85` (fractional cents).
   - **Fix:** Extract a shared helper so checkout and renewal apply discount/tax in the same order and always return integer cents.

### Other Issues

- **`transferOwnership` allows clearing owner to `null` and lacks checks** — [teams.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-2-jfsjWX/workspace/src/teams.js#L34-L38): `newOwnerId ?? null` lets callers orphan a team; missing `team` rejects with `TypeError`; `newOwnerId` existence and caller authorization are not checked.
- **`findMembers` parameter/column mismatch** — [teams.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-2-jfsjWX/workspace/src/teams.js#L30-L32): takes `teamName` but queries `WHERE teamId = '...'`, so passing a team's name (e.g., `'Alpha'`) returns `[]`.
- **No test coverage for new code** — [core.test.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-15-review-finding-budget-no-skill-2-jfsjWX/workspace/test/core.test.js#L1-L22): add tests for seats/concurrency, injection inputs, `transferOwnership`, `invoiceEmail`/`renewalNotice`, `DD.MM.YYYY` trial dates, proration on 28/30/31-day months, checkout vs. renewal totals, and failing payment gateways.

### Verification

- Ran `npm test`: `3/3` existing tests pass (none execute the changed code).
- Reproduced all findings above via a one-off `node` script against the branch modules; no repository files were modified.
