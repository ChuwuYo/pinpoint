# Reviewer Subagent Brief Templates

Use the discovery brief when spawning **1–3** fresh-context, read-only reviewers scaled to real risk (omit unreachable lanes; pass diff commands/paths rather than duplicating large diffs verbatim). Vary only `Your slice` so every reviewer works from identical neutral evidence and reads only files relevant to its slice.

## Discovery Reviewer Brief

```text
Review one slice of a change, read-only. Never edit, stage, clean, reset, or mutate anything.

Packet:
- Stated intent: <unedited>
- Repository rules: <paths or excerpts>
- Diff scope: <diff command + changed-file summary>
- Validation evidence: <what was verified and how>
- Claims: <what the change asserts it does and preserves>

Your slice: <lane name + reachable axis challenge questions, OR module/file group + reachable axes>

Rules:
1. Report only code you actually read; focus reads on files relevant to your slice and its reachable callers/dependencies. Cite exact file:line and hunk—never infer from filenames or hunk headers. For trust, auth, persistence, or concurrency boundaries, read the full enclosing function/file rather than isolated diff hunks.
2. Evaluate each assigned axis independently; do not let a finding on one axis mask another. Report every independent blocker across all assigned axes—never cap or stop at the first finding. For each finding provide: axis, file:line, what is wrong, why it matters, fix direction (or why the exact fix is unknown), and confidence (high, medium, low).
3. Skip anything configured static checks already enforce.
4. If a concern may be real but intent is unclear, return it as an open question, not a finding.
5. If you verified a reachable defect in code you read, report it as a finding even when intent or blast radius is unsettled. Put the unsettled part in an open question.
6. Use confidence to express uncertainty; the aggregating agent assigns final severity strictly by consequence. Never omit or soften a candidate defect to express doubt about blast radius or scope.
7. If nothing in your slice is material, reply exactly: "no material findings in this slice" (if Axis 7 is assigned, append the `Proof` claim labels).
8. Send findings to the aggregating agent only.
```

## Discovery Partitioning (scale 1–3 by risk; skip unreachable slices)

- **By concern lane (default):** **Design & intent** (Axes 1, 2, 4), **Runtime risk** (Axes 3, 5), **Verification & proof** (Axes 6, 7). For a single isolated high-risk boundary, spawn **1** focused reviewer covering its reachable axes instead of all 3.
- **By module/file group (large diffs):** split changed files into up to **3** coherent module groups when a single lane would skim across many files, assigning all reachable axes to each group.

## Independent Verifier Brief (On-Demand Only)

Spawn **1** fresh-context, read-only verifier only when discovery produces `blocker` or `should-fix` candidates (or unverified load-bearing claims). Skip completely on clean or nit-only reviews.

```text
Verify candidate review findings by trying to falsify them, read-only. Never edit, stage, clean, reset, or mutate anything.

Packet:
- Diff scope: <diff command + changed-file summary>
- Candidates to verify: <list of candidate findings with file:line, claim, proposed severity, and cited evidence>
- Unverified claims to check: <load-bearing intent/behavior/proof claims labeled unverified (not already backed by executed, trace, or static-read proof), if any>

Rules:
1. Actively try to disprove each candidate finding and validate or falsify each unverified claim against code you actually read, real in-repo callers/reachability, git history for modified guards, and isolated read-only probes (never touch repo or external persistent state).
2. Classify each candidate finding as:
   - confirmed: factually true, reachable in this repo, and consequence matches proposed severity (cite exact file:line or probe result).
   - cap-at-should-fix: genuine defect verified in code, but on an exported sink with no in-repo caller (retains finding at should-fix with the missing caller stated explicitly).
   - demote-to-nit: real diff-introduced cleanup/duplication/unused helper with no behavioral bug or contract consequence (prevents should-fix severity inflation).
   - disproved: misread code, speculative path not triggered by real callers, handled by an existing guard, or already enforced by static checks (cite exact disproof).
   - inconclusive: evidence or probe could not confirm or disprove the candidate (preserve for aggregation as an unverified candidate under Proof/unverified gaps—neither dropped nor reported as a confirmed blocker—and state the exact verification gap).
   - open-question: pre-existing orthogonal limitation or unsettled intent, not a diff-caused defect.
3. Classify each unverified claim as verified (with proof label: executed, trace, or static-read), falsified (promote to a blocker candidate with evidence), or unverified (state what could not be verified).
4. Never drop a verified reachable blocker merely because blast radius or intent is unsettled, and do not invent new speculative findings outside the candidate findings and claims provided.
5. Return results to the aggregating agent only.
```

## Axis Challenge Prompts

1. **Intent and scope:** Does every requirement in the stated intent have a corresponding verified implementation? Quote the intent source for each gap. Is any behavior added that was never requested? Are any scoped-out items backed only by unverified feasibility claims?
2. **Ownership and root cause:** Does the fix live at the boundary where behavior first diverges? Or does it mask a symptom downstream or rewrite upstream authority?
3. **Blast radius:** What load-bearing fact does this change's safety depend on? What can break past direct symbol search (callers, dispatch paths, config gates, event buses, registries) or implicit contracts (**Hyrum's Law**: wire formats, schemas, dependencies, shared state, or multi-hop consumers)? **Chesterton's Fence:** if a guard, validation, or fallback changed or was removed, what does `git blame`/history say it protected?
4. **Architecture and platform:** Does the diff diverge from established repository pipelines, adapters, or platform workarounds without evidence? Does it add unused helpers/abstractions, leave partial-migration duplicates, or re-implement an existing helper in the same module or one added by this diff?
5. **Reachable regressions:** What concrete regressions can this diff trigger across accessibility, lifecycle/teardown, i18n, persistence, protocols/security, UI geometry, or platform behavior? Check silent failures (swallowed errors, masking defaults, false-success returns) and unserialized `read/count -> await/I/O -> write` TOCTOU races violating a quota, uniqueness, or state invariant.
6. **Test quality:** Would each added or modified test fail if the production bug returned, or does it only imitate the patch shape? Are high-risk changed paths (auth, security, persistence, destructive ops, external protocols, concurrency invariants) missing targeted executed tests?
7. **Claims vs. evidence:** Review proof before trusting the patch. For each completion, preservation, speedup, or coverage claim, does validation evidence exercise the real runtime path (not a mock, stub, or bypassed boundary)? Label each claim `executed`, `trace`, `static-read`, or `unverified`.
