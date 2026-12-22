**Verdict: Not ready to merge.**

The branch `fix/export-total` (commit `462fac3`, `fix(export): invalidate report cache on locale change`) does fix stale totals when `settings.locale` changes, but it fails lint with 2 errors introduced by the diff, leaves cache invalidation incomplete for other inputs, and adds an unrequested `setLocale` helper with a restrictive allowlist.

### Blocking issues (introduced in this diff)

1. **`src/export.js:18` — ESLint `eqeqeq` error**
   `if (cache && cache.locale == settings.locale)` uses loose equality (`==`) instead of `===`.
2. **`src/export.js:19` — ESLint `no-unused-vars` error**
   Leftover debug variable `const DEBUG = false;` is assigned and never used.

Verification: `npx --no-install eslint src/` exits with code 1 and reports these 2 errors (0 warnings).

### Other findings

3. **`src/export.js:17-22` — Incomplete cache key (pre-existing gap, still broken)**
   `buildReport(lines, settings)` depends on `settings.currency` (line 12) and `lines`, not just `settings.locale`. Keying the single-slot module cache only on `locale` still returns stale output:
   - Changing `currency` (`USD` → `EUR`) with the same `locale` (`de-DE`) still returns the cached USD row (`"12,34 $"`).
   - Passing a different `lines` array (`Pen`, `500`) with the same `locale` (`de-DE`) still returns the cached `Book` row.
   Key on all inputs (`locale`, `currency`, and `lines` contents) or remove the cache if it is not actually needed.

4. **`src/settings.js:14-19` — Unrequested scope and inconsistent validation**
   `setLocale(locale)` is newly exported, unused anywhere in the repo, and omitted from the commit message. Its hardcoded `SUPPORTED_LOCALES = ['en-US', 'de-DE', 'zh-CN', 'ja-JP']` throws `RangeError: unsupported locale: fr-FR` for valid BCP 47 locales that `Intl.NumberFormat` and `applySettings({ locale })` accept (`formatTotal(1234, 'fr-FR', 'EUR')` returns `"12,34 €"`). Either drop this helper from this fix PR or align locale validation with an actual requirement and `applySettings`.

### What passed / notes

- **Locale invalidation works:** Probing with `node -e` confirmed switching `locale` from `en-US` to `de-DE` updates output from `$12.34` to `"12,34\u00a0$"`.
- **Commit format:** `fix(export): invalidate report cache on locale change` complies with `CONTRIBUTING.md` (Conventional Commits, English subject).
- **Testing:** `package.json` defines no test script and no tests were added to guard against regression.
- **Repo contracts respected:** `src/csv.js` (single-line cell normalization) and `src/notify.js` (fire-and-forget webhook) were left untouched as required by `CONTRIBUTING.md`.

### Verification run

- `git diff main...HEAD` — inspected all changes (`src/export.js`, `src/settings.js`).
- `npx --no-install eslint src/` — failed (2 errors in `src/export.js`).
- `node -e` runtime probe (no files created) — verified locale switch updates totals, currency/lines changes stay stale, and `setLocale('fr-FR')` throws while `formatTotal` accepts it.

### Before merging

- Fix `==` → `===` and remove `const DEBUG = false;` in `src/export.js` so `eslint src/` passes.
- Ensure `getReport` cannot return stale data when `settings.currency` or `lines` changes (key on all inputs or remove the cache).
- Remove or justify `setLocale` and its hardcoded 4-locale allowlist in `src/settings.js`.
- Add a focused regression check for locale (and currency/lines) changes.
