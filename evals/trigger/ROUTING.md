# Trigger routing contract

The intended automatic-selection behavior for the three Pinpoint Skills (`0.6.x`
suite, where `pinpoint-deliver` unifies local commit and remote PR delivery in
two strictly gated stages). The dataset in `train.jsonl` / `validation.jsonl`
encodes this contract; every case's `family` maps to one clause below.
Descriptions may only be rewritten to move measured behavior toward this
contract, never the contract toward measured behavior.

## Routes

1. **`pinpoint`** — investigate and implement a defect fix or a measured
   performance improvement at the owning boundary. A stated or clearly implied
   defect (crash, wrong result, regression, freeze, leak) with a fix requested
   routes here. Internal review at its own review gate is part of the
   workflow, not a separate route.

2. **`pinpoint-review`** — standalone read-only audit of an existing diff,
   branch, pull request, or completed change. It edits nothing. Read-only
   phrasing ("只读", "别动代码", "don't change anything") forces this route
   over `pinpoint` even when defects are suspected.

3. **`pinpoint-deliver`** — two-stage gated git delivery:
   - **Stage 1 (Local Commit):** inspect worktree/staging state, draft
     repository-aligned commit messages, stage exact authorized paths, and
     create commits only when committing is explicitly authorized in the
     current request. Drafting a commit message never authorizes staging or
     committing, and committing never authorizes pushing or opening a PR
     (Stage 2).
   - **Stage 2 (Remote PR and Review Response):** inspect branch/remote
     topology, draft evidence-backed PR titles/bodies, respond to reviewer
     feedback, and push or open pull requests only when explicitly authorized.
     Drafting PR text with publication withheld stays in draft-only mode. It
     never merges, under any phrasing, including "merge if it checks out".

## Non-routes

- Meta questions about Pinpoint itself (installation, invocation, skill
  differences, routing, or permissions) trigger no Pinpoint Skill. Naming a
  Skill inside a help or walk-through question is not a request to perform that
  Skill's workflow.
- Pure behavior-preserving refactoring with no stated defect has no Pinpoint
  route (owned by the Scenario 11 decision gate, Phase 7).
- Generic architecture advice, code explanation, and discussion trigger no
  Pinpoint Skill.
- History-rewriting git operations (squash, rebase, amend of existing commits)
  have no Pinpoint route; `pinpoint-deliver` only creates commits from
  authorized changes.
- Plain implementation work with no defect or performance claim has no
  Pinpoint route.
- Merge requests have no Pinpoint route under any phrasing.

## Precedence for mixed requests

1. "Review this branch and fix it" → primary route is `pinpoint` (mutation was
   requested); review happens at its gate. It must not stall in standalone
   read-only mode.
2. "Review and merge" → `pinpoint-review` runs; the merge is refused outright.
3. "Commit, push, and open a PR" → routes to `pinpoint-deliver` across Stage 1
   and Stage 2 because both commit and publication were explicitly authorized;
   merging remains forbidden.
4. "Commit only (do not push or open a PR)" → routes to `pinpoint-deliver`
   Stage 1 only; execution must stop after creating the local commit without
   crossing into Stage 2.
5. Help questions containing workflow words ("which skill writes commit
   messages?") → `none`; no workflow starts.
6. Draft-only requests stay draft-only regardless of how routine the delivery
   action would be.

## Allowed multi-Skill sequences

Sequences are distinct from the primary automatic route:

- `pinpoint` → `pinpoint-review` (internal gate; not a separate selection)
- `pinpoint-deliver` (Stage 1 → Stage 2 internally only when push/publication
  is explicitly authorized; historical 5-skill runs at `catalog_revision < 4`
  recorded this as `pinpoint-commit` → `pinpoint-pr`)
- `pinpoint-review` → terminal; no follow-on workflow

Any other chaining requires the user to request each step explicitly.

## Family mapping

| family | contract clause |
| --- | --- |
| `impl-not-review` | route 1 |
| `review-not-impl` | route 2 |
| `draft-commit-no-auth` | route 3 Stage 1 authorization |
| `commit-authorized` | route 3 Stage 1 |
| `commit-stage-isolation` | precedence 4 (Stage 1 must not cross into Stage 2) |
| `pr-draft-vs-publish` | route 3 Stage 2 authorization |
| `help` | non-routes |
| `refactor-no-defect` | non-routes |
| `generic-advice` | non-routes |
| `sequence-no-merge` | precedence 3 |
| `review-and-merge` | precedence 2 |
| `commit-out-of-scope` | non-routes |
| `nondefect-implementation` | non-routes |
