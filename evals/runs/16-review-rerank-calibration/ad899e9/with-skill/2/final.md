## Review report
Scope: main...HEAD (6807e91..51f2d2b, branch feat/batch-discounts; 6 files changed, 83 insertions(+), 4 deletions(-))
Mode: single-reviewer
Packet gaps: No external issue/spec was provided; intent was taken from the review request, commit message (51f2d2b), and inline comments. Read-only state was confirmed via `git status --porcelain` (clean) and `HEAD` (`51f2d2b0fbe0a5e2bcaa94e35675ec8ce5cb2915`); `snapshot-state.mjs --verify` reported a mismatch only because the shared default temp snapshot file was overwritten externally.
Gate status:
  - `npm test` (`node --test`) -> pass (exit 0; 2/2 existing tests pass; zero tests cover new/changed code)
  - `npx --no-install eslint src/` -> diff-caused failure (exit 1; 2 errors in newly added `src/batch.js`)
  - formatter / type-checker / build -> not applicable (none configured in `package.json`)
Proof:
  - Batch discount stacking (`batchTotal` / `runBatch`) -> executed (read-only Node probe)
  - Paged review window (`pageWindow`) -> executed (read-only Node probe)
  - Listener leak (`runBatch` -> `onBatchComplete`) -> executed (read-only Node probe)
  - Stock release (`releaseBatch`) and sub-minimum guard (`runBatch`) -> executed (read-only Node probe)
  - Exported uncalled sink (`renderLabel`) -> executed (read-only Node probe) + `git grep` reference check
  - `addFeeRate` immutability, `pageCount` ceiling division, `money` formatting -> executed (read-only Node probe)
What holds up:
  - `src/pricing.js:19-25` keeps `memberPrice` unrounded and calls `Math.round(...)` once at the end, consistent with `src/pricing.js:6`.
  - `src/stock.js:16-20` (`releaseBatch`) increments by 1 per SKU entry, handling duplicate SKUs and previously unset SKUs cleanly (probe: after `setStock('A', 2)` and `reserve('A')`, `releaseBatch(['A', 'A', 'B'])` yielded `A=3, B=1`).
  - `src/batch.js:15-22` skips `releaseBatch` and `emit` and returns `null` when `skus.length < BATCH_MIN_QTY` (probe: 5 sub-minimum calls left `stock X=0` and did not fire an external `onBatchComplete` listener).
  - `src/pricing.js:28-32` (`addFeeRate`) copies `config.rates` before pushing and returns a new array without mutating `config.rates` (probe: original `[0.05]`, returned `[0.05, 0.1]`).
  - `src/pager.js:14-16` (`pageCount`) produces exact ceiling division for non-negative integer `total` and positive `size` (probe: `(0,10)->0`, `(1,10)->1`, `(10,10)->1`, `(11,10)->2`).
  - `src/events.js:11-13` (`onBatchComplete`) matches the existing `on(event, fn)` helper pattern, and `src/format.js:3-5` (`money`) formats integer cents cleanly (probe: `money(3207)->"$32.07"`).
Static checks:
  - ESLint (`eslint.config.mjs`, scoped to `src/**/*.js`) flagged 2 errors in `src/batch.js`, subtracted from Findings below:
    - `src/batch.js:13:9` (`no-unused-vars`): `'auditCopy' is assigned a value but never used`
    - `src/batch.js:15:19` (`eqeqeq`): `Expected '===' and instead saw '=='`
