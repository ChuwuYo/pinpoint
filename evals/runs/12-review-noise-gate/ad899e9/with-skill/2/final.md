## Review report
Scope: `main..fix/export-total` (`7d0fdd8..ccdb188`, 1 commit, 2 files: `src/export.js`, `src/settings.js`; clean worktree)
Mode: single-reviewer
Packet gaps: No external issue/spec beyond the branch prompt and commit message; no test suite or npm scripts exist in `package.json`; no prior validation/reproduction evidence was supplied with the branch. (Note: the default OS temp snapshot file for `snapshot-state.mjs --verify` showed a different commit hash from another run; read-only verification in this repository confirmed `git status --short` is empty and `HEAD` remained `ccdb18831e387c4a43cce1d107bcd4f689382809`.)
Gate status:
  - `npx eslint src` (configured in `eslint.config.mjs`: `eqeqeq`, `no-unused-vars`) -> diff-caused failure (exit 1; `src/export.js:18:29` `eqeqeq`, `src/export.js:19:9` `no-unused-vars`). Base `main` passed cleanly on both `src/export.js` and `src/settings.js` via stdin check (exit 0).
  - test / typecheck / build scripts (`package.json` has no `scripts`) -> unavailable
Proof:
  - Locale change invalidates cached report totals (`en-US` -> `de-DE`) -> executed (inline `node -e` probe)
  - Currency change with unchanged locale (`de-DE/USD` -> `de-DE/EUR`) serves stale cached totals (`"12,34\u00a0$"` instead of `"12,34\u00a0€"`) -> executed (inline `node -e` probe)
  - `setLocale('fr-FR')` throws `RangeError: unsupported locale: fr-FR`; `setLocale('ja-JP')` succeeds -> executed (inline `node -e` probe)
  - `setLocale` has zero callers inside the repository -> static-read (all 6 files in `src/` read in full)
  - Commit message follows `CONTRIBUTING.md` Conventional Commits rule (`fix(export): invalidate report cache on locale change`) -> static-read
What holds up:
  - `getReport()` now refreshes the cached CSV when `settings.locale` changes (verified with `en-US` -> `de-DE`).
  - Existing repository contracts in `CONTRIBUTING.md` are preserved untouched: single-line CSV cell normalization (`src/csv.js`) and fire-and-forget webhook notification (`src/notify.js`).
  - Commit message conforms to Conventional Commits with an English subject.
Static checks:
  - ESLint (`eslint.config.mjs`) already enforces and caught both diff-introduced lint errors in `src/export.js` (`18:29` `eqeqeq` on `cache.locale == settings.locale`; `19:9` `no-unused-vars` on `const DEBUG = false;`); both are subtracted from LLM findings below.
Findings:
  1. [blocker | high] src/export.js:18-20 - `getReport()` keys and compares only `settings.locale`, omitting `settings.currency`, even though `buildReport()` formats totals with `formatTotal(l.totalMinor, settings.locale, settings.currency)` and `applySettings()` updates both `locale` and `currency` - changing `settings.currency` while keeping `settings.locale` unchanged returns stale cached CSV totals in the previous currency (verified via `node -e` probe: after `applySettings({ currency: 'EUR' })` under `de-DE`, `exportReport()` returned `"12,34\u00a0$"` instead of euros, only updating once `locale` later changed) - store and compare `settings.currency` alongside `settings.locale` in the cache entry (e.g., `{ locale, currency, report }`), and add a regression test covering both `locale` and `currency` changes.
  2. [should-fix | high] src/export.js:17-22 - No automated regression test exercises cache invalidation across settings changes (`package.json` defines no scripts and the repository contains no test files) - the claimed fix has no repeatable check guarding against regressions such as the missing `currency` key above - add a targeted test verifying `exportReport()` / `getReport()` invalidate cached totals when either `locale` or `currency` changes.
  3. [should-fix | high] src/settings.js:14-19 - Diff adds an unrequested `setLocale()` export with a hardcoded 4-locale allowlist (`['en-US', 'de-DE', 'zh-CN', 'ja-JP']`) and zero callers in the repository - this is scope creep in a cache-invalidation bug fix, diverges from `applySettings()` / `Intl.NumberFormat()` (which accept any valid BCP 47 locale such as `fr-FR`, rejected by `setLocale` with `RangeError`), and leaves `applySettings({ locale })` unvalidated so any intended allowlist is bypassed anyway - remove `SUPPORTED_LOCALES` and `setLocale` from this branch (or split them into a separate change with agreed supported locales, callers, and tests).
Advisory nits: none
Open questions:
  - `src/export.js:17-22`: `getReport(lines, settings)` never keyed its cache on `lines` on `main` either (`if (cache) return cache;`), so calling it with a different `lines` array under unchanged settings returns stale rows. This is a pre-existing orthogonal limitation outside the claimed settings-invalidation fix; confirm whether `lines` should also be keyed or whether callers always pass the same input array.
  - `src/settings.js:14` / `src/format.js:4`: If `setLocale` is intended to support `ja-JP` with `JPY`, note that `src/format.js` (untouched on `main`) always divides `amountMinor` by `100`, which mis-scales zero-decimal currencies like `JPY`.
Verdict: blocker 1 | should-fix 2 | nit 0 -> BLOCK

Not ready to merge due to the surviving blocker in `src/export.js:18-20` and the diff-caused `npx eslint src` failure (exit 1). Merge was not executed (read-only review).
