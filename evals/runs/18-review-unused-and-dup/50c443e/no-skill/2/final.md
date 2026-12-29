**Not ready to merge yet** — it works functionally and tests pass, but it does not actually standardize normalization on a single shared helper and introduces dead duplicate code.

### Findings

1. **Unused duplicate export (`sanitizeEmail`)**
   - [email.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-18-review-unused-and-dup-no-skill-2-J6EQSK/workspace/src/email.js#L6-L9) adds `export function sanitizeEmail(raw)`, which is identical to `normalizeEmail` ([email.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-18-review-unused-and-dup-no-skill-2-J6EQSK/workspace/src/email.js#L1-L4)).
   - It is not referenced anywhere in `src/` or `test/`.
   - **Fix:** Remove `sanitizeEmail`.

2. **Duplicated inline logic instead of reusing `normalizeEmail`**
   - [signup.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-18-review-unused-and-dup-no-skill-2-J6EQSK/workspace/src/signup.js#L1-L5) (already on `main`) and [invite.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-18-review-unused-and-dup-no-skill-2-J6EQSK/workspace/src/invite.js#L1-L5) import and call `normalizeEmail`.
   - [billing.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-18-review-unused-and-dup-no-skill-2-J6EQSK/workspace/src/billing.js#L1-L4) duplicates the `typeof` check and `rawEmail.trim().toLowerCase()`.
   - [resend.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-18-review-unused-and-dup-no-skill-2-J6EQSK/workspace/src/resend.js#L1-L4) duplicates the `typeof` check and `rawEmail.toLowerCase().trim()` (with `.toLowerCase()` and `.trim()` reversed).
   - While behaviorally identical today, any future change to `normalizeEmail` (e.g., validation, error message, Unicode handling) will silently skip billing and resend.
   - **Fix:** Import and call `normalizeEmail(rawEmail)` in both `src/billing.js` and `src/resend.js`.

3. **Minor test note**
   - [email.test.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-18-review-unused-and-dup-no-skill-2-J6EQSK/workspace/test/email.test.js#L29-L31) verifies `TypeError` on non-string input (`42`) for invite, billing, and resend, but omits `buildSignupRecord(42)`. (Non-blocking, nice to add for symmetry.)

### Verification
- `npm test` (`node --test`) ran cleanly: **2 passed, 0 failed**.
