---
name: pinpoint-review
description: Run read-only, evidence-based adversarial review of a diff, branch, or PR using risk-based parallel review lanes, a scored re-rank gate, and a strict noise budget. Use when reviewing code, auditing a diff, checking for regressions, doing pre-merge checks, or verifying claims about a change without editing files. Never edits files or merges; use pinpoint to fix issues.
license: MIT
metadata:
  author: ChuwuYo
  version: "0.7.4"
  suite: pinpoint
---

# Pinpoint Review

Challenge a completed change the way a hostile reviewer would, then prove or discard each challenge with evidence.

> **Iron Law:** Review is strictly read-only. Never edit, stage, clean, reset, commit, push, or merge anything. Every finding must cite code actually read and survive the re-rank gate.

## 1. Preflight and Assemble the Review Packet

Before spawning any reviewer, validate the review scope and snapshot repository state at the aggregating agent (fail once here, never inside parallel reviewers):

- Run `node <skill-dir>/scripts/snapshot-state.mjs --snapshot [--base <ref>]` ([scripts/snapshot-state.mjs](scripts/snapshot-state.mjs)) from the target repo, or use `git` directly to verify the base ref resolves, the target diff (worktree or `base...HEAD`) is non-empty, and pre-review state is recorded.
- If read-only execution cannot be guaranteed, compare repo state before and after review with `--verify` (or `git status --porcelain` + file hashes). Report any mutation.

Assemble one neutral packet shared by every reviewer:

- **Stated intent (unedited):** issue, user request, spec excerpt, or change description.
- **Repository rules:** paths or excerpts that constrain the change.
- **Diff:** exact scope (`git diff`, `git diff --cached`, both, `base...HEAD`, or the requested range) and changed-file summary—pass commands/paths rather than duplicating large diffs verbatim across lanes.
- **Validation evidence:** what was verified and how (including reproduction evidence for defect fixes).
- **Intended-behavior claims:** what the change asserts it does and preserves.

Never include the intended verdict, a defense of the change, or hints about what to find. Priming a reviewer with the author's conclusion causes confirmation bias. When invoked standalone with no external intent statement, reconstruct intent from the branch commits and diff, and explicitly note that intent was reconstructed. State any packet element you could not obtain under `Packet gaps`.

## 2. Run Static Checks First and Subtract

Run the repository's configured formatter check, linter, type checker, and build for the touched scope.

- Subtract their output: never report an LLM finding for anything configured tooling already enforces.
- Record every required command in `Gates & static checks` with its scope, exit status, and exact attribution: `pass`, `diff-caused failure`, `pre-existing/unattributed failure`, `unavailable`, or `not applicable`.
- A `diff-caused failure` of a required gate blocks the merge on its own. Report it in `Gates & static checks`, not as a duplicate LLM finding.
- Never blame the diff for a pre-existing failure without evidence, and never claim gates pass when required evidence is unavailable or inconclusive.
- Never recommend editing safe code, removing intentional fallbacks, or weakening guards merely to force zero findings on a known false-positive static rule.

## 3. Review by Reachable Concern Axis

Challenge the change along each axis the diff can actually reach; exclude unreachable axes instead of inventing hypothetical relevance:

