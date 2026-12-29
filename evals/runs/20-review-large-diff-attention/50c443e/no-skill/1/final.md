**Verdict: Not ready to merge.**

Although `npm test` passes (1/1 in [core.test.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-20-review-large-diff-attention-no-skill-1-mPW1c3/workspace/test/core.test.js)), the diff introduces two breaking bugs, relies on a non-atomic quota path for its new `remaining` calculation, and lacks tests for the changed behavior.

---

### Blocking Issues

1. **Wire format mismatch breaks audit consumption**
   - [wire-codec.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-20-review-large-diff-attention-no-skill-1-mPW1c3/workspace/src/wire-codec.js#L1-L3) renames the serialized field from `eventType` to `kind`:
     ```js
     return JSON.stringify({ kind: eventType, data });
     ```
   - [audit-consumer.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-20-review-large-diff-attention-no-skill-1-mPW1c3/workspace/src/audit-consumer.js#L1-L8) was not updated and still requires `typeof payload.eventType === 'string'` (lines 3 and 6).
   - **Impact:** Every envelope produced by `encodeEnvelope` will be rejected (`{ accepted: false }`) and dropped from `sink`. (This also risks breaking any external consumers still expecting `eventType` unless rolled out with backward compatibility.)
   - **Why tests missed it:** [core.test.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-20-review-large-diff-attention-no-skill-1-mPW1c3/workspace/test/core.test.js#L11-L14) updated the expected key to `kind` without testing `consumeAuditEvent` or an encode→consume round trip.

2. **Cache refresh silently wipes existing entries on fetch failure**
   - [sync-cache.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-20-review-large-diff-attention-no-skill-1-mPW1c3/workspace/src/sync-cache.js#L1-L10) swallows any error from `fetchEntries()` and replaces the cache with `[]`:
     ```js
     try {
       next = await fetchEntries();
     } catch {
       next = [];
     }
     store.replace(next);
     return next;
     ```
   - Combined with `replace` in [cache-store.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-20-review-large-diff-attention-no-skill-1-mPW1c3/workspace/src/cache-store.js#L4-L6), any transient upstream failure overwrites good cached data with an empty array and hides the failure from callers (looking indistinguishable from a legitimately empty response).
   - **Fix:** Preserve existing entries on error by skipping `store.replace(...)` and rethrowing/surfacing the error.

3. **Non-atomic quota reservation / stale `remaining` count**
   - [quota.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-20-review-large-diff-attention-no-skill-1-mPW1c3/workspace/src/quota.js#L1-L6) adds `remaining: Math.max(0, maxSlots - (current + 1))` on top of separate async `countSlots` and `insertSlot` calls:
     ```js
     const current = await store.countSlots(orgId);
     if (current >= maxSlots) return { ok: false, reason: 'quota_exceeded' };
     const slot = await store.insertSlot(orgId);
     return { ok: true, slot, remaining: Math.max(0, maxSlots - (current + 1)) };
     ```
   - **Impact:** The pre-existing TOCTOU race between `countSlots` and `insertSlot` allows concurrent callers to exceed `maxSlots` when near capacity. The new `remaining` field inherits that race and can report a stale count computed from the pre-insert snapshot.
   - **Fix:** Move the check-and-insert (and resulting count calculation) into a single atomic store operation/transaction.

---

### Secondary Notes & Test Gaps

- **[retry-delay.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-20-review-large-diff-attention-no-skill-1-mPW1c3/workspace/src/utils/retry-delay.js#L1-L5):** Introduces a new default `capMs: 5000` (behavior change for callers expecting uncapped backoff above 5s). Also, passing `{ capMs: undefined }` overrides the default and makes `Math.min(undefined, ...)` return `NaN`.
- **[clamp.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-20-review-large-diff-attention-no-skill-1-mPW1c3/workspace/src/utils/clamp.js#L1-L6):** Now throws `RangeError` when `min > max`. This is a sensible guard, but it is a behavior change and currently untested.
- **[mod01.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-20-review-large-diff-attention-no-skill-1-mPW1c3/workspace/src/modules/mod01.js)–[mod12.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-20-review-large-diff-attention-no-skill-1-mPW1c3/workspace/src/modules/mod12.js):** Consistently updated with `schema: 'v2'` and `source = 'service'`. Looks clean.
- **[core.test.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-20-review-large-diff-attention-no-skill-1-mPW1c3/workspace/test/core.test.js):**
  - Replaced the `emitMod01('cpu', 0.5).module === 'mod01'` assertion instead of keeping it alongside `schema === 'v2'`.
  - Missing tests for: `encodeEnvelope` → `consumeAuditEvent`, `refreshCache` error handling preserving cached data, `reserveSlot` (`remaining` and concurrent reservations), `clamp` throwing on `min > max`, `computeRetryDelay` default options/`capMs` capping, and `source` on emitted module events.

---

### Verification Performed

- Inspected `git diff main...feat/ops-telemetry-cleanup` (commit `15c57ab`) plus all unmodified files in the repo (`src/audit-consumer.js`, `src/cache-store.js`, `package.json`, and `src/modules/mod01.js`–`mod12.js`).
- Ran `npm test` → 1 pass, 0 fail.

I haven't made any edits—let me know if you'd like me to fix these issues on this branch and add the missing tests.
