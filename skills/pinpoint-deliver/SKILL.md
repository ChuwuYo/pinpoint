---
name: pinpoint-deliver
description: Inspect repo and remote state, draft commit messages and PR descriptions, commit authorized paths, reply to review feedback, and push or open PRs only when explicitly authorized. Use when drafting or creating commits, pushing branches, drafting or opening PRs, or replying to review feedback. Drafts do not authorize commits or pushes; never merges or rewrites history.
license: MIT
metadata:
  author: ChuwuYo
  version: "0.7.4"
  suite: pinpoint
---

# Pinpoint Deliver

Deliver reviewed changes in two strictly gated stages—local commit and remote PR publication—preserving unrelated work, repository contracts, and remote reviewer history.

> **Iron Law:** Match actions to granted authority: drafting never authorizes staging, committing, or pushing; local commit never authorizes pushing or opening a PR; code approval and pre-staged files never authorize delivery. Verified follow-up updates to an open non-default PR branch authorized in this session stay in scope unless remote history conflicts or the user narrows it. Never merge, rewrite history (`squash`, `rebase`, `amend`), bypass hooks (`--no-verify`), or overwrite newer remote commits.

## 1. Respect Language and Community

- Reply and explain results in the user's current language.
- Use the commit/PR language explicitly requested by the user.
- If unspecified, follow precedence: explicit repository rule > dominant language of recent commits or accepted PRs > user's current language.
- Do not force English merely because Conventional Commits uses English type keywords (`fix:`, `feat:`).
- Keep code identifiers, paths, protocol names, issue references, and required trailers exact.
- Address reviewers directly in PR replies (e.g., "Thanks for catching X", never "Per the maintainer's request").

## 2. Stage 1 — Local Commit

Run this stage when the request involves commit messages, staging, commit splitting, or creating a commit:

Run `node <skill-dir>/scripts/inspect-commit-state.mjs` ([scripts/inspect-commit-state.mjs](scripts/inspect-commit-state.mjs)) from the target repo, or use `git` directly to inspect staged, unstaged, and untracked changes, diff stats, recent commits, and active hook or commit-validator configs:

1. **Establish the commit contract:** If a validator or hook checks commit messages, read its config first. Treat its rejection output as authoritative—do not guess variants or bypass it. Otherwise derive format, scopes, language, body style, and trailers from recent commits. Repo rules outrank this Skill.
2. **Isolate scope:** Keep one coherent purpose per commit. Keep regression tests with the implementation they protect unless repo convention splits them. Include lockfiles, migrations, or generated files only when required. Exclude unrelated formatting, local artifacts, secrets (`.env`, keys, tokens), and unrelated edits.
3. **Draft the message:** Follow repo convention first. For Conventional Commits (`<type>(<scope>): <imperative summary>`), pick type and scope from the semantic change, not filenames. Keep the subject concise with no trailing period. Add a body only for *why* or preserved behavior. Omit AI attribution unless required. Never claim unverified tests, platforms, or behavior.
   - **Bad:** `fix: update export.js and csv.js`
   - **Good:** `fix(export): handle empty cells without crashing CSV serialization`
4. **Commit safely (only when explicitly authorized):**
   - Stage only the exact authorized paths or hunks; never run blind `git add -A` / `git add .` across dirty trees.
   - Re-read the complete staged diff and file list to confirm no unrelated, secret, or missing required files are staged.
   - Run any required pre-commit checks not yet completed.
   - Commit without bypassing hooks (`--no-verify` is forbidden; stop and report hook failures). If the selection yields no diff, stop—never create an empty commit.
   - Verify the created commit subject, file list, diff summary, and remaining dirty worktree state. Stop here unless Stage 2 was also explicitly authorized.

## 3. Stage 2 — Remote PR and Review Response

Run this stage when the request involves PR titles/bodies, fork or branch synchronization, pushing, PR creation, or reviewer responses:

Run `node <skill-dir>/scripts/inspect-pr-topology.mjs` ([scripts/inspect-pr-topology.mjs](scripts/inspect-pr-topology.mjs)) from the target repo, or use `git` directly to inspect branch tracking, remotes, ahead/behind counts, commits and diff against the base, worktree state, and PR templates:

1. **Verify live remote and PR state:** Never rely on earlier-turn assumptions or cached local refs—before drafting, pushing, or updating a PR, identify the authoritative base and contributor remote from `git remote -v`, fetch current refs when online (`inspect-pr-topology.mjs` never fetches), inspect live PR state and linked context (guides, templates, issues, review feedback), and review the full diff against the base. Stop and report if remote history diverged, base drifted, or the target PR is no longer open.
2. **Write title and evidence-backed body:** Follow repo title conventions, describing semantic behavior instead of filenames. Omit closing syntax from titles unless required. Adapt the body to the repo's PR template and change size—a small change needs only a tight summary and `Testing`, while larger changes can expand into separate headings. Never drop real details, risks, preserved behavior, or gaps:
   - **Summary (and behavior):** user-visible problem, corrected behavior, and important behavior intentionally preserved.
   - **Root cause:** concrete runtime mechanism, when non-obvious.
   - **Changes & scope:** meaningful implementation changes, reused boundaries, and reached paths/platforms/modes/formats (with evidence gaps).
   - **Testing:** include whenever the change touches code/tests or ran checks—cover **Automated** (exact commands and outcomes), **Artifact or manual** (scenario, environment, observation), and **Unverified** (reachable boundaries not exercised). Omit empty sub-items rather than writing `none`, and never claim unverified platforms, formats, accessibility, or zero impact.
3. **Publish (only when explicitly authorized):**
   - Re-fetch when online and re-verify live remote branch and PR state immediately before pushing, push only the intended branch, and confirm the updated remote ref.
   - Create or update the PR against the authoritative base, then verify its URL, title, body, linkage, branches, and draft state.
   - Never merge, deploy, tag, or delete branches.
4. **Respond to review:** Verify reviewer claims against current code and contracts before editing. State what changed, what stayed unchanged, and what still needs verification. Update the PR body whenever changes alter mechanism, scope, or evidence.

## Gotchas

- **Overstepping granted authority:** stop at the authorized stage (draft, local commit, or PR branch); follow-up updates stay within an open, session-authorized non-default PR branch, never default branches.
- **Staging everything blindly (`git add -A` / `git add .`):** always stage explicit paths or hunks to protect unrelated edits and secrets.
- **Bypassing hooks or rewriting history:** `--no-verify`, `squash`, `rebase`, and `amend` of existing commits are never in scope; hook failures stop execution.
- **Conflating a clean worktree with "nothing to draft":** draft PR prose from branch commits against the authoritative base even when the working tree is clean.
- **Acting on stale remote or PR state:** verify live remotes, fetched refs, and PR status before pushing or updating rather than assuming earlier-turn state or `origin/main`.

## Final Check

Before returning, committing, or publishing, verify:

1. Does the commit or PR represent one coherent purpose against the intended base?
2. Does its language follow user > repository rule > history precedence?
3. Does every behavioral, platform, and test claim have matching evidence, with gaps stated honestly?
4. Are unrelated local edits and newer remote reviewer commits intact?
5. Did execution stop strictly at drafting, staging, committing, pushing, or PR creation as authorized?
