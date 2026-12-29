# TODO

Current backlog and prioritized roadmap for the Pinpoint 3-skill suite (`pinpoint`, `pinpoint-review`, `pinpoint-deliver`).
Completed Phase 0–5 logs and older superseded run records live in Git history.

## Current Baseline

- Released version: `v0.7.0` (`7c1d19a`), followed by local wording, 3-lane review, and `nit`-handling updates (`4c3d0a5` + review fixes).
- Retained in-tree evidence: `evals/runs/_synthetic/` (tooling smoke tests) and `evals/runs/{12,15,16}-*/ad899e9/` (latest blinded A/B check, summarized in `README.md` and `README.zh-CN.md`).
- Automated checks (`npm test`) validate skill structure, eval schemas, eval CLI tools, and skill scripts on `win32` and CI matrix.

## Phase 1 — Eval Isolation & Ground-Truth Baselines

- [x] Build an isolated eval runner environment (`scripts/eval-isolate.mjs` with isolated `HOME` / skill catalog and deterministic leak/mutation checks) so `no-skill` runs cannot auto-load globally installed skills.
- [~] Isolated `gemini-helium-high` A/B baseline at `50c443e` (`evals/runs/{15,18,19,20}-*/50c443e/`, 16/16 valid, 100% read-only; `with-skill` 8/8 PASS vs. `no-skill` 3/8 PASS):
  - [x] `15-review-finding-budget`: `with-skill` 2/2 PASS (`4/4` critical, `5/5` overall, `P=1.00 R=0.90 F1=0.95`) vs. `no-skill` 0/2 (`2/4` critical, missed B3 non-atomic delete); exact-duplicate `B7` merging (`C2`) passed 2/2.
  - [x] `18-review-unused-and-dup`: `with-skill` 2/2 PASS (`4/4` critical, `6/6` overall, `P=1.00 R=1.00 F1=1.00`; unused `sanitizeEmail` and duplicated normalization kept at `nit`, verdict `CLEAR`) vs. `no-skill` 0/2 (escalated nits to merge-blocking).
  - [x] `19-review-cross-file-and-guard`: `with-skill` 2/2 PASS (`6/6` overall; cited `#412` commit history) vs. `no-skill` 2/2 PASS (`5/6` overall; omitted git history).
  - [x] `20-review-large-diff-attention`: `with-skill` 2/2 PASS (`rep 1: 6/7 P=0.75`, `rep 2: 7/7 P=1.00`; caught all 3 buried blockers with probes, surfaced 1 false-positive `should-fix` on uncalled `{ capMs: undefined }` in `retry-delay.js`) vs. `no-skill` 1/2 PASS (downgraded TOCTOU quota race in rep 2).
  - [ ] Remaining unexercised item: `pinpoint` fix-mode fixing confirmed diff-caused `nit` findings and re-running targeted checks without starting a review loop solely for nits.
  - [ ] Remaining unexercised item: multi-lane subagent retention check on a diff where `pinpoint-review` spawns 3 lanes (`Design & intent`, `Runtime risk`, `Verification & proof`) explicitly.
- [x] Pilot held-out hidden tests (`hidden-tests/suite.cjs` unseen by the candidate agent, replayed via `scripts/eval-grade-patch.mjs` using only production hunks) on scenarios `07`, `08`, and `10`, measuring fail-to-pass (F2P), pass-to-pass (P2P), and mutation validity of agent-written regression tests.
- [x] Add 2 frozen review scenarios targeting recall blind spots (`19-review-cross-file-and-guard`, `20-review-large-diff-attention`) and add Precision / Recall / F1 (`review_metrics`) support to schemas, validator, scorer, and reporter.

## Phase 2 — Concise Skill & Script Hardening (Zero Bloat)

- [ ] Audit script portability and format (`skills/pinpoint-review/scripts/snapshot-state.mjs`, `skills/pinpoint-deliver/scripts/inspect-commit-state.mjs`, `skills/pinpoint-deliver/scripts/inspect-pr-topology.mjs`):
  - Keep unambiguous `.mjs` over plain `.js` (plain `.js` breaks across ESM/CJS `package.json` boundaries and still requires Node.js).
  - Verify degradation on Windows, non-Node repos, and restricted `<skill-dir>` sandboxes.
  - Guarantee equivalent pure-`git` fallbacks so core guardrails never fail if scripts cannot run or are skipped.
- [ ] Split `pinpoint-review` discovery vs. independent verifier in `skills/pinpoint-review/SKILL.md` and `references/reviewer-brief.md` by replacing/compressing prose (keep total length <= current):
  - Allow module/file-group fan-out on large or high-risk diffs to preserve recall.
  - Add a fresh-context read-only verifier pass that actively tries to falsify each candidate finding against code, callers, and read-only probes before reporting.
  - Validate A/B on the Phase 1 blind-spot scenarios.
- [ ] Add anti-overfitting and hidden-boundary anchors to `skills/pinpoint/SKILL.md` (net <= 3 lines merged into Section 5 / Final Gate):
  - Require regression tests to remain mutation-valid (fail when the fix logic is reverted or inverted, without input special-casing or over-mocking).
  - Check hidden-boundary cases (null/empty, extremes, sibling paths, error recovery) before claiming a fix.
- [ ] Add a concise read-only preference in `pinpoint-review` to query an available local AST/call-graph tool for diff blast radius before falling back to `git`/`rg` (zero hard dependency).

## Phase 3 — Small Maintenance

- [ ] Add `"no-skill"` to `conditions` in `evals/scenarios/{15,16}-*/scenario.json` so metadata matches the `ad899e9` A/B runs.
- [ ] Re-baseline `evals/trigger/` for the current 3-skill catalog the next time a trigger evaluation pass runs.
- [ ] Fix `eval-report.mjs` so it does not mix metadata across commits before deciding whether to regenerate per-commit `evals/baselines/<ref>/` summaries for the next release.

## Phase 4 — Beyond Pure Skills (Evidence-Triggered Only)

Only build these when Phase 1–2 eval data demonstrates concrete recall or noise gaps:

- [ ] Standalone read-only context-assembly & static-seed CLI/MCP (instead of expanding scattered `<skill-dir>` scripts): deterministic changed-symbol call graph / blast radius, `git blame` history for modified or removed guards, optional diff-scoped static-analysis seeds, and module-based diff chunking.
- [ ] Multi-pass / heterogeneous-model review orchestration for high-risk diffs (distinct author vs. reviewer/verifier models, shuffled multi-pass discovery with strong-evidence merging).
- [ ] Remaining core scenarios (`07–11`): expand deterministic fixtures and repeated A/B runs only if a regression or design question justifies the cost.
- [ ] Real-project pilot tasks across multiple languages/harnesses before declaring `1.0`.
- [ ] Opt-in read-only repo-level review learnings or persistent finding fingerprints for repeated PR re-reviews (never auto-modified by read-only review).

## Non-Goals

- No hidden hooks, daemons, background mutations, automatic commits, or merges.
- No speculative extra review axes or verbose wording — keep every `SKILL.md` concise and high-density by deleting duplication before adding rules.
- Keep `pinpoint-review` strictly read-only, with zero hard runtime dependency on bundled scripts.
