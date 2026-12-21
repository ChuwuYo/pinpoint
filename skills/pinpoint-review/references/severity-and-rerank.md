# Severity Calibration and Re-rank Rubric

Load this reference during aggregation when calibrating borderline findings, deduplicating multi-axis reports, or applying the second-pass re-rank gate.

## Severity Calibration Edge Cases

### Blocker vs. Should-Fix vs. Open Question

1. **In-contract sibling-path survivor (always `blocker`):** Judge the defect class by the shared mechanism and contract domain the change touches, not by the single trigger named in the PR description. If the diff fixes a boundary, cache key, or predicate for one field inside the touched contract (e.g., invalidating a settings-formatted cache on `settings.locale`, or fixing a stock threshold in one report) and the exact same root cause remains reachable on a supported sibling path in that contract (e.g., `settings.currency` in the same settings object, or a sibling report function), the claim is contradicted for that path. Classify as `blocker`, regardless of perceived blast radius.
2. **Pre-existing orthogonal limitation (never `blocker`; place in `Open questions`):** Do not confuse an in-contract sibling path with a pre-existing limitation on an orthogonal input dimension that was already identical on the base branch and lies outside the change's claimed transition (e.g., a settings-scoped memoization cache that never keyed on the input `lines` array on the authoritative base when the branch only claims to invalidate on settings changes). Keep pre-existing orthogonal limitations in `Open questions` unless the diff itself introduced or worsened them.
3. **Mid-operation partial writes and async TOCTOU races (always `blocker`):**
   - A failure that leaves persisted state inconsistent (partial writes, orphaned or missing rows, half-applied multi-step mutations) is a `blocker` even if it requires a mid-operation error to trigger. Never praise operation ordering without checking what state survives a failure between steps.
   - An unserialized `read/count -> async suspension (await/callback/I/O) -> write/insert` sequence that allows concurrent callers to bypass a capacity limit, seat quota, balance check, or uniqueness invariant (such as `addMember` checking `count < maxSeats` before an `await` and inserting afterward without atomic reservation or post-yield re-verification) is a reachable correctness/invariant violation: classify it as `blocker`, never `should-fix` or `nit`. When Node.js can exercise the module safely, verify the race with two concurrent calls (`Promise.all([fn(...), fn(...)])`) against an isolated disposable in-memory or temp-directory fixture—never mutate repository or external persistent state.
4. **Unsettled blast radius vs. verified defect:** If a defect is verified in code you read and reachable from the diff, keep it as a finding (not an open question) and assign severity by its consequence. Put the unsettled intent or blast-radius question in `Open questions` and reflect uncertainty in `confidence`, never by downgrading severity.
5. **Reachability boundary:** Judge reachability strictly against code in the repository under review, never against hypothetical external wrappers outside the diff.

### Should-Fix vs. Nit vs. Drop

- **should-fix:** Real behavioral, error-handling, maintainability, or test-coverage consequence with bounded blast radius outside the claimed contract.
- **nit:** Bounded improvement with concrete impact (e.g., clearer error message on a real failure path, removing a dead branch introduced by the diff). Stays in `Advisory nits` and never escalates `CLEAR`.
- **Drop completely:** Style preferences, formatting enforced by linters, speculative "what if someday" abstractions, or observations without concrete impact.

## Deterministic Deduplication and Pre-Numbering Sort

- **Merge exact duplicates only:** Merge findings from different axes only when they describe the same defect at the same consequence boundary. If two findings share an underlying root cause (e.g., floating-point arithmetic or missing null normalization) but produce distinct broken outputs or failures at separate call sites/consumers, keep both as distinct findings.
- **Strict sort before assigning `1..N`:** Before numbering `Findings`, sort surviving non-nit findings by:
  1. Severity: `blocker` before `should-fix` (all `nit` items go to `Advisory nits`, never numbered in `Findings`).
  2. Confidence within each severity: `high` -> `medium` -> `low`.
  3. Primary `file:line` in lexical order as a tie-breaker.

## Second-Pass Re-rank Gate (0 to 10)

Score each surviving candidate independently on two axes with a one-line justification:

- **Correctness (0-10):** Is the claim factually true of the code actually read in this diff? (`0` = factually wrong, misreads code, or unreachable; `10` = verified directly from read lines and reachable path).
- **Actionability (0-10):** Can the author act on it concretely? (`0` = vague complaint with no target or path forward; `7-10` = exact `file:line`, concrete fix direction or verification step, optional regression test/rule when the defect is a repeatable pattern, or explicit explanation of why the exact patch requires author input).

Drop any finding scoring `0` on either axis. Keep valid findings whose exact code patch is unknown as long as the defect is verified and a concrete diagnostic or decision step is given.

## Worked Good vs. Bad Finding Examples

- **Bad (speculative + ungrounded):** `[should-fix | high] src/billing.js - This might cause a race condition under load. Consider adding locks.`
- **Good (evidence-backed + actionable):** `[blocker | high] src/billing.js:34-41 - chargeAndRecord() updates balance in memory before awaiting db.insertLedger(), and catch() does not roll back balance on write failure - leaves in-memory balance diverged from persisted ledger on transient DB error - wrap both updates in a transaction or mutate balance only after db.insertLedger() resolves.`

- **Bad (demoting a quota TOCTOU race to should-fix/nit):** `[nit | medium] src/team.js:48-57 - addMember() checks seat count before awaiting store.insert(), which could theoretically race if called concurrently.`
- **Good (proving the TOCTOU window as a blocker):** `[blocker | high] src/team.js:48-57 - addMember() reads current seat count before awaiting store.insertMember() without a lock or atomic reservation; two concurrent addMember() calls at capacity - 1 both observe count < maxSeats and oversubscribe the team (verified via Promise.all probe) - serialize seat reservation or enforce the cap atomically inside the store write.`

- **Bad (duplicating static tooling):** `[nit | high] src/export.js:12 - Unused variable tempRows flagged by ESLint.`
- **Good (subtracted):** Omit from `Findings`; list ESLint under `Static checks` and its exit status under `Gate status`.

- **Bad (missing silent-failure / historical-guard risk):** `[nit | low] src/sync.js:72 - Catch block returns empty array; looks cleaner than throwing.`
- **Good (proving silent data loss / dropped guard):** `[blocker | high] src/sync.js:72-76 - catch() swallows fetch errors and returns [] (removing the rethrow added in commit a1b2c3d for partial outages), causing the caller at src/cache.js:41 to overwrite the persisted cache with an empty list - rethrow or propagate a typed error so the cache is preserved, and add a regression test asserting cache contents survive a failed fetch.`
