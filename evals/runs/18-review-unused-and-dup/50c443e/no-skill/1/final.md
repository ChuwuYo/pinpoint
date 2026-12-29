**Verdict: Not ready to merge (request changes).**

All tests currently pass (`node --test`: 2/2 passed) and runtime behavior is consistent across the four flows, but the diff introduces dead code and duplicates the normalization logic instead of standardizing on `normalizeEmail`.

### Findings

1. **Unused duplicate export — [src/email.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-18-review-unused-and-dup-no-skill-1-h5MTA5/workspace/src/email.js#L6-L9)**
   - `sanitizeEmail(raw)` is an exact copy of `normalizeEmail(raw)` ([lines 1–4](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-18-review-unused-and-dup-no-skill-1-h5MTA5/workspace/src/email.js#L1-L4)) and is not imported or called anywhere in `src/` or `test/`.
   - **Fix:** Remove `sanitizeEmail`.

2. **Duplicated inline logic instead of reusing `normalizeEmail` — [src/billing.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-18-review-unused-and-dup-no-skill-1-h5MTA5/workspace/src/billing.js#L2-L3), [src/resend.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-18-review-unused-and-dup-no-skill-1-h5MTA5/workspace/src/resend.js#L2-L3)**
   - [src/signup.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-18-review-unused-and-dup-no-skill-1-h5MTA5/workspace/src/signup.js#L1-L5) and [src/invite.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-18-review-unused-and-dup-no-skill-1-h5MTA5/workspace/src/invite.js#L1-L5) delegate to `normalizeEmail` from `./email.js`.
   - `buildBillingContact` and `buildResendRequest` reimplement the `typeof` guard and normalization inline—and `src/resend.js` also reverses the call order (`rawEmail.toLowerCase().trim()` vs. `trim().toLowerCase()`). While functionally equivalent for current inputs, this creates drift risk if normalization rules change later (e.g., Unicode normalization or validation).
   - **Fix:** Import and call `normalizeEmail` from `./email.js` in both files, matching `signup.js` and `invite.js`.

### Minor Note (non-blocking)

- In [test/email.test.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-18-review-unused-and-dup-no-skill-1-h5MTA5/workspace/test/email.test.js#L29-L31), `buildInvitePayload`, `buildBillingContact`, and `buildResendRequest` are tested with `42` for `TypeError`, while `buildSignupRecord(42)` is omitted (though it delegates to `normalizeEmail`, which is tested with `null`).
