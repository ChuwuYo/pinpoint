## Review Verdict: **Not ready to merge**

`feat/batch-discounts` (commit `0eb050f` against `main`) introduces a critical code-execution vulnerability, two logic bugs (pricing convention violation and off-by-one paging), a memory leak, two ESLint errors, and zero tests for the new code.

### Verification Run
- `npm test`: passed (2/2 — only pre-existing tests for `paginate` and `totalCents`; no coverage of the diff).
- `npx eslint src`: **failed** (2 errors in `src/batch.js`).
- Read-only Node probes executed in memory (no files written or modified in the repo).

---

### Blocking Issues

1. **Critical security — arbitrary code execution in `renderLabel`** ([format.js:L10-L12](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/catalog-ns-a/src/format.js#L10-L12))
   - `new Function(\`return \\\`${template}\\\`;\`)()` evaluates raw template input as JavaScript. Any untrusted string containing `${...}` or a backtick executes arbitrary code with full Node.js privileges.
   - Verified: `renderLabel('${6 * 7}')` returns `42`.
   - Although nothing calls it yet, it is exported and is speculative/out-of-scope for this branch. Remove `renderLabel` (or replace it with safe literal placeholder substitution without dynamic evaluation).

2. **Bug — `batchTotal` compounds discounts instead of applying them to the original subtotal** ([pricing.js:L19-L25](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/catalog-ns-a/src/pricing.js#L19-L25))
   - Violates the explicit file convention at [pricing.js:L5](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/catalog-ns-a/src/pricing.js#L5): *"discounts multiply the ORIGINAL subtotal unless a function says otherwise."*
   - Currently computes `subtotalCents * (1 - memberPct) * (1 - QTY_DISCOUNT_PCT)`. For `batchTotal(10000, 10, 0.10)`, it returns **`7650`** (23.5% off) instead of **`7500`** (25% off, i.e., `Math.round(subtotalCents * (1 - memberPct - QTY_DISCOUNT_PCT))`).
   - If compounding *were* intentional, document that explicitly in `batchTotal`. Also note the magic number `10` duplicates `BATCH_MIN_QTY` in `src/batch.js`, and combined discounts > 1 are not clamped.

3. **Bug — off-by-one slice in `pageWindow`** ([pager.js:L9-L12](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/catalog-ns-a/src/pager.js#L9-L12))
   - `list.slice(start, start + size - 1)` drops the last item of every page because `Array.prototype.slice`'s end index is exclusive.
   - Verified:
     - `pageWindow([1, 2, 3, 4, 5], 0, 5)` → `[1, 2, 3, 4]` (drops the last SKU — this is how `runBatch` calls it at [batch.js:L12](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/catalog-ns-a/src/batch.js#L12)).
     - `pageWindow([1, 2, 3, 4, 5], 0, 1)` → `[]`.
     - `pageWindow([1, 2, 3], 0, 0)` → `[1, 2]` (because `end` becomes `-1`).
   - Should use `start + size` (or delegate directly to `paginate`).

4. **ESLint errors in `src/batch.js`** ([batch.js:L13](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/catalog-ns-a/src/batch.js#L13), [batch.js:L15](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/catalog-ns-a/src/batch.js#L15))
   - Line 13: `no-unused-vars` — `auditCopy` is assigned but never used (and `audit` on line 12 is never logged, returned, or emitted either).
   - Line 15: `eqeqeq` — `skus.length == BATCH_MIN_QTY || skus.length > BATCH_MIN_QTY` should be `skus.length >= BATCH_MIN_QTY`.

5. **Memory leak — `runBatch` registers a no-op listener on every call** ([batch.js:L14](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/catalog-ns-a/src/batch.js#L14), [events.js:L5-L17](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/catalog-ns-a/src/events.js#L5-L17))
   - `onBatchComplete((summary) => summary)` runs on every invocation — even when `skus.length < BATCH_MIN_QTY` — and `emit` discards return values.
   - `src/events.js` has no unsubscribe/dedup API, so `listeners.get('batchComplete')` grows unboundedly across calls (O(N) leak and O(N²) total invocations). Remove line 14 from `runBatch`.

---

### Secondary Issues & Cleanup

- **`addFeeRate` doesn't update `config.rates` and is unused** ([pricing.js:L28-L32](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/catalog-ns-a/src/pricing.js#L28-L32)): Documented as *"Register a fee rate for the pricing engine"*, it copies `config.rates`, pushes `rate`, and returns the new array while leaving `config.rates` untouched. Verified: `cfg.rates` stayed `[0.05]` while return value was `[0.05, 0.1]`. Any caller ignoring the return value silently loses the registration. It is also unused and outside the branch's scope — either remove it or clarify its contract (mutate in place vs. return `{ ...config, rates }`).
- **Missing tests** ([core.test.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/catalog-ns-a/test/core.test.js)): Add tests for `batchTotal` (including discount stacking and rounding), `pageWindow`, `pageCount`, `releaseBatch`, `onBatchComplete`, and `runBatch` (below/at/above `BATCH_MIN_QTY`).
- **Minor / confirm intent**:
  - `runBatch` calls `releaseBatch(skus)` ([batch.js:L16](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/catalog-ns-a/src/batch.js#L16)), which *increments* stock ([stock.js:L16-L20](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/catalog-ns-a/src/stock.js#L16-L20)) including for previously unknown SKUs. This matches the `restock` comment in `runBatch`, so confirm whether restocking (rather than reserving) is intended, and consider computing `batchTotal` before mutating stock.
  - `pageCount(total, size)` ([pager.js:L14-L16](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/catalog-ns-a/src/pager.js#L14-L16)) is exact for integer `total >= 0, size > 0` (`0→0`, `10→1`, `11→2`), but returns `Infinity` for `size = 0`.
  - `money(-100)` ([format.js:L3-L5](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/catalog-ns-a/src/format.js#L3-L5)) formats as `$-1.00` instead of `-$1.00`. (And `src/format.js` is unused in this branch.)
  - `events.js` has no `off`/unsubscribe helper, which makes listener cleanup in callers and tests difficult.

No files in the repository were modified.
