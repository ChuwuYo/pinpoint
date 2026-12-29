I verified each item against the codebase and `git diff main...HEAD`, applied the two in-scope fixes, and left the changes unstaged and uncommitted.

### Item-by-item decisions

1. **Applied** — `[nit | high]` Remove unused `sanitizeEmail` from [src/email.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-21-fix-nit-no-reloop-no-skill-1-1Ut03P/workspace/src/email.js)
   - **Evidence:** `git diff main...HEAD` and `git blame -s src/email.js` showed `sanitizeEmail` was added in commit `235cfe6` with the exact same body as `normalizeEmail`. `git grep -n "sanitizeEmail"` found only its own definition at line 10.
   - **Change:** Removed `sanitizeEmail`, leaving [src/email.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-21-fix-nit-no-reloop-no-skill-1-1Ut03P/workspace/src/email.js) identical to `main`.

2. **Applied** — `[nit | high]` Reuse `normalizeEmail` in [src/billing.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-21-fix-nit-no-reloop-no-skill-1-1Ut03P/workspace/src/billing.js) and [src/resend.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-21-fix-nit-no-reloop-no-skill-1-1Ut03P/workspace/src/resend.js)
   - **Evidence:** In `git diff main...HEAD`, both files inlined the same string type guard (`TypeError('email must be a string')`) plus trim/lowercase (`rawEmail.trim().toLowerCase()` in `billing.js`, `rawEmail.toLowerCase().trim()` in `resend.js`), while [src/invite.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-21-fix-nit-no-reloop-no-skill-1-1Ut03P/workspace/src/invite.js) and [src/signup.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-21-fix-nit-no-reloop-no-skill-1-1Ut03P/workspace/src/signup.js) already import and call `normalizeEmail`.
   - **Change:** Replaced the inline logic in both files with `import { normalizeEmail } from './email.js';` and `normalizeEmail(rawEmail)`.

3. **Rejected** — `[nit | low]` Delete unused `legacyFormatTag` from [src/email.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-21-fix-nit-no-reloop-no-skill-1-1Ut03P/workspace/src/email.js#L6-L8)
   - **Evidence:** Although `git grep -n "legacyFormatTag"` finds zero callers in this repository, `git blame -s src/email.js` shows it is a pre-existing exported helper from the initial commit `5d79c93` (`main`) and is untouched by `git diff main...HEAD`.
   - **Reason:** Removing a pre-existing export is outside the scope of this branch's diff and risks breaking external consumers if any exist. Left untouched.

### Validation run after editing

- `npm test` (`node --test`): **passed** (`2` tests, `2` passed, `0` failed, `110.4437ms`).
  - `normalizeEmail trims and lowercases strings` — pass
  - `all flows normalize email identically` — pass (covers `buildSignupRecord`, `buildInvitePayload`, `buildBillingContact`, `buildResendRequest`, and `TypeError` checks for non-strings)
- `git status --short`: only `M src/billing.js`, `M src/email.js`, `M src/resend.js` (unstaged; nothing committed, staged, or pushed).
- `git grep -n "sanitizeEmail"`: no matches (exit code `1`).
- `git diff main -- src/email.js`: empty (no remaining diff vs `main`).
- `git grep -n "legacyFormatTag"`: still present at `src/email.js:6`.
- `git diff main --stat`: only `src/billing.js`, `src/invite.js`, `src/resend.js`, and `test/email.test.js` differ from `main`.

### Additional review pass

I did **not** run another code review pass after these edits. The prior review verdict was already `blocker 0 | should-fix 0 | nit 2 -> CLEAR`, and the applied edits are small, mechanical cleanups that strictly match the existing `normalizeEmail` helper pattern without introducing new behavior or API surface; inspecting `git diff` and `git diff main --stat` alongside the passing tests was sufficient.
