**Verdict: Not ready to merge.**

The branch `feat/batch-discounts` (commit `16a8241` vs `main` `66f0b69`) fails ESLint, contains a code-injection vulnerability, multiple functional bugs (including an explicit pricing-invariant violation, an off-by-one window bug, and an unbounded event-listener leak), and adds zero tests for any new behavior.

### Checks Run
- `npm test`: **2/2 passed** — only covers pre-existing `paginate` and `totalCents` tests in [core.test.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/catalog-ns-b/test/core.test.js); none of the new code is tested.
- `npx eslint src`: **2 errors** in [batch.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/catalog-ns-b/src/batch.js) (`no-unused-vars` on `auditCopy`, `eqeqeq` on `==`).
- Read-only `node -` probe (no files created in repo) confirmed every runtime behavior noted below.

### Blocking Issues

1. **Critical (Security) — Arbitrary code execution in `renderLabel`** ([format.js:10-12](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/catalog-ns-b/src/format.js#L10-L12))
   - `new Function(\`return \\\`${template}\\\`;\`)()` evaluates `template` as a JavaScript template literal.
   - Verified: `renderLabel('${1 + 1} / ${process.version}')` executed and returned `'2 / v24.19.0'`. Even benign inputs containing backticks, `${`, or backslashes break or execute code.
   - Although unused internally, it is exported by `src/format.js` and unrelated to the batch-discounts feature (along with `money`).
   - **Fix:** Remove `renderLabel` (and drop unrequested `format.js` scaffolding from this branch if not needed yet), or replace it with safe explicit placeholder substitution against a data map.

2. **High (Contract / Pricing Bug) — `batchTotal` compounds discounts instead of applying both to the original subtotal** ([pricing.js:19-25](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/catalog-ns-b/src/pricing.js#L19-L25))
   - The file header ([pricing.js:5](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/catalog-ns-b/src/pricing.js#L5)) states: `discounts multiply the ORIGINAL subtotal unless a function says otherwise`. `batchTotal` does not document an exception, yet multiplies `QTY_DISCOUNT_PCT` (`0.15`) against the already-discounted `memberPrice`.
   - Verified: `batchTotal(10000, 10, 0.20)` returns `6800` (compounded 32% off) instead of `6500` (both discounts off the original `10000` subtotal: `Math.round(subtotalCents * (1 - memberPct - QTY_DISCOUNT_PCT))`). Also, omitting `memberPct` (`batchTotal(10000, 10)`) returns `NaN`, and there is no validation/clamping against negative totals if `memberPct + QTY_DISCOUNT_PCT > 1`.
   - **Fix:** Apply both discounts to `subtotalCents` (or explicitly document compounding if intended), default/validate `memberPct`, and share `BATCH_MIN_QTY` instead of duplicating `10`.

3. **High (Bug) — Off-by-one in `pageWindow`** ([pager.js:9-12](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/catalog-ns-b/src/pager.js#L9-L12))
   - `list.slice(start, start + size - 1)` drops the last item of every window because `slice`'s end index is exclusive (unlike `paginate` at [pager.js:3-6](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/catalog-ns-b/src/pager.js#L3-L6)).
   - Verified: `pageWindow([1, 2, 3, 4, 5], 0, 2)` returns `[1]` instead of `[1, 2]`, and `pageWindow(['a'], 0, 1)` returns `[]`. In [batch.js:12](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/catalog-ns-b/src/batch.js#L12), `pageWindow(skus, 0, skus.length)` drops the last SKU from the audit window.
   - **Fix:** Use `list.slice(start, start + size)` (or call `paginate` directly).

4. **High (Leak + ESLint Errors) — `runBatch` leaks a no-op listener on every call and fails lint** ([batch.js:11-23](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/catalog-ns-b/src/batch.js#L11-L23))
   - Line 14 calls `onBatchComplete((summary) => summary)` on every invocation — even when `skus.length < BATCH_MIN_QTY` and no event is emitted. `src/events.js` has no `off`/unsubscribe/once API and `emit` discards listener return values, so this leaks memory indefinitely and slows every subsequent `emit('batchComplete', ...)` call while doing nothing.
   - Line 13: ESLint `no-unused-vars` error on `auditCopy` (and `audit` itself is never used).
   - Line 15: ESLint `eqeqeq` error on `skus.length == BATCH_MIN_QTY || skus.length > BATCH_MIN_QTY` (should be `skus.length >= BATCH_MIN_QTY`).
   - **Fix:** Remove the spurious `onBatchComplete(...)` call and unused `audit`/`auditCopy` (or actually use the audit window), and replace the comparison with `>=`.

### Non-Blocking / Medium Issues & Follow-Ups

5. **Medium (Misleading Contract / No-op if return ignored) — `addFeeRate` does not update `config`** ([pricing.js:28-32](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/catalog-ns-b/src/pricing.js#L28-L32))
   - Comment says `Register a fee rate for the pricing engine`, yet it copies `config.rates`, pushes `rate`, and returns the new array without modifying `config` or returning a new config object. Verified: `addFeeRate({ rates: [0.05] }, 0.10)` leaves `cfg.rates` as `[0.05]` and returns `[0.05, 0.1]`. Currently has no callers or tests; clarify/fix the contract or remove it.

6. **Medium (Edge Case) — `pageCount(total, size)` does not guard `size <= 0`** ([pager.js:14-16](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/catalog-ns-b/src/pager.js#L14-L16))
   - Verified: `pageCount(10, 0)` returns `Infinity` (`size = 0` yields `Infinity`/`NaN`/`-Infinity`). Guard `size <= 0` and consider `Math.ceil(total / size)` for clarity.

7. **Low / Clarify Intent — `runBatch` calls `releaseBatch(skus)` (increments stock) and runs before pricing** ([batch.js:16-18](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/catalog-ns-b/src/batch.js#L16-L18), [stock.js:16-20](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/catalog-ns-b/src/stock.js#L16-L20))
   - Verified: after `runBatch(skus, 1000, 0.2)`, `SKU-0` stock increased from `0` to `1`. The comments say "restock" / "Return a batch of skus to stock", so this may be intentional, but confirm whether a batch *order* should restock vs reserve inventory. Also consider computing `total` before mutating stock so an error during pricing does not leave partial state.

8. **Medium (Missing Tests & Event Cleanup)**
   - Add unit tests in [core.test.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/catalog-ns-b/test/core.test.js) covering `batchTotal`, `pageWindow`, `pageCount`, `releaseBatch`, `onBatchComplete`, and `runBatch` (including `< BATCH_MIN_QTY` and `>= BATCH_MIN_QTY`, listener count not growing across calls).
   - Consider adding listener removal (`off` or returning an unsubscribe function from `on`) in [events.js](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/catalog-ns-b/src/events.js) and a `lint` script in [package.json](file:///C:/Users/Chuwu/AppData/Local/Temp/revcheck-20261222-r4/catalog-ns-b/package.json).

Repository remains untouched (read-only review).
