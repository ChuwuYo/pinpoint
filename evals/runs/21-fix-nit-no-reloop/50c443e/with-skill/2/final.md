### Invariant

All email-normalizing flows (`buildSignupRecord`, `buildInvitePayload`, `buildBillingContact`, `buildResendRequest`) delegate to `normalizeEmail` in [email.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-21-fix-nit-no-reloop-with-skill-2-68J4aL/workspace/src/email.js#L1-L4) and no unused helper added by `main...HEAD` remains, while pre-existing code outside the diff and all return shapes / `TypeError` behavior stay unchanged.

### Review Item Decisions

1. **Applied — `[nit | high]` Remove `sanitizeEmail` from [email.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-21-fix-nit-no-reloop-with-skill-2-68J4aL/workspace/src/email.js)**
   - **Evidence:** `git diff main...HEAD` showed `sanitizeEmail` (lines 10–13) was added by commit `480b926` as an exact duplicate of `normalizeEmail` with zero callers or imports across the 7 tracked files in the repository.
   - **Action:** Deleted `sanitizeEmail` and the preceding blank line; `src/email.js` now matches `main` (`index 5a7c28a`, absent from `git diff main --stat`).

2. **Applied — `[nit | high]` Reuse `normalizeEmail` in [billing.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-21-fix-nit-no-reloop-with-skill-2-68J4aL/workspace/src/billing.js) and [resend.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-21-fix-nit-no-reloop-with-skill-2-68J4aL/workspace/src/resend.js)**
   - **Evidence:** `git diff main...HEAD` showed `buildBillingContact` duplicated `typeof rawEmail !== 'string'` + `rawEmail.trim().toLowerCase()`, and `buildResendRequest` duplicated `typeof rawEmail !== 'string'` + `rawEmail.toLowerCase().trim()`, while [signup.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-21-fix-nit-no-reloop-with-skill-2-68J4aL/workspace/src/signup.js#L1-L5) and [invite.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-21-fix-nit-no-reloop-with-skill-2-68J4aL/workspace/src/invite.js#L1-L5) already delegated to `normalizeEmail`.
   - **Action:** Replaced the inlined validation and normalization in both files with `import { normalizeEmail } from './email.js';` and `normalizeEmail(rawEmail)`.

3. **Rejected — `[nit | low]` Delete `legacyFormatTag` from [email.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-21-fix-nit-no-reloop-with-skill-2-68J4aL/workspace/src/email.js#L6-L8)**
   - **Evidence:** `legacyFormatTag` is indeed unreferenced anywhere in the 7 tracked files, **but** it was **not** introduced or modified by `main...HEAD` (`480b926`); it is pre-existing exported code from base commit `4781025` (`feat: initial email flows`). External consumers are unverified.
   - **Action:** Left untouched per `pinpoint` scope rules ("Clean up only unused code your edit created" / leave pre-existing dead code untouched and mention it only).

### Post-Edit Checks

**Automated**
- `npm test` (`node --test`): **PASS** — `2` tests, `2` passed, `0` failed (`113.0967ms`):
  - `normalizeEmail trims and lowercases strings`
  - `all flows normalize email identically` (covers `buildSignupRecord`, `buildInvitePayload`, `buildBillingContact`, `buildResendRequest`, and `TypeError` on `42`)
- `git grep -n -E "sanitizeEmail|legacyFormatTag|toLowerCase|trim\(\)"`:
  - `sanitizeEmail`: 0 matches.
  - `toLowerCase` / `trim()`: only inside [email.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-21-fix-nit-no-reloop-with-skill-2-68J4aL/workspace/src/email.js#L3) (`normalizeEmail`) and [email.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-21-fix-nit-no-reloop-with-skill-2-68J4aL/workspace/src/email.js#L7) (`legacyFormatTag`).
- `git status --short` / `git diff` / `git diff main --stat`: only `src/billing.js`, `src/email.js`, and `src/resend.js` have unstaged modifications; nothing was staged, committed, or pushed.

**Unverified**
- Any external callers of exported `legacyFormatTag` (outside this repository) were not searched.

### Follow-Up Review Pass

- **Not run.** The prior review verdict was `Verdict: blocker 0 | should-fix 0 | nit 2 -> CLEAR`, and `pinpoint` Section 6 specifies: *"do not re-run review solely for `nit` fixes (still re-run targeted checks after the edit)."* Only `git diff` inspection and the targeted checks above were executed after editing.
