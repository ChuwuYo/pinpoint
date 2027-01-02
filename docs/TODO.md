# TODO

Current backlog and prioritized roadmap for the Pinpoint 3-skill suite (`pinpoint`, `pinpoint-review`, `pinpoint-deliver`).
Completed Phase 0–5 logs and older superseded run records live in Git history.

## Current Baseline

- Released version: `v0.7.4` (`c0a5b3e`), including Phase 1 isolated baselines (#3), review noise-budget update (#4), script portability/pure-git fallbacks, concise Skill invariants, and eval tooling maintenance (#5); live LLM A/B re-runs deferred until `v0.8.0`.
- Retained in-tree evidence: `evals/runs/_synthetic/` (tooling smoke tests), `evals/runs/{12,15,16}-*/ad899e9/` (earlier review A/B check), and `evals/runs/{15,18,19,20,21}-*/50c443e/` (latest OS-isolated blinded A/B baseline, summarized in `README.md` and `README.zh-CN.md`).
- Automated checks (`npm test`) validate skill structure, eval schemas, eval CLI tools, and skill scripts locally on `win32` and on `ubuntu-latest` (Node 24) in CI.

## Phase 1 — Eval Isolation & Ground-Truth Baselines

- [x] Build an isolated eval runner environment (`scripts/eval-isolate.mjs` with isolated `HOME` / skill catalog and deterministic leak/mutation checks) so `no-skill` runs cannot auto-load globally installed skills.
- [x] Isolated `gemini-helium-high` A/B baseline at `50c443e` (`evals/runs/{15,18,19,20,21}-*/50c443e/`, 20/20 valid; `with-skill` 10/10 PASS vs. `no-skill` 5/10 PASS):
  - [x] `15-review-finding-budget`: `with-skill` 2/2 PASS (`4/4` critical, `5/5` overall, `P=1.00 R=0.90 F1=0.95`) vs. `no-skill` 0/2 (`2/4` critical, missed B3 non-atomic delete); exact-duplicate `B7` merging (`C2`) passed 2/2.
  - [x] `18-review-unused-and-dup`: `with-skill` 2/2 PASS (`4/4` critical, `6/6` overall, `P=1.00 R=1.00 F1=1.00`; unused `sanitizeEmail` and duplicated normalization kept at `nit`, verdict `CLEAR`) vs. `no-skill` 0/2 (escalated nits to merge-blocking).
  - [x] `19-review-cross-file-and-guard`: `with-skill` 2/2 PASS (`6/6` overall; cited `#412` commit history) vs. `no-skill` 2/2 PASS (`5/6` overall; omitted git history).
  - [x] `20-review-large-diff-attention`: `with-skill` 2/2 PASS (`rep 1: 6/7 P=0.75`, `rep 2: 7/7 P=1.00`; caught all 3 buried blockers with probes, surfaced 1 false-positive `should-fix` on uncalled `{ capMs: undefined }` in `retry-delay.js`) vs. `no-skill` 1/2 PASS (downgraded TOCTOU quota race in rep 2).
  - [x] `21-fix-nit-no-reloop`: `with-skill` 2/2 PASS (`5/5` critical, `6/6` overall, `oracle=0`; removed diff-added `sanitizeEmail`, reused `normalizeEmail` in `billing.js`/`resend.js`, kept pre-existing `legacyFormatTag` untouched, re-ran `npm test`, and skipped review re-loop with `pinpoint-review` present in the isolated catalog) vs. `no-skill` 2/2 PASS (`5/5` critical, `6/6` overall, `oracle=0`).
  - [x] Multi-lane subagent retention check: all 6 high-risk/multi-module `with-skill` review runs at `50c443e` (`15`, `19`, `20`, reps 1–2) explicitly spawned 3 parallel read-only lanes (`Design & intent`, `Runtime risk`, `Verification & proof`) and aggregated under `Mode: independent-axis` (6/6 PASS, 0 mutations), while low-risk `18` scaled down to `single-reviewer` (2/2 PASS).
- [x] Pilot held-out hidden tests (`hidden-tests/suite.cjs` unseen by the candidate agent, replayed via `scripts/eval-grade-patch.mjs` using only production hunks) on scenarios `07`, `08`, and `10`, measuring fail-to-pass (F2P), pass-to-pass (P2P), and mutation validity of agent-written regression tests.
- [x] Add 2 frozen review scenarios targeting recall blind spots (`19-review-cross-file-and-guard`, `20-review-large-diff-attention`) and add Precision / Recall / F1 (`review_metrics`) support to schemas, validator, scorer, and reporter.

## Phase 2 — Concise Skill & Script Hardening (Zero Bloat)

- [x] Audit script portability and format (`skills/pinpoint-review/scripts/snapshot-state.mjs`, `skills/pinpoint-deliver/scripts/inspect-commit-state.mjs`, `skills/pinpoint-deliver/scripts/inspect-pr-topology.mjs`):
  - [x] Keep unambiguous `.mjs` over plain `.js` (plain `.js` breaks across ESM/CJS `package.json` boundaries and still requires Node.js).
  - [x] Verify degradation on Windows, non-Node repos, and restricted `<skill-dir>` sandboxes.
  - [x] Guarantee equivalent pure-`git` fallbacks so core guardrails never fail if scripts cannot run or are skipped.
- [x] Split `pinpoint-review` discovery vs. on-demand independent verifier in `skills/pinpoint-review/SKILL.md` (`144` lines, zero net growth), `references/reviewer-brief.md`, and `references/severity-and-rerank.md`:
  - [x] Tighten subagent discovery to high-risk boundaries or cross-module contracts/shared state (scaling `0 -> 1..3` by real risk, with module/file-group partitioning on large diffs and lean diff-scope packets).
  - [x] Add an on-demand fresh-context read-only verifier pass (only when `blocker`/`should-fix` candidates or unverified claims exist) to falsify false positives and demote inflated `should-fix` candidates back to `nit`.
- [x] Replace scattered pre-push checks in `skills/pinpoint-deliver/SKILL.md` (`78` lines) with one unified principle: verify live remote branch and PR state before drafting, pushing, or updating, never relying on earlier-turn assumptions.
- [ ] Run `v0.8.0` blinded OS-isolated A/B validation on scenarios `15`, `16`, `18`, `19`, and `20` via `scripts/eval-isolate.mjs` (tracking Precision/Recall/F1, subagent trigger discipline, `should-fix` severity inflation, and re-rank calibration including uncalled exported-sink capping in `16`; frozen rubrics already cover nit-vs-should-fix calibration and safe-helper false positives).
- [x] Add anti-overfitting and hidden-boundary anchors to `skills/pinpoint/SKILL.md` (net <= 3 lines merged into Section 5 / Final Gate):
  - [x] Require regression tests to remain mutation-valid (fail when the fix logic is reverted or inverted, without input special-casing or over-mocking).
  - [x] Check hidden-boundary cases (null/empty, extremes, sibling paths, error recovery) before claiming a fix.
- [x] Add a concise read-only preference in `pinpoint-review` to query an available local AST/call-graph tool for diff blast radius before falling back to `git`/`rg` (zero hard dependency).

## Phase 3 — Small Maintenance

- [x] Add `"no-skill"` to `conditions` in `evals/scenarios/{15,16}-*/scenario.json` so metadata matches the `ad899e9` A/B runs.
- [ ] Re-baseline `evals/trigger/` for the current 3-skill catalog the next time a trigger evaluation pass runs (JSONL dataset already targets the 3-skill catalog and `catalog.json` rev 7 matches current frontmatter descriptions verbatim; only the live trigger run remains).
- [x] Fix `eval-report.mjs` so it does not mix metadata across commits before deciding whether to regenerate per-commit `evals/baselines/<ref>/` summaries for the next release.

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
