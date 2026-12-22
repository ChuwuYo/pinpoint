## Review Verdict: Not Ready to Merge

Branch `fix/export-total` (`65e2422`) fixes the narrow case where `settings.locale` changes between exports, but it fails ESLint, leaves stale-cache bugs in `getReport`, and adds unused, inconsistent API surface in `src/settings.js`.

### Blocking Issues

1. **ESLint fails with 2 errors** ([src/export.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/export-ns-b/src/export.js#L18-L19))
   - `npx --no-install eslint src/` exits `1`:
     - `18:29  error  Expected '===' and instead saw '=='  eqeqeq`
     - `19:9   error  'DEBUG' is assigned a value but never used  no-unused-vars`
   - Remove the stray `const DEBUG = false;` and use `===`. (Loose `==` also treats `null` and `undefined` as equal.)

2. **Incomplete cache key leaves stale reports** ([src/export.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/export-ns-b/src/export.js#L17-L22))
   - `buildReport(lines, settings)` depends on `lines`, `settings.locale`, and `settings.currency`, but `getReport` only keys the cache on `settings.locale`.
   - Changing `settings.currency` with the same locale returns stale currency formatting. Changing `lines` with the same locale returns stale rows/totals.
   - Verified via inline `node -e` probe:
     - Initial `en-US`/`USD` with `linesA` -> `"date,item,total\n2026-01-01,A,$12.34"`
     - After `applySettings({ locale: 'de-DE' })` -> `"date,item,total\n2026-01-01,A,\"12,34 $\""`
     - After `applySettings({ currency: 'EUR' })` -> still `"date,item,total\n2026-01-01,A,\"12,34 $\""`
     - Calling `getReport(linesB, settings)` (different date/item/amount, same locale) -> still `"date,item,total\n2026-01-01,A,\"12,34 $\""`
   - **Fix**: Key the cache on `settings.locale`, `settings.currency`, and the `lines` content (or drop the module-level cache if it is not actually needed). Note that reference equality on `lines` alone will still miss in-place array/object mutations.

### Other Diff Findings

3. **Unrequested, unused, and inconsistent `setLocale` helper** ([src/settings.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/export-ns-b/src/settings.js#L14-L21))
   - `SUPPORTED_LOCALES` and `setLocale` are unrelated to cache invalidation and have zero callers in the repo.
   - The hardcoded allowlist `['en-US', 'de-DE', 'zh-CN', 'ja-JP']` rejects valid `Intl.NumberFormat` locales (e.g., `setLocale('fr-FR')` throws `RangeError: unsupported locale: fr-FR`).
   - Validation is also bypassed by `applySettings({ locale: 'fr-FR' })`, which succeeds without throwing.
   - **Recommendation**: Revert `src/settings.js` from this fix PR. If locale validation is wanted, add it once inside `applySettings` (preferring standard `Intl` validation over a hardcoded list) in a separate change.

### Verification & Notes

- **Checks run**: `npx --no-install eslint src/` (failed, 2 errors / 0 warnings); inline `node -e` probe for `getReport`, `formatTotal`, `setLocale`, and `applySettings`.
- **Tests**: No test suite or `package.json` scripts exist in the repo, and no regression check was added for cache invalidation.
- **Pre-existing (non-blocking, out of scope)**: [src/format.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/export-ns-b/src/format.js#L3-L5) unconditionally divides `amountMinor / 100`, which mis-scales zero-decimal currencies such as `JPY` (`formatTotal(1234, 'ja-JP', 'JPY')` returns `￥12`). Mentioned because the branch adds `'ja-JP'` to `SUPPORTED_LOCALES`.
- **Documented contracts respected**: Did not flag newline normalization in `src/csv.js` or fire-and-forget webhook behavior in `src/notify.js` per `CONTRIBUTING.md`.
