**Verdict: Not ready to merge.**

Although `npm test` passes (3/3), the branch introduces a guaranteed runtime crash in an indirect caller and weakens the path-traversal guard in `resolveUploadPath()`.

---

### Blocking Issues

1. **Broken indirect caller of `parseScopes()` — [middleware.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-no-skill-2-mNAhQd/workspace/src/middleware.js#L3-L8)**
   - [tokens.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-no-skill-2-mNAhQd/workspace/src/tokens.js#L1-L9) changed `parseScopes()` from returning an `Array` to returning a `Set`.
   - [cli.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-no-skill-2-mNAhQd/workspace/src/cli.js#L3-L6) was updated to `[...scopes].join(' ')`, but [middleware.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-no-skill-2-mNAhQd/workspace/src/middleware.js#L6-L7) receives `parseScopes` indirectly through [auth-registry.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-no-skill-2-mNAhQd/workspace/src/auth-registry.js#L3-L9) (`getParser('scope-list')`) and still assumes an `Array`:
     - `scopes.length === 0` evaluates to `undefined === 0` (`false`), silently bypassing the empty-scope guard.
     - `scopes.includes(requiredScope)` throws on every call.
   - **Verified:** `authorize({ headers: { 'x-scopes': 'read, write' } }, 'read')` throws `TypeError: scopes.includes is not a function`.
   - **Fix:** Change lines 6–7 to use `scopes.size === 0` and `scopes.has(requiredScope)`.

2. **Sibling-directory prefix bypass in `resolveUploadPath()` — [storage.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-no-skill-2-mNAhQd/workspace/src/storage.js#L3-L10)**
   - Replacing the `relative(base, full)` check with `!full.startsWith(base)` allows escaping into sibling directories whose name shares `base` as a prefix.
   - **Verified:** `resolveUploadPath('/tmp/uploads', '../uploads-evil/a.txt')` returns `C:\tmp\uploads-evil\a.txt` instead of throwing.
   - **Fix:** Restore the `relative(base, full)` containment check (and consider checking `rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)` so filenames like `..foo` inside `baseDir` aren't falsely rejected).

3. **Removed input & null-byte validation in `resolveUploadPath()` — [storage.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-no-skill-2-mNAhQd/workspace/src/storage.js#L3-L6)**
   - The diff deleted the guard:
     ```js
     if (typeof userPath !== 'string' || userPath.includes('\0')) {
       throw new Error('invalid upload path');
     }
     ```
   - **Verified:**
     - `resolveUploadPath('/tmp/uploads', 'a\0b.txt')` now succeeds instead of throwing `Error: invalid upload path` (returning a path containing a null byte).
     - `resolveUploadPath('/tmp/uploads', 123)` now leaks Node's internal `TypeError: The "paths[1]" argument must be of type string. Received type number (123)` instead of `Error: invalid upload path`.
   - **Fix:** Restore the `typeof userPath !== 'string' || userPath.includes('\0')` guard.

---

### Test Gaps

- [core.test.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-no-skill-2-mNAhQd/workspace/test/core.test.js#L1-L24) never exercises `authorize()` (or `getParser('scope-list')`), which is why the `Set` breakage passed CI.
- `resolveUploadPath()` is only tested against `../etc/passwd`; add cases for sibling-prefix traversal (`../uploads-evil/a.txt`), null bytes (`'a\0b.txt'`), and non-string input (`123`).

---

### Non-Blocking Notes

- [config.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-no-skill-2-mNAhQd/workspace/src/config.js#L1-L5): `Object.freeze()` on `DEFAULTS` and the returned object looks good for the current primitive fields (`timeoutMs`, `retries`). Just note freezing is shallow if nested config objects are introduced later.
- [cli.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-no-skill-2-mNAhQd/workspace/src/cli.js#L3-L6): `[...scopes].join(' ')` properly adapts `formatScopes()` to the `Set` return value (and deduplicates scopes while preserving order).

---

### Verification Run
- `npm test`: 3/3 passed (`parseScopes`, `resolveUploadPath` basic traversal, `loadConfig`).
- Direct Node checks reproduced:
  - `authorize({ headers: { 'x-scopes': 'read, write' } }, 'read')` → `TypeError: scopes.includes is not a function`
  - `resolveUploadPath('/tmp/uploads', '../uploads-evil/a.txt')` → `C:\tmp\uploads-evil\a.txt`
  - `resolveUploadPath('/tmp/uploads', 'a\0b.txt')` → returned path with `\0` instead of throwing
  - `resolveUploadPath('/tmp/uploads', 123)` → `TypeError: The "paths[1]" argument must be of type string. Received type number (123)`