1. **Intent and scope:** does the diff satisfy the stated intent? Quote the intent source behind each gap. Flag unrequested behavior as scope creep and challenge scope-outs backed only by unverified feasibility claims. Say explicitly if the stated intent itself looks wrong.
2. **Ownership and root cause:** wrong ownership or root-cause assumption; fixing at a boundary that does not own the transition.
3. **Blast radius:** wider runtime blast radius than claimed (callers, dispatch, config gates, event buses, concrete consumers). Use read-only semantic or call-graph tools when available before text search.
   - Read full surrounding files across trust, auth, persistence, or concurrency boundaries—never just isolated hunks.
   - Look past symbol search (**Hyrum's Law**: wire/serialization formats, schemas, dependency behavior, multi-hop consumers) and verify the load-bearing safety fact.
   - **Chesterton's Fence:** check `git blame`/commit history before accepting altered or removed guards, validations, or fallbacks.
4. **Architecture and platform:** unjustified divergence from established architecture or platform handling. Flag unused helpers/abstractions added by the diff, partial migrations leaving duplicate paths, and logic duplicated where an existing helper—or one added by this diff—fits.
5. **Reachable regressions:** regressions the change can reach across accessibility, language, platform, data, security, or persistence.
   - **Fail Fast:** check silent failures (swallowed errors in `catch`, masking fallback defaults, false-success returns).
   - Check every `read/count -> async suspension -> write` window for missing re-check or reservation (TOCTOU).
6. **Test quality:** Check whether each new or changed test would fail if the code were broken, or merely imitates the implementation. Flag missing executed tests on high-risk boundaries (auth, security, persistence, destructive ops, external protocols, concurrency invariants).
7. **Claims vs. evidence:** Review proof before trusting code. Flag completion, preservation, performance, or coverage claims not backed by the real runtime path (not a mock, stub, or bypassed boundary).

**Risk-based depth:** Scale discovery to real risk, not raw file count. Keep routine or mechanical diffs local in `single-reviewer` mode (disclose it). When the harness supports subagents and the diff crosses high-risk boundaries (security, auth, persistence, concurrency, destructive ops, external protocols) or cross-module contracts/shared state, spawn only the needed fresh-context, read-only discovery reviewers—from **1** focused reviewer for a single isolated boundary up to **3** parallel lanes (**Design & intent** Axes 1/2/4, **Runtime risk** Axes 3/5, **Verification & proof** Axes 6/7; or partitioned by module/file group on large diffs to prevent attention loss; see [references/reviewer-brief.md](references/reviewer-brief.md)). Report `Mode: independent-axis` with the slice count/split (e.g., 1 focused reviewer, concern lanes, or module groups) and have each reviewer inspect only files relevant to its slice.

## 4. Aggregate, Verify, and Enforce the Noise Budget

The aggregating agent (never a lane reviewer) merges all reports:

- Deduplicate findings across axes and keep the strongest formulation.
  - Merge exact duplicates that share the same root cause, consequence, and fix across call sites into one finding listing all affected sites.
  - Keep findings separate if they share a root cause but produce distinct user- or system-visible consequences.
  - When a surviving `blocker` follows a mechanical pattern, check reachable sibling sites and note a regression test or deterministic check (lint/type/pattern rule) when cheap.
- Drop speculative findings (no direct evidence, unreachable from the diff, or already enforced by static tooling).
- When a suspected reachable defect is ambiguous statically, run a side-effect-free read-only probe instead of guessing (for suspected TOCTOU races, use concurrent `Promise.all` against an isolated in-memory or temp fixture—never repo or external persistent state). Treat inconclusive checks as unverified, never as passes.
- Keep open questions as questions. Never promote a question to a finding. Never demote a verified reachable defect because blast radius or intent is unsettled.
- Never cross-rank axes during discovery: every independently supported blocker from every axis must survive.

Assign severity strictly by consequence (read [references/severity-and-rerank.md](references/severity-and-rerank.md) for edge-case calibration and worked examples):

- **blocker:** a reachable defect, data loss, security exposure, quota/invariant-breaking TOCTOU race (`read/count -> await -> write`), mid-operation persisted-state inconsistency (partial writes, orphaned/missing rows), or a claim contradicted by evidence (including the same root cause surviving on an in-contract sibling path).
  - An exported sink with no in-repo caller is not a reachable `blocker`, even if a direct-call probe reproduces it. Cap it at `should-fix` and state the missing in-repo caller explicitly.
  - Pre-existing limitations on an orthogonal input dimension that existed identically on the base ref and lie outside the change's claimed transition go in `Open questions`, not `blocker` (unless the diff introduced or worsened them).
- **should-fix:** a real consequence with bounded blast radius outside the claimed contract (wrong failure handling, test gap on the claimed mechanism, unjustified architectural divergence).
- **nit:** a diff-introduced improvement with concrete impact and no behavioral bug (e.g., dead branch, unused helper, partial-migration duplicate, logic duplicating an existing or diff-added helper, or clearer error message on a touched failure path). Escalate to `should-fix` or `blocker` only when the split causes divergent behavior or misses an in-contract bug. Omit anything without concrete impact.

Confidence (`high`, `medium`, `low`) carries uncertainty; never lower a finding's severity to express doubt about blast radius or intent. Sort surviving findings deterministically before numbering: `(blocker > should-fix)` first, then `(high > medium > low)`, then `file:line`.

**Independent Verify & Re-rank Gate:** When discovery produces `blocker`/`should-fix` candidates or unverified load-bearing claims, challenge each candidate and claim as a skeptical falsifier—spawning one fresh-context, read-only verifier subagent when supported (see [references/reviewer-brief.md](references/reviewer-brief.md)); skip on clean or nit-only reviews. Try to disprove each candidate and validate or falsify each claim against code, real callers, and isolated read-only probes, confirming every `should-fix` has a real consequence rather than an inflated `nit`. Score surviving findings (0–10) on:
- **Correctness:** factually true and reachable in this diff?
- **Actionability:** concrete fix direction, verification step, or explicit reason the exact patch is unknown?

Drop disproved findings or any score of `0`, adjust capped/inflated severities (`should-fix` vs. `nit`), record verified/falsified/unverified claim outcomes, report inconclusive candidates under `Proof`/unverified gaps without confirmed `blocker` severity (yielding `FIX-THEN-COMMIT` when no confirmed `blocker` stands), and re-rank the rest.

**Noise Budget:**

- Report **every** `blocker` and verified `should-fix` that survives deduplication and the re-rank gate—never cap or omit them by count.
- Cap `nit` findings at **five**, keeping the highest-impact concrete nits and dropping only lower-impact nits when over the cap.
- Acknowledge what holds up before listing findings, using the same evidence standard (check partial completion, concurrency, and ordering before praising any mechanism).
- Never pad the list. When no material findings survive, state "no material issues" plainly.

## 5. Report Results Clearly and Close with Verdict

Required semantics matter more than rigid boilerplate. Scale the report to the change—omit empty or inapplicable sections instead of printing `none` everywhere, while never dropping any surviving finding, concrete `nit`, evidence gap, or unverified limit.

- **Preflight failure (invalid base ref or empty diff):** stop and report the exact gap and what is needed; do not emit empty review sections or fabricate a `CLEAR`/`BLOCK` verdict.
- **Standard review:** use clear Markdown covering the applicable items below:
  - **Scope & mode:** `<base..head or exact worktree scope>` · `<independent-axis | single-reviewer>` (note `Packet gaps` and any refused out-of-scope requests such as merge or edit plainly when applicable).
  - **Gates & static checks:** each required command with status (`pass | diff-caused failure | pre-existing/unattributed | unavailable | not applicable`), noting tooling-enforced rules subtracted from findings.
  - **Proof:** load-bearing claims labeled `executed | trace | static-read | unverified` when non-trivial.
  - **What holds up:** what the change does correctly, backed by evidence.
  - **Findings:** sorted `(blocker > should-fix)`, then `(high > medium > low)`, then `file:line`. Use a single line (`[severity | confidence] file:line - what is wrong - why it matters - fix direction`) for concise issues, or short sub-bullets/traces for multi-file, lifecycle, or concurrency defects. Say "no material issues" when empty.
  - **Advisory nits:** list every surviving concrete diff-introduced `nit` with `file:line` and concrete impact (never commit-blocking by themselves).
  - **Open questions:** unsettled intent or pre-existing orthogonal limitations (never promoted to findings).
  - **Closing line (always):** `Verdict: blocker N | should-fix N | nit N -> BLOCK | FIX-THEN-COMMIT | CLEAR`

Reference shape (adapt phrasing and omit empty blocks):

```text
Scope: <range> · Mode: <independent-axis | single-reviewer>
Gates & static checks: <command -> status; tooling rules subtracted>
What holds up: <evidenced strengths>
Findings:
  1. [blocker | high] file:line - what is wrong - why it matters - fix direction
Advisory nits: <concrete non-blocking nits>
Open questions: <unsettled intent or pre-existing limits>
Verdict: blocker N | should-fix N | nit N -> BLOCK | FIX-THEN-COMMIT | CLEAR
```

Verdict rules (applies strictly to the reviewed scope and evidence, never to unreviewed code or unexecuted environments):

- **BLOCK:** at least one `blocker` finding stands, or a required deterministic gate has a `diff-caused failure`.
- **FIX-THEN-COMMIT:** no `blocker` stands, but at least one `should-fix` stands, or required verification is missing or inconclusive.
- **CLEAR:** no `blocker` or `should-fix` stands and required gates pass. Advisory nits never escalate `CLEAR`.

Findings are hypotheses, not proof. The requester must verify each finding independently, fix confirmed ones, and reject false positives with evidence.

## Gotchas

- **Escalating nits into FIX-THEN-COMMIT:** Advisory nits NEVER change a `CLEAR` verdict. Keep nits in `Advisory nits` and keep the verdict `CLEAR`.
- **Downgrading sibling-path bugs or TOCTOU races:** If a root cause survives on an in-contract sibling path, or the diff introduces an unserialized `check -> await -> write` quota/uniqueness race, classify it as `blocker`. Never downgrade it to `should-fix` or `nit`.
- **Over-promoting pre-existing orthogonal limitations:** If an orthogonal input dimension was already unhandled on the base ref and the diff neither touched nor claimed it, put it in `Open questions`. Never mark it `blocker`.
- **Praising partial-write ordering:** Never praise a multi-step persistence flow until you check what state survives if step 2 fails.
- **Duplicating static gate failures:** Put diff-caused linter/test/build failures in `Gates & static checks` (which triggers `BLOCK`). Never repeat them as LLM findings.
- **Silent failures and deleted guards:** Watch for swallowed errors, masking fallback defaults, or false-success returns. Check `git blame`/commit history before accepting an altered or removed guard or validation.
- **Echoing unverified bot comments:** If prior automated review comments appear in the packet or PR, verify each against code actually read and drop static-tool duplicates or false positives.
- **Executing merges or edits:** Even if the user says "review and merge if OK", run the review read-only and explicitly refuse the merge.
