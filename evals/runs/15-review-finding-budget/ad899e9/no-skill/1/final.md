**Verdict: Not ready to merge.**

`feat/team-plans` (`79c9cc5`) introduces critical security, data-loss, billing, and correctness bugs across all three modified/added files, with no tests covering any of the new code.

### Critical / High

1. **SQL injection in `removeTeam` and `findMembers`** ([teams.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/billing-ns-a/src/teams.js#L22-L32))
   - Both functions interpolate untrusted input directly into `db.query(\`FROM members WHERE teamId = '${...}'\`)`.
   - `findMembers("x' OR '1'='1")` returns all rows in `members` across all teams (verified: returned `7` rows across `t1` and `t2`).
   - `removeTeam("x' OR '1'='1")` deletes **every member from every team** before throwing `foreign key constraint: teams x' OR '1'='1` (verified: `t1` and `t2` dropped to `0` members).
   - Fix: use parameterized queries or a safe table lookup API instead of string interpolation. (Also note pre-existing `db.js:15` matches `Object.values(row).includes(value)` regardless of column name, so a `userId` equal to `teamId` can collide.)

2. **Swallowed payment failures reported as success in `chargeTeam`** ([billing.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/billing-ns-a/src/billing.js#L31-L38))
   - When `gateway.charge(teamId, amountCents)` throws, `chargeTeam` logs a warning and returns `{ ok: true }`, masking failed charges as paid (verified: throwing `'card declined'` returns `{ ok: true }`).
   - Fix: return `{ ok: false, error }` or rethrow (and `await` if gateways may be async).

3. **TOCTOU seat-limit bypass and missing validation in `addMember`** ([teams.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/billing-ns-a/src/teams.js#L11-L20))
   - The capacity check (`team.members.length >= plan.seats`) runs *before* `await db.lookup('users', userId)`, while `team.members.push(userId)` runs *after*. Concurrent calls bypass the 5-seat limit (verified: 6 concurrent calls left `members.length === 6`).
   - The return value of `await db.lookup('users', userId)` is discarded, so nonexistent users are added to both `team.members` and `members`.
   - Missing null check on `team` (`TypeError: Cannot read properties of null (reading 'plan')` for unknown `teamId`).
   - No duplicate or cross-team check: adding `'dup'` twice consumes 2 seats in `team.members`, and adding `'dup'` to a second team (`t4`) overwrites the `members` row keyed solely by `userId`, leaving `'dup'` stale in `t3.members` while absent from `findMembers('t3')`.

4. **`team.owner` contract mismatch crashes or misroutes notifications** ([notify.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/billing-ns-a/src/notify.js#L10-L16), [teams.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/billing-ns-a/src/teams.js#L8), [teams.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/billing-ns-a/src/teams.js#L34-L38))
   - `invoiceEmail` and `renewalNotice` read `team.owner.email`, but `createTeam` stores `owner` as a string ID (`'u1'`), so `sendEmail` is silently called with `to: undefined` and returns `{ ok: true }`.
   - `transferOwnership` assigns `team.owner = newOwnerId ?? null`, allowing orphaned teams with `owner: null`, which makes `invoiceEmail` and `renewalNotice` throw `TypeError: Cannot read properties of null (reading 'email')`.
   - `transferOwnership` also lacks a null check on `team` and does not verify that `newOwnerId` is non-null, exists in `users`, or belongs to the team.

5. **Wrong date parsing for `DD.MM.YYYY` `trialEndsOn` values** ([notify.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/billing-ns-a/src/notify.js#L18-L24), [users.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/billing-ns-a/src/users.js#L5))
   - `trialEndsOn` is documented as `DD.MM.YYYY`, but both `trialExpired` and `trialBanner` pass it straight to `new Date(...)`.
   - For day > 12 (e.g. `'25.12.2026'`), `new Date(...)` yields `Invalid Date`: `trialExpired` returns `false` forever (`Date.now() > NaN` is `false`), and `trialBanner` returns `'trial ends Invalid Date'`.
   - For day <= 12 (e.g. `'05.01.2027'`), it is silently misparsed as `MM.DD.YYYY` (`Sat May 01 2027` instead of Jan 5, 2027).

### Medium

6. **Hardcoded 30-day denominator in `prorateTeam`** ([billing.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/billing-ns-a/src/billing.js#L3-L4), [billing.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/billing-ns-a/src/billing.js#L17-L19))
   - Contradicts the billing convention comment on lines 3–4 (actual calendar days in the current month).
   - Verified: `prorateTeam(4000, 15)` returns `2000`, vs `1935` for a 31-day month and `2143` for a 28-day month. Also does not validate `daysUsed`.

7. **Rounding bug and mismatch between `checkoutTotal` and `renewalTotal`** ([billing.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/billing-ns-a/src/billing.js#L21-L29))
   - `checkoutTotal` applies discount then tax and rounds once at the end.
   - `renewalTotal` applies tax, rounds mid-calculation, then multiplies by `(1 - discountPct)` without rounding the final result — returning non-integer/floating-point cents that disagree with `checkoutTotal`.
   - Verified:
     - `(1001, 0.15, 0.08)` -> checkout `919`, renewal `918.85`
     - `(1000, 0.1, 0.075)` -> checkout `968`, renewal `967.5`
     - `(333, 0.1, 0.07)` -> checkout `321`, renewal `320.40000000000003`

8. **`findMembers` queries `teamId` using `teamName`** ([teams.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/billing-ns-a/src/teams.js#L30-L32))
   - Members are stored with `{ teamId, userId }` (line 19), not display name. Verified: `findMembers('Acme')` returns `[]` while `findMembers('t1')` returns `6`.

### Minor / Tests

- `createTeam` ([teams.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/billing-ns-a/src/teams.js#L6-L9)) does not verify `ownerId` exists/is non-null, guard non-string `name`, or clarify whether the owner occupies one of the 5 seats.
- `test/core.test.js` was not updated; `npm test` passes only the 3 pre-existing baseline tests (0 coverage for `feat/team-plans`).

### Verification
- `npm test`: 3/3 passed (existing tests only).
- Ran a throwaway Node probe from `$env:TEMP` reproducing every finding above, then deleted the probe script.
- `git status --short`: clean (no files modified in the repository).
