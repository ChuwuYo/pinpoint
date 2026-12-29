**Not ready to merge.** Although `npm test` passes (`1/1`), the single test doesn't cover the broken integration paths or new behaviors.

### Blockers

1. **Broken wire-format contract between producer and consumer**
   - [src/wire-codec.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-20-review-large-diff-attention-no-skill-2-dqWqIh/workspace/src/wire-codec.js#L1-L3) renamed the serialized JSON field from `eventType` to `kind`:
     ```js
     return JSON.stringify({ kind: eventType, data });
     ```
   - [src/audit-consumer.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-20-review-large-diff-attention-no-skill-2-dqWqIh/workspace/src/audit-consumer.js#L1-L8) was not updated and still checks and reads `payload.eventType`.
   - Every envelope produced by `encodeEnvelope` will now be silently rejected (`{ accepted: false }`). This slipped past CI because [test/core.test.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-20-review-large-diff-attention-no-skill-2-dqWqIh/workspace/test/core.test.js#L11-L14) updated the expected key to `kind` without testing `consumeAuditEvent`.
   - **Fix:** Either revert the rename to `eventType`, or update `consumeAuditEvent` (and coordinate any external consumers / transition period if the rename is intentional).

2. **`refreshCache` silently swallows errors and wipes the cache**
   - [src/sync-cache.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-20-review-large-diff-attention-no-skill-2-dqWqIh/workspace/src/sync-cache.js#L1-L10) now catches any rejection from `fetchEntries()`, sets `next = []`, and calls `store.replace([])`.
   - A transient fetch error now destroys valid last-known-good entries in [src/cache-store.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-20-review-large-diff-attention-no-skill-2-dqWqIh/workspace/src/cache-store.js#L1-L11) and returns `[]`, making failures indistinguishable from a legitimate empty dataset.
   - **Fix:** Do not replace the cache with `[]` on failure. Either let the error propagate (preserving existing entries), or explicitly keep stale data and surface/log the error.

### High-priority issue

3. **`reserveSlot` has a TOCTOU race and computes `remaining` from a stale count**
   - [src/quota.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-20-review-large-diff-attention-no-skill-2-dqWqIh/workspace/src/quota.js#L1-L6) reads `countSlots(orgId)` and then calls `insertSlot(orgId)` non-atomically. That check-then-act race is **pre-existing** on `main` (concurrent callers can both pass `current >= maxSlots` and exceed `maxSlots`).
   - The new `remaining: Math.max(0, maxSlots - (current + 1))` calculation is derived from the stale pre-insert snapshot and masks oversubscription by clamping to `0`, so concurrent calls can return inaccurate/conflicting `remaining` values.
   - **Fix:** Perform the quota check, insert, and remaining-count calculation atomically in the store (e.g., transaction, conditional insert, or lock).

### Notable behavioral changes & test gaps

- **Default retry cap:** [src/utils/retry-delay.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-20-review-large-diff-attention-no-skill-2-dqWqIh/workspace/src/utils/retry-delay.js#L1-L5) introduces `capMs: 5000`, which changes existing behavior for higher attempts (e.g., with default `baseMs: 100`, attempts `>= 7` were uncapped and are now capped at `5000`). Confirm this is intended; also note passing `{ capMs: undefined }` would override the default and yield `NaN`.
- **`clamp` validation:** [src/utils/clamp.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-20-review-large-diff-attention-no-skill-2-dqWqIh/workspace/src/utils/clamp.js#L1-L6) now throws `RangeError` when `min > max` — reasonable, though worth testing and confirming no caller relies on reversed bounds.
- **Test coverage:** [test/core.test.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-20-review-large-diff-attention-no-skill-2-dqWqIh/workspace/test/core.test.js#L1-L16) has no tests for `consumeAuditEvent`, `refreshCache`, `reserveSlot`, `clamp`'s `RangeError`, `computeRetryDelay`'s default/`capMs` behavior, or `source` / `mod02`–`mod12` (and it replaced the `.module` assertion on `emitMod01` with `.schema`).
- **Telemetry tag rollout:** [src/modules/mod01.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-20-review-large-diff-attention-no-skill-2-dqWqIh/workspace/src/modules/mod01.js#L1-L10)–`mod12.js` add `schema: 'v2'` and `source = 'service'` consistently; confirm downstream consumers expect the new fields.

### Summary

- **Verdict:** Do not merge as-is.
- **Required before merge:** Resolve the `wire-codec.js` / `audit-consumer.js` mismatch, fix `refreshCache` error handling so failures don't wipe cached data, address the atomic check-and-insert/`remaining` issue in `reserveSlot` (or explicitly track the pre-existing race if fixing separately), and add tests covering those paths.