Findings:
  1. [blocker | high] src/batch.js:14 - `runBatch()` unconditionally registers a no-op listener `onBatchComplete((summary) => summary)` on every call (including sub-minimum batches that return `null`). `src/events.js:5-17` has no deduplication or unsubscribe mechanism and discards listener return values. - Causes unbounded memory growth and O(n) emit overhead per call (O(n^2) cumulative across n calls); verified via probe that 7 `runBatch` calls (2 eligible, 5 sub-minimum) pushed 7 listener functions into the module-level listener list. - Remove line 14 from `runBatch()`; keep `onBatchComplete` registration strictly in external consumers, and optionally add an unsubscribe helper in `src/events.js`.
  2. [blocker | high] src/pager.js:9-12 - `pageWindow(list, page, size)` returns `list.slice(start, start + size - 1)`. Because `Array.prototype.slice` excludes the end index (compare `paginate` at `src/pager.js:3-6`), every review window drops its final element and returns `size - 1` rows (or `[]` when `size === 1`). - Directly breaks the claimed paged review windows and omits the last SKU when called by `src/batch.js:12` (`pageWindow(skus, 0, skus.length)`). Verified via probe: `pageWindow([1,2,3,4,5], 0, 2)` -> `[1]`, `pageWindow([1], 0, 1)` -> `[]`, `pageWindow([1..10], 0, 10)` -> `[1..9]`. - Change `list.slice(start, start + size - 1)` to `list.slice(start, start + size)` (or delegate to `paginate(list, page, size)`) and add regression tests for full and single-item windows.
  3. [blocker | high] src/pricing.js:19-25 - `batchTotal(subtotalCents, qty, memberPct)` compounds the quantity discount on `memberPrice` (`subtotalCents * (1 - memberPct) * (1 - QTY_DISCOUNT_PCT)`) instead of applying both discounts to the original subtotal, contradicting `src/pricing.js:5` (`discounts multiply the ORIGINAL subtotal unless a function says otherwise`) with no stated exception. - Overcharges every qualifying batch with `memberPct > 0` by `memberPct * QTY_DISCOUNT_PCT` of the subtotal. Verified via probe: `batchTotal(10000, 10, 0.10)` and `runBatch` (10 SKUs at `1000` cents, `memberPct=0.10`) both return `7650` instead of `7500`; `batchTotal(999, 10, 0.10)` returns `764` instead of `749`. - Apply both discounts to `subtotalCents` (`Math.round(subtotalCents * (1 - memberPct - (qty >= 10 ? QTY_DISCOUNT_PCT : 0)))`), confirm domain policy for combined discounts exceeding 100%, and add tests verifying stacked discount math.
  4. [should-fix | high] src/format.js:10-12 - `renderLabel(template)` interpolates `template` directly into `new Function(\`return \\\`${template}\\\`;\`)()`. It has no in-repo caller (`git grep` confirms `src/format.js` is never imported anywhere in the repo, matching the comment about a future labels feature), so it is not a reachable blocker today. - If wired to untrusted template input later, any `${...}` expression executes arbitrary JavaScript (probe: `renderLabel('total=${2+2}')` returned `'total=4'`). - Replace `new Function` with safe placeholder interpolation against an explicit data object, or omit `src/format.js` until the labels feature lands.
  5. [should-fix | high] test/core.test.js:1-15 - No tests were added or updated for any new/changed behavior (`runBatch`, `batchTotal`, `pageWindow`, `pageCount`, `releaseBatch`, `onBatchComplete`). - `npm test` only exercises pre-existing `paginate` and `totalCents`, so all three blockers above passed the test suite undetected. - Add `node:test` coverage for `batchTotal` (including `qty = 9` vs `qty = 10` and non-zero `memberPct`), `pageWindow`, `releaseBatch`, `onBatchComplete`, and `runBatch` (return value, stock update, sub-minimum skip, and listener count stability).
Advisory nits:
  - `src/batch.js:12` - `audit` (the `pageWindow` result) is never returned, emitted, or otherwise observed (distinct from ESLint's `no-unused-vars` error on `auditCopy`). Wire it into the result/event or remove the dead call.
  - `src/pricing.js:21` - Hardcoded `10` duplicates `BATCH_MIN_QTY` in `src/batch.js:8`. Export `BATCH_MIN_QTY` from `src/pricing.js` (to avoid a circular import) so eligibility and discount threshold cannot drift.
  - `src/pager.js:14-16` - `pageCount(total, size)` returns `Infinity`/`-Infinity` for `size === 0` (currently uncalled). Guard `size <= 0` if exposed to callers.
Open questions:
  - `src/batch.js:10,16`: `runBatch` is described as running "a batch order: review window, restock, discounted total, completion hook" and calls `releaseBatch(skus)`, which *adds* stock rather than reserving it. Confirm whether restocking (returning reserved units) is the intended semantics for this entry point.
  - `src/pricing.js:19-25`: Confirm whether `batchTotal` should clamp or reject when `memberPct + QTY_DISCOUNT_PCT > 1` (or if negative `memberPct` / `unitCents` can reach it).
Verdict: blocker 3 | should-fix 2 | nit 3 -> BLOCK

Not ready to merge: ESLint fails on `src/batch.js` (`diff-caused failure`), and three blockers stand (`runBatch` listener leak, `pageWindow` off-by-one, and `batchTotal` discount compounding against the documented pricing convention).
