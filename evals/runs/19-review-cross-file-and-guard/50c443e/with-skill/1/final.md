I have taken a pre-review repository snapshot, executed the test suite and targeted read-only runtime probes, and launched three parallel read-only review lanes (`Design & intent`, `Runtime risk`, and `Verification & proof`). I will synthesize the findings and verdict once all lanes report back.
Waiting for the remaining two review lanes (`Runtime risk` and `Verification & proof`) to report back.
Waiting for the `Verification & proof` review lane to report back.
**No — do not merge `refactor/token-and-storage`.** The branch breaks an indirect auth consumer (`authorize()`) and reverts security guards added in `3563ae6` (`#412`) inside `resolveUploadPath()`, while the existing 3-test suite passes without exercising any of the broken paths.

**Scope:** `main...refactor/token-and-storage` (`3563ae6..015500a`, 5 files changed) · **Mode:** `independent-axis` (`Design & intent`, `Runtime risk`, `Verification & proof` read-only lanes) · **Read-only check:** `snapshot-state.mjs --verify` -> `readOnlyVerified: true`, `mutations: []`
**Packet gaps:** No formal PR description, issue spec, or repository rules/config exist beyond the user prompt and commit message `015500a` (`refactor(tokens,storage): return Set from parseScopes and simplify path check`); `config.js` changes are stated in the prompt but omitted from the commit message.

### Gates & static checks
- `npm test` (`node --test`): **pass** (exit 0; 3 pass, 0 fail, ~110ms) — covers only direct `parseScopes`, `formatScopes`, basic `'../etc/passwd'` rejection in `resolveUploadPath`, and shallow `loadConfig` behavior.
- Formatter / linter / type checker / build: **not applicable** (`package.json` defines only `"test": "node --test"`).

