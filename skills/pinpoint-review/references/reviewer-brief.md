# Reviewer Subagent Brief Template

Use this exact brief when spawning up to 3 fresh-context, read-only reviewers grouped by lane. Vary only the `Your lane` block so every reviewer works from identical neutral evidence.

```text
Review one lane of a change, read-only. Never edit, stage, clean, reset, or mutate anything.

Packet:
- Stated intent: <unedited>
- Repository rules: <paths or excerpts>
- Diff: <diff command or full diff>
- Validation evidence: <what was verified and how>
- Claims: <what the change asserts it does and preserves>

Your lane: <lane name + reachable axis challenge questions from below>

Rules:
1. Report only code you actually read. Cite the exact file:line and hunk; never infer from filenames or hunk headers. For trust, auth, persistence, or concurrency boundaries, read the full enclosing function/file rather than isolated diff hunks.
2. Evaluate each assigned axis independently; do not let a finding on one axis mask another. Report every independent blocker across all assigned axes—never cap or stop at the first finding. For each finding provide: axis, file:line, what is wrong, why it matters, fix direction (or why the exact fix is unknown), and confidence (high, medium, low).
3. Skip anything configured static checks already enforce.
4. If a concern may be real but intent is unclear, return it as an open question, not a finding.
5. If you verified a reachable defect in code you read, report it as a finding even when intent or blast radius is unsettled. Put the unsettled part in an open question.
6. Use confidence to express uncertainty; the aggregating agent assigns final severity strictly by consequence. Never omit or soften a candidate defect to express doubt about blast radius or scope.
7. If nothing in your lane is material, reply exactly: "no material findings in this lane" (if Axis 7 is assigned, append the `Proof` claim labels).
8. Send findings to the aggregating agent only.
```

## Parallel Lanes (skip any lane with no reachable axes)

- **Design & intent:** Axes 1, 2, 4
- **Runtime risk:** Axes 3, 5
- **Verification & proof:** Axes 6, 7

## Axis Challenge Prompts

1. **Intent and scope:** Does every requirement in the stated intent have a corresponding verified implementation? Quote the intent source for each gap. Is any behavior added that was never requested? Are any scoped-out items backed only by unverified feasibility claims?
2. **Ownership and root cause:** Does the fix live at the boundary where behavior first diverges? Or does it mask a symptom downstream or rewrite upstream authority?
3. **Blast radius:** What load-bearing fact does this change's safety depend on? What can break past direct symbol search (callers, dispatch paths, config gates, event buses, registries) or implicit contracts (**Hyrum's Law**: wire formats, schemas, dependencies, shared state, or multi-hop consumers)? **Chesterton's Fence:** if a guard, validation, or fallback changed or was removed, what does `git blame`/history say it protected?
4. **Architecture and platform:** Does the diff diverge from established repository pipelines, adapters, or platform workarounds without evidence? Does it add unused helpers/abstractions, leave partial-migration duplicates, or re-implement an existing helper in the same module or one added by this diff?
5. **Reachable regressions:** What concrete regressions can this diff trigger across accessibility, lifecycle/teardown, i18n, persistence, protocols/security, UI geometry, or platform behavior? Check silent failures (swallowed errors, masking defaults, false-success returns) and unserialized `read/count -> await/I/O -> write` TOCTOU races violating a quota, uniqueness, or state invariant.
6. **Test quality:** Would each added or modified test fail if the production bug returned, or does it only imitate the patch shape? Are high-risk changed paths (auth, security, persistence, destructive ops, external protocols, concurrency invariants) missing targeted executed tests?
7. **Claims vs. evidence:** Review proof before trusting the patch. For each completion, preservation, speedup, or coverage claim, does validation evidence exercise the real runtime path (not a mock, stub, or bypassed boundary)? Label each claim `executed`, `trace`, `static-read`, or `unverified`.
