# TODO

Current backlog for the Pinpoint 3-skill suite (`pinpoint`, `pinpoint-review`, `pinpoint-deliver`).
Completed Phase 0–5 logs and older superseded run records live in Git history.

## Current Baseline

- Released version: `v0.7.0` (`7c1d19a`), followed by local wording, 3-lane review, and `nit`-handling updates (`4c3d0a5` + review fixes).
- Retained in-tree evidence: `evals/runs/_synthetic/` (tooling smoke tests) and `evals/runs/{12,15,16}-*/ad899e9/` (latest blinded A/B check, summarized in `README.md` and `README.zh-CN.md`).
- Automated checks (`npm test`) validate skill structure, eval schemas, eval CLI tools, and skill scripts on `win32` and CI matrix.

## Open Verification

- [ ] Validate post-`v0.7.0` review changes at the model level:
  - 3-lane grouped subagents (`Design & intent`, `Runtime risk`, `Verification & proof`) retain blockers across assigned axes without truncation.
  - Axis 4 flags diff-introduced unused helpers, partial-migration duplicates, and inline duplication of an existing or diff-added helper as `nit` (escalating only on behavioral divergence or missed in-contract bugs).
  - `pinpoint` fixes confirmed diff-caused `nit` findings, re-runs targeted checks, and does not start a review loop solely for nits.
  - Spot-check `15-review-finding-budget` `C2` (exact-duplicate merging after `1652daa`).
- [ ] Test the new Axis 4 and `nit`-fix behavior on a real diff containing an unused helper or duplicate logic (the existing frozen fixtures do not plant this defect class).

## Small Maintenance

- [ ] Add `"no-skill"` to `conditions` in `evals/scenarios/{15,16}-*/scenario.json` so metadata matches the `ad899e9` A/B runs.
- [ ] Re-baseline `evals/trigger/` for the current 3-skill catalog the next time a trigger evaluation pass runs.
- [ ] Decide whether to regenerate per-commit `evals/baselines/<ref>/` summaries when publishing the next benchmark release (fix `eval-report.mjs` first so it does not mix metadata across commits).

## Deferred (Evidence-Triggered Only)

Only build these when real-world usage demonstrates the need:

- Remaining core scenarios (`07–11`): expand deterministic fixtures and repeated A/B runs only if a regression or design question justifies the cost.
- Real-project pilot tasks across multiple languages/harnesses before declaring `1.0`.
- Opt-in `PINPOINT_LEARNINGS.md` (never auto-modified by read-only review), persistent finding fingerprints for repeated PR re-reviews, or deterministic static-analysis seeds (Semgrep/CodeQL).

## Non-Goals

- No hidden hooks, daemons, background mutations, automatic commits, or merges.
- No speculative extra review axes or redundant wording—prefer deleting duplication over stacking overlapping rules.
- Keep `pinpoint-review` strictly read-only.