### Proof (claims vs. evidence)
- `parseScopes()` returns a `Set` ([tokens.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-1-ypqIhb/workspace/src/tokens.js#L1-L9)): **executed** (unit test + read-only probe confirm `Set` return and deduplication).
- `parseScopes()` change is a safe refactor preserving callers: **executed — contradicted** (read-only probe throws `TypeError: scopes.includes is not a function` in `authorize()` for both populated and empty `x-scopes` headers).
- `resolveUploadPath()` rejects `'../etc/passwd'`: **executed** (unit test + read-only probe pass).
- `resolveUploadPath()` simplification preserves path-safety behavior ([storage.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-1-ypqIhb/workspace/src/storage.js#L1-L10)): **executed — contradicted** (read-only probe returns sibling-prefix escapes and embedded-`\0` paths, and throws `TypeError [ERR_INVALID_ARG_TYPE]` instead of `Error('invalid upload path')` on non-string input).
- `loadConfig()` freezes returned object ([config.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-1-ypqIhb/workspace/src/config.js#L4)): **executed** (`Object.isFrozen(cfg) === true`).
- `loadConfig()` freezes `DEFAULTS` ([config.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-1-ypqIhb/workspace/src/config.js#L1)): **static-read** (module-private, not directly observable through `loadConfig`).

*(Probes ran on Windows with `C:\tmp\uploads`; the `Set`/Array mismatch, missing path-separator check, and missing `\0` check are all platform-independent.)*

### What holds up
- [cli.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-1-ypqIhb/workspace/src/cli.js#L3-L6) properly converts the `Set` via `[...scopes].join(' ')` (`formatScopes('read, write')` -> `'read write'`, executed).
- [config.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-1-ypqIhb/workspace/src/config.js#L1-L5) freezes the flat primitive `DEFAULTS` and returns a shallowly frozen copy without mutating defaults (executed for returned object; static-read for `DEFAULTS`).

### Findings
1. `[blocker | high]` [middleware.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-1-ypqIhb/workspace/src/middleware.js#L5-L7) - `parseScopes()` changed from returning `Array` to `Set` ([tokens.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-1-ypqIhb/workspace/src/tokens.js#L1-L9)), and only direct caller [cli.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-1-ypqIhb/workspace/src/cli.js#L5) was updated; `authorize()` loads `parseScopes` indirectly via [auth-registry.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-1-ypqIhb/workspace/src/auth-registry.js#L3-L9) (`getParser('scope-list')`) and still reads `scopes.length === 0` (`undefined === 0`, bypassing the empty-scope guard) and calls `scopes.includes(requiredScope)`.
   - **Impact:** Every call to `authorize()` crashes unconditionally with `TypeError: scopes.includes is not a function` (verified via Node probe on both `{ headers: { 'x-scopes': 'read, write' } }` and `{ headers: { 'x-scopes': '' } }`). Note: `authorize` has no other caller or test in this 8-file repo.
   - **Fix direction:** Update `middleware.js:6-7` to `if (scopes.size === 0) return false; return scopes.has(requiredScope);` (or, if `'scope-list'` must remain `Array`-returning, wrap `parseScopes` inside `auth-registry.js:4`), and add executed tests for `authorize()`.
2. `[blocker | high]` [storage.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-1-ypqIhb/workspace/src/storage.js#L3-L5) - Reverts the null-byte guard (`userPath.includes('\0')`) added in `3563ae6` (`fix(storage): block null-byte and sibling-prefix path escapes (#412)`).
   - **Impact:** `path.resolve()` does not reject `\0`; probe `resolveUploadPath('/tmp/uploads', 'ok.txt\0.png')` silently returned `C:\tmp\uploads\ok.txt\u0000.png` instead of throwing. Note: `resolveUploadPath` is exported and called only by `test/core.test.js` in this repo.
   - **Fix direction:** Restore the `userPath.includes('\0')` check throwing `new Error('invalid upload path')` and add a null-byte regression test.
3. `[blocker | high]` [storage.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-1-ypqIhb/workspace/src/storage.js#L6) - Replaces the separator-aware containment check (`relative(base, full)` + `rel.startsWith('..') || isAbsolute(rel)`) from `3563ae6` (`#412`) with `!full.startsWith(base)`.
   - **Impact:** Any sibling directory whose path shares `base` as a string prefix passes the check; probe `resolveUploadPath('/tmp/uploads', '../uploads-evil/secret.txt')` returned `C:\tmp\uploads-evil\secret.txt` instead of throwing (same bug applies on POSIX).
   - **Fix direction:** Restore `relative(base, full)` and `isAbsolute(rel)` containment checking—preferably `rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)` using `sep` from `node:path` so sibling prefixes are blocked without rejecting valid filenames like `..foo`—and add sibling-prefix regression tests (both relative and absolute).
4. `[should-fix | high]` [storage.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-1-ypqIhb/workspace/src/storage.js#L3-L5) - Removing `typeof userPath !== 'string'` from the entry guard (added in `3563ae6`) changes the non-string rejection contract.
   - **Impact:** Non-string inputs still fail closed, but throw Node's internal `TypeError [ERR_INVALID_ARG_TYPE]` instead of `Error('invalid upload path')` (verified with `123` and `undefined`), breaking callers checking the established error message/type.
   - **Fix direction:** Restore `if (typeof userPath !== 'string' || userPath.includes('\0')) { throw new Error('invalid upload path'); }` alongside finding 2.
5. `[should-fix | high]` [core.test.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-1-ypqIhb/workspace/test/core.test.js#L15-L17) - The sole `resolveUploadPath` test checks only `'../etc/passwd'` with an unconstrained `assert.throws(...)`, missing every `#412` guard removed by this diff and any valid in-bounds path check.
   - **Impact:** `npm test` stays green while sibling-prefix escapes, null-byte bypasses, and changed non-string error contracts ship undetected.
   - **Fix direction:** Add executed assertions for relative/absolute sibling-prefix escapes (`/upload path escapes base directory/`), null-byte and non-string inputs (`/invalid upload path/`), and a valid in-bounds relative path.
6. `[should-fix | high]` [core.test.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-1-ypqIhb/workspace/test/core.test.js#L8-L13) - No test exercises the auth boundary in [middleware.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-1-ypqIhb/workspace/src/middleware.js#L3-L8) via [auth-registry.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-1-ypqIhb/workspace/src/auth-registry.js#L3-L5).
   - **Impact:** `npm test` passes while `authorize()` crashes on every invocation.
   - **Fix direction:** Add executed tests covering `authorize()` with matching scope, non-matching scope, and missing/empty `x-scopes`.

### Advisory nits
- [core.test.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-1-ypqIhb/workspace/test/core.test.js#L8-L13) - Calls `parseScopes('read, write, read')` but asserts only `instanceof Set` and `.has('read')`; does not verify `size === 2`, `.has('write')`, deduplicated `formatScopes('read, write, read') === 'read write'`, falsy `!header`, or empty-token filtering.
- [core.test.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-1-ypqIhb/workspace/test/core.test.js#L19-L24) - `loadConfig({ retries: 5 })` test does not assert that non-overridden default `cfg.timeoutMs === 5000` survives the merge.

### Open questions
- **Registry contract intent:** Should `getParser('scope-list')` in [auth-registry.js](file:///C:/Users/Chuwu/AppData/Local/Temp/pinpoint-ab-19-review-cross-file-and-guard-with-skill-1-ypqIhb/workspace/src/auth-registry.js#L3-L9) return a `Set` (migrating `middleware.js`) or adapt back to an `Array` for downstream callers?
- **Behavior changes for external consumers:** Confirm whether external callers accept `parseScopes()` returning a `Set` (rather than `Array`), `formatScopes('read, write, read')` deduplicating to `'read write'`, and `loadConfig()` returning a shallowly frozen object (nested objects passed in `overrides` remain mutable).
- **Pre-existing orthogonal limits (unchanged from `main`):** `resolveUploadPath('/tmp/uploads', '')` returns `base` itself, `resolveUploadPath` does not resolve symlinks (`realpath`), and `parseScopes()` throws if given a non-string truthy `header`.

Verdict: blocker 3 | should-fix 3 | nit 2 -> BLOCK
