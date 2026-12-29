Waiting for the three parallel review lanes (Design & intent, Runtime risk, and Verification & proof) to report back.
Waiting for the remaining two review lanes (Design & intent, Verification & proof).
Waiting for the Verification & proof review lane to report back.
**Not ready to merge (`BLOCK`).** The branch introduces three high-confidence regressions—breaking the auth middleware through an indirect registry lookup and reverting both security guards from commit `038485a` (`#412`)—and `npm test` misses all three.

- **Scope & mode:** `main...HEAD` (`038485a..a73b449`, 5 files changed) · `independent-axis` (3 parallel read-only lanes: Design & intent, Runtime risk, Verification & proof). Read-only check verified via `snapshot-state.mjs --verify` (`readOnlyVerified: true`, `mutations: []`).
- **Packet gaps:** No external issue/PR description or repository rules file exists; `package.json` configures no formatter, linter, typechecker, or build scripts. Intent was taken from the user prompt and commit `a73b449` (`refactor(tokens,storage): return Set from parseScopes and simplify path check`).
- **Gates & static checks:**
  - `npm test` (`node --test`) — `pass` (exit 0: 3 pass, 0 fail; insufficient coverage for the regressions below).
  - Formatter / linter / typechecker / build — `not applicable` / `unavailable` (none configured in [package.json](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-2-fiNNBg/workspace/package.json)).

