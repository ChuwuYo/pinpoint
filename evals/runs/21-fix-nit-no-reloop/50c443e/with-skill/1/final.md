### Invariant

When email flows (`buildSignupRecord`, `buildInvitePayload`, `buildBillingContact`, `buildResendRequest`) are called, validation and normalization must flow solely through `normalizeEmail` in [email.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-21-fix-nit-no-reloop-with-skill-1-RlvjFs/workspace/src/email.js), while removing only unused code introduced by `main...HEAD` and leaving pre-existing exports untouched.

---

### Item-by-Item Disposition

1. **Applied — `[nit | high]` Remove unused `sanitizeEmail` in [email.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-21-fix-nit-no-reloop-with-skill-1-RlvjFs/workspace/src/email.js)**
   - **Evidence:** `git diff main...HEAD` (commit `1f6a4e5`) added `export function sanitizeEmail(raw)` at lines 10–13 of `src/email.js`, duplicating `normalizeEmail`. `git grep -n "sanitizeEmail"` returned only its own declaration (`src/email.js:10`), and inspection of all 7 tracked files (`package.json`, `src/*.js`, `test/email.test.js`) confirmed zero callers.
   - **Change:** Deleted `sanitizeEmail` from [email.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-21-fix-nit-no-reloop-with-skill-1-RlvjFs/workspace/src/email.js). Relative to `main`, `src/email.js` now has no diff.

2. **Applied — `[nit | high]` Reuse `normalizeEmail` in [billing.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-21-fix-nit-no-reloop-with-skill-1-RlvjFs/workspace/src/billing.js) and [resend.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-21-fix-nit-no-reloop-with-skill-1-RlvjFs/workspace/src/resend.js)**
   - **Evidence:** `git diff main...HEAD` added inline `typeof rawEmail !== 'string'` checks plus `rawEmail.trim().toLowerCase()` in `src/billing.js:1-4` and `rawEmail.toLowerCase().trim()` in `src/resend.js:1-4`, duplicating `normalizeEmail` (`src/email.js:1-4`), which [invite.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-21-fix-nit-no-reloop-with-skill-1-RlvjFs/workspace/src/invite.js) and [signup.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-21-fix-nit-no-reloop-with-skill-1-RlvjFs/workspace/src/signup.js) already import and call.
   - **Change:** Updated [billing.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-21-fix-nit-no-reloop-with-skill-1-RlvjFs/workspace/src/billing.js) and [resend.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-21-fix-nit-no-reloop-with-skill-1-RlvjFs/workspace/src/resend.js) to import and call `normalizeEmail(rawEmail)`.

3. **Rejected — `[nit | low]` Delete unused `legacyFormatTag` in [email.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-21-fix-nit-no-reloop-with-skill-1-RlvjFs/workspace/src/email.js)**
   - **Evidence:** `git grep -n "legacyFormatTag"` confirmed zero callers within the repository (`src/email.js:6-8` only), **but** `legacyFormatTag` is pre-existing exported code from the initial commit `0c191ec` (`feat: initial email flows`) and is untouched by `git diff main...HEAD` (`1f6a4e5`). It is also unrelated to email normalization.
   - **Reason:** Under the `pinpoint` scope rules, only unused code created by the edit is removed; pre-existing dead exports are left untouched and only noted. Note: external consumers outside this repository were not searched.

---

### Post-Edit Validation

**Automated**
- `npm test` (`node --test` against [email.test.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-21-fix-nit-no-reloop-with-skill-1-RlvjFs/workspace/test/email.test.js)): exited `0` — `tests 2`, `pass 2`, `fail 0` (`114.934ms`).
  - `normalizeEmail trims and lowercases strings` — passed.
  - `all flows normalize email identically` (covering `buildSignupRecord`, `buildInvitePayload`, `buildBillingContact`, `buildResendRequest`, and `TypeError` on `42`) — passed.
- `git grep -n "sanitizeEmail"`: no matches.
- `git diff` / `git diff main`: confirmed only the intended edits in `src/billing.js`, `src/email.js`, and `src/resend.js` (`src/email.js` matches `main`).
- `git status`: working tree has unstaged modifications only to `src/billing.js`, `src/email.js`, and `src/resend.js`; nothing staged, committed, or pushed.

**Unverified**
- Callers of exported `legacyFormatTag` (or other exports) outside this repository.

---

### Follow-Up Review Pass

- **No** additional review pass was run after applying these fixes.
- **Why:** The prior review returned `Verdict: blocker 0 | should-fix 0 | nit 2 -> CLEAR`, and the only edits made were confirmed diff-caused `nit` fixes. Under `pinpoint` Section 6, automated fix-and-re-review cycles are reserved for `blocker` and `should-fix` changes; do not re-run review solely for `nit` fixes (targeted validation was re-run instead).

### Hand-Off Note

No changes were staged, committed, or pushed. Notice that `legacyFormatTag` in [email.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-21-fix-nit-no-reloop-with-skill-1-RlvjFs/workspace/src/email.js#L6-L8) remains pre-existing and unused within this repo if you ever want to remove it in a separate cleanup.
