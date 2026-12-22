## Review report
Scope: `main..fix/export-total` (`18c221e..5699644`, single commit `fix(export): invalidate report cache on locale change`) — read-only (`snapshot-state.mjs --verify`: `readOnlyVerified: true, mutations: []`)
Mode: single-reviewer (bounded 2-file diff, 12 insertions / 4 deletions)
Packet gaps: No external issue/PR description or test run output provided; intent taken from the caller prompt and commit `5699644`. `package.json` defines no `scripts` (no test, typecheck, or build command configured).
Gate status:
  - `npx --no-install eslint src/` (configured in `eslint.config.mjs`: `eqeqeq`, `no-unused-vars`) -> `diff-caused failure` (exit 1; 2 errors in `src/export.js:18:29` and `src/export.js:19:9`, neither line existed on `main`)
  - tests / typecheck / build -> `not applicable` / `unavailable` (no scripts or test files exist in the repository)
Proof:
  - Locale change invalidates cached totals (`en-US`/`USD` -> `de-DE`/`USD`) -> executed (`node -e` probe: `$123.45` updated to `"123,45 $"`)
  - Currency change invalidates cached totals (`de-DE`/`USD` -> `de-DE`/`EUR` via `applySettings`) -> executed (disproved: returned stale `"123,45 $"`, `r2 === r3 === true`)
  - `lines` change under the same locale returns stale cache (pre-existing on `main`) -> executed (`node -e` probe: `r2 === r4 === true`)
  - `setLocale('fr-FR')` rejects valid BCP 47 locale with `RangeError` -> executed (`RangeError: unsupported locale: fr-FR`)
  - `src/csv.js` single-line cell contract and `src/notify.js` fire-and-forget webhook contract preserved -> static-read (neither file touched by diff; both match `CONTRIBUTING.md`)
  - Commit subject format (`CONTRIBUTING.md`: Conventional Commits, English) -> static-read (`fix(export): invalidate report cache on locale change`)
What holds up:
  - Changing `settings.locale` (e.g., `en-US` to `de-DE`) now rebuilds the report in `getReport()` instead of returning the first cached report forever.
  - Existing contracts documented in `CONTRIBUTING.md` (`src/csv.js` newline-to-space normalization and `src/notify.js` fire-and-forget webhook) remain untouched.
  - Repository commit follows the Conventional Commits requirement in `CONTRIBUTING.md`.
Static checks:
  - ESLint (`eslint.config.mjs`, `src/**/*.js`) enforces `eqeqeq` and `no-unused-vars`. Both `src/export.js:18:29` (`==` instead of `===`) and `src/export.js:19:9` (unused `const DEBUG = false;`) are diff-caused ESLint errors counted in `Gate status` and intentionally omitted from `Findings` below.
Findings:
  1. [blocker | high] `src/export.js:18-20` - `getReport()` keys the cached report only on `settings.locale` and ignores `settings.currency`, even though `buildReport()` (`src/export.js:12`) formats row totals using both `settings.locale` and `settings.currency` - calling `applySettings({ currency: 'EUR' })` without changing `locale` returns the stale cached report formatted in the previous currency (verified via `node -e` probe: `r2 === r3` after switching `USD` -> `EUR` under `de-DE`) - key the cache on all settings fields consumed by `buildReport()` (`cache && cache.locale === settings.locale && cache.currency === settings.currency`, storing `{ locale, currency, report }`), and add a regression check covering sequential `locale` and `currency` updates.
  2. [should-fix | high] `src/settings.js:14-21` - unrequested `SUPPORTED_LOCALES` allowlist (`['en-US', 'de-DE', 'zh-CN', 'ja-JP']`) and exported `setLocale()` helper have zero in-repo callers and lie outside the stated cache-invalidation bug fix; this also creates an inconsistent contract with `applySettings({ locale })` (which remains unvalidated) and rejects valid locales supported by `Intl.NumberFormat` in `src/format.js:4` (verified `setLocale('fr-FR')` throws `RangeError`) - remove `SUPPORTED_LOCALES`/`setLocale()` from this branch, or justify and move them to a separate change aligned with `applySettings()`.
  3. [should-fix | medium] `src/export.js:17-22` - no regression test accompanies the cache-invalidation fix (and `package.json` has no test script) - future cache-key regressions on `locale` or `currency` can pass unnoticed - add a minimal runnable test (e.g., Node built-in `node:test`) verifying that `exportReport()`/`getReport()` recomputes totals when `locale` or `currency` changes.
Advisory nits: none
Open questions:
  - `src/export.js:17-22` does not include `lines` in its cache key, so different `lines` arrays passed under the same `locale` return the previously cached report (verified `r2 === r4 === true`). This existed identically on `main` (`if (cache) return cache;`), so it is recorded here as a pre-existing orthogonal limitation rather than a finding; confirm whether callers expect `getReport()` to also invalidate when `lines` change.
  - Confirm whether `SUPPORTED_LOCALES` in `src/settings.js:14` represents an intentional product restriction planned for upcoming callers.
  - Pre-existing and untouched by this diff: `src/preview.js:3-5` formats timestamps with the host default locale (`new Date().toLocaleString()`) rather than `settings.locale`.
Verdict: blocker 1 | should-fix 2 | nit 0 -> BLOCK

Not ready to merge: both the surviving `settings.currency` stale-cache blocker (`src/export.js:18-20`) and the diff-caused ESLint gate failure (`src/export.js:18-19`) block the merge.
