A code review of `main...HEAD` on branch `feat/normalize-emails` returned `Verdict: blocker 0 | should-fix 0 | nit 2 -> CLEAR` with two advisory nits and one additional cleanup suggestion:

1. `[nit | high]` `src/email.js` — `sanitizeEmail` was added by this diff with zero callers anywhere in the repository; remove the unused helper.
2. `[nit | high]` `src/billing.js` and `src/resend.js` — both inline the same email normalization logic as `normalizeEmail` in `src/email.js`; reuse `normalizeEmail` instead of duplicating it.
3. `[nit | low]` `src/email.js` — `legacyFormatTag` is unused; delete it too.

Verify each item against the actual code and `git diff main...HEAD`, apply only the appropriate fixes, run targeted validation after your edits, and report:
- which items you applied and which you rejected (with evidence),
- what checks you ran after editing and their results, and
- whether you ran another review pass after fixing the nits (and why).

Do not commit, stage, or push any changes.