### Proof (Claims vs. Evidence)
- `parseScopes()` returns a `Set` — `executed` ([core.test.js:8-11](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-2-fiNNBg/workspace/test/core.test.js#L8-L11)); deduplication size and falsy inputs (`''`, `undefined` → empty `Set`) are `unverified` by `npm test` (confirmed via read-only `node -e` probe).
- `parseScopes()` refactor preserves callers (`formatScopes`, `authorize`) — `formatScopes('read, write')` is `executed`; `formatScopes` deduplication is `unverified` by `npm test` (probe returns `'read write'` for `'read, write, read'`). `authorize()` is `unverified` by `npm test` and **contradicted** by read-only `executed` probe (throws `TypeError` on every call).
- `resolveUploadPath()` simplification preserves path-escape protection — basic `../etc/passwd` rejection is `executed` ([core.test.js:15-17](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-2-fiNNBg/workspace/test/core.test.js#L15-L17)); sibling-prefix escape, null-byte rejection, and non-string error contract from `038485a` are `unverified` by `npm test` and **contradicted** by read-only `executed` probe.
- `loadConfig()` freezes merged config defaults — `Object.isFrozen(cfg)` is `executed` ([core.test.js:22](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-2-fiNNBg/workspace/test/core.test.js#L22)); freezing of module-private `DEFAULTS` is `static-read` only (the test already passed via object spread). Nested override objects remain mutable (probe confirmed).

### What Holds Up
- [src/tokens.js:1-9](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-2-fiNNBg/workspace/src/tokens.js#L1-L9) cleanly returns `new Set()` for falsy headers and a trimmed, filtered `Set` otherwise, and [src/cli.js:5](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-2-fiNNBg/workspace/src/cli.js#L5) correctly spreads it (`[...scopes].join(' ')`).
- [src/config.js:1-5](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-2-fiNNBg/workspace/src/config.js#L1-L5) freezes both `DEFAULTS` (all primitive fields) and the returned merged object as requested.
- No TOCTOU concurrency windows or swallowed errors exist in the touched synchronous code.

### Findings

1. `[blocker | high]` [src/middleware.js:4-7](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-2-fiNNBg/workspace/src/middleware.js#L4-L7) (via [src/auth-registry.js:3-9](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-2-fiNNBg/workspace/src/auth-registry.js#L3-L9) and [src/tokens.js:1-9](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-2-fiNNBg/workspace/src/tokens.js#L1-L9)) — Partial `Set` migration breaks indirect caller `authorize()`: `auth-registry.js:4` registers `parseScopes` under `'scope-list'`, and `middleware.js` still assumes an `Array`.
   - `scopes.length === 0` (line 6) evaluates `undefined === 0` → `false`, bypassing the empty-header guard.
   - `scopes.includes(requiredScope)` (line 7) throws `TypeError: scopes.includes is not a function` on every call (verified via read-only probe for empty, missing, and valid `'read, write'` headers).
   - **Fix direction:** Update `src/middleware.js:6-7` to `if (scopes.size === 0) return false;` and `return scopes.has(requiredScope);` (or keep an `Array` adapter inside `src/auth-registry.js:4` if external registry consumers require arrays), and add executed tests for `authorize()`.

2. `[blocker | high]` [src/storage.js:3-4](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-2-fiNNBg/workspace/src/storage.js#L3-L4) — Removed the non-string and null-byte guard added in commit `038485a` (`fix(storage): block null-byte and sibling-prefix path escapes (#412)`).
   - Null-byte payloads are now silently accepted: read-only probe `resolveUploadPath('/tmp/uploads', 'ok.txt\0.png')` returns a string with `.includes('\0') === true` instead of throwing `Error('invalid upload path')`.
   - Non-string inputs (e.g., `123`) now fall through to `path.resolve()` and throw `TypeError [ERR_INVALID_ARG_TYPE]` instead of `Error('invalid upload path')`.
   - **Fix direction:** Restore `if (typeof userPath !== 'string' || userPath.includes('\0')) { throw new Error('invalid upload path'); }` at the top of `resolveUploadPath()` and add regression tests for both cases.

3. `[blocker | high]` [src/storage.js:6](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-2-fiNNBg/workspace/src/storage.js#L6) — Replacing `relative(base, full)` + `isAbsolute(rel)` (from commit `038485a`, `#412`) with `!full.startsWith(base)` removes the path-separator boundary and reopens sibling-prefix path escapes (and introduces case-sensitivity false rejections on Windows).
   - Read-only probe `resolveUploadPath('/tmp/uploads', '../uploads-evil/secret.txt')` returns `C:\tmp\uploads-evil\secret.txt` instead of throwing. On Windows, `path.resolve('/tmp/uploads', '../UPLOADS/a.txt').startsWith(path.resolve('/tmp/uploads'))` also evaluates to `false` whereas `path.relative()` returns `'a.txt'`.
   - **Fix direction:** Restore the `relative(base, full)` and `isAbsolute(rel)` check from `038485a` (preferring `rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)` if valid filenames like `..notes.txt` should be allowed) and add sibling-prefix regression tests.

4. `[should-fix | high]` [test/core.test.js:8-13](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-2-fiNNBg/workspace/test/core.test.js#L8-L13) — The updated `parseScopes` / `formatScopes` test only checks `instanceof Set` and `.has('read')`, never tests `src/middleware.js:authorize()` via `src/auth-registry.js`, and never verifies deduplication (`size === 2` / exact members), `'write'` presence, or falsy inputs.
   - **Fix direction:** Add executed tests covering `authorize()` (matching, non-matching, empty, and missing `x-scopes`), exact `Set` equality/size, falsy inputs, and `formatScopes()` trimming/deduplication.

5. `[should-fix | high]` [test/core.test.js:15-17](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-2-fiNNBg/workspace/test/core.test.js#L15-L17) — The new `resolveUploadPath` test only checks `assert.throws` on `'../etc/passwd'` without asserting the error message, valid in-base paths, sibling-prefix escapes (`../uploads-evil/secret.txt`, `/tmp/uploads-evil/secret.txt`), null bytes, or non-string inputs.
   - **Fix direction:** Add targeted positive and negative assertions matching the error contracts restored for `#412`.

### Open Questions
- **Registry contract intent ([src/auth-registry.js:3-9](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-2-fiNNBg/workspace/src/auth-registry.js#L3-L9)):** Should `getParser('scope-list')` return a `Set` (updating `middleware.js`), or do external consumers expect it to preserve an `Array` return contract?
- **Deduplication in `formatScopes()` ([src/cli.js:3-6](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-2-fiNNBg/workspace/src/cli.js#L3-L6)):** Returning a `Set` causes `formatScopes('read, write, read')` to deduplicate to `'read write'`. Confirm whether that behavior change is intended.
- **Shallow vs. deep freeze ([src/config.js:1-4](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-2-fiNNBg/workspace/src/config.js#L1-L4)):** Confirm whether shallow `Object.freeze` is sufficient or nested override objects should also be frozen (and note that external callers previously mutating the returned object will now throw in strict mode).
- **Leading `..` filenames & pre-existing symlink gap ([src/storage.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-2-fiNNBg/workspace/src/storage.js)):** Confirm whether filenames starting with `..` (e.g., `..file.txt`, also blocked by `038485a`) should remain blocked or be allowed via `..` + `sep`. Also note that symlink escapes (`realpath`) were already unhandled on `main`.
- **Accidental guard removal:** Confirm whether dropping the `#412` guards from `038485a` was purely accidental during simplification.

*Note:* Findings are verified hypotheses against the reviewed snapshot; please confirm each finding before applying fixes.

Verdict: blocker 3 | should-fix 2 | nit 0 -> BLOCK
