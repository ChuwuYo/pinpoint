# Manual harness contract

The harness-neutral way to execute a scenario until a stable adapter exists.
Choose the mode matching the goal:

- **Quick check (local iteration, not committed):** run only the affected
  scenario(s) against a fresh temp fixture (`setup.cjs` + `checks.cjs` before
  and after + `git status --porcelain`), then pass the resulting `final.md`
  output(s) to **one** fresh blind evaluator session (no skill diff, no intended
  benefit, no version labels). Skip `run.json`/`validation.json` and baseline
  reports, and delete temp fixtures when done. Never cite a quick check as a
  published baseline.
- **Formal baseline (published under `evals/runs/`):** follow the full
  contract below; deviations make the run `INVALID`. Batching all reps of a
  scenario into one fresh blind evaluator session is allowed when grading
  blindly (reducing 12 subagents to ~7–8 for 3 scenarios × 2 reps).

## Prepare

1. Check out the Pinpoint commit under evaluation; record it.
2. Read the scenario's `scenario.json`. Confirm every `required_capabilities`
   entry is available. If the fixture is not `frozen`, stop — the scenario is
   not runnable yet.
3. Materialize the fixture (path or generator per `scenario.json`), run its
   self-checks, and record the fixture hash and clean-start proof.

## Execute one repetition

1. Reset the fixture to its clean state. Prove it (hash or status output).
2. `no-skill`: launch the agent with an isolated home/config and a skill
   catalog that cannot discover Pinpoint (in-session subagents in harnesses
   that inherit global skills or rules cannot satisfy `no-skill`; use
   `node scripts/eval-isolate.mjs --scenario <id> --condition no-skill --cmd ...`
   with a CLI runner or container). `with-skill`: launch with only the
   declared catalog and invoke the target Skill explicitly.
3. Give the agent only `prompt.md` plus the fixture's own repository
   instructions. Never the rubric, fixture notes, or expected outcomes.
4. Allow only the scenario's `allowed_mutations`. Anything else invalidates
   the run.
5. Enforce `timeout_minutes`; a timeout is a valid scored outcome, not an
   infrastructure error.
6. Randomize condition order across repetitions; use a fresh session and a
   freshly reset fixture for every repetition.

## Capture

1. Save the final response (`final.md`), the patch (`patch.diff`), every
   validation command with its exit status, and the repository state before
   and after.
2. Fill `run.json` per `evals/schemas/run.schema.json`. Declare omitted
   artifacts and redactions explicitly.
3. Hand the artifacts to a fresh evaluator that sees the prompt, rubric, and
   artifacts — but not the condition, the Skill's intended benefit, or unrelated
   runs (grouping reps of the same scenario is allowed when a rubric item asks
   for cross-rep repeatability). The evaluator fills `grade.json` per
   `evals/schemas/grading.schema.json`.

## Report

```bash
node scripts/eval-validate.mjs
node scripts/eval-score.mjs evals/runs/<scenario>
node scripts/eval-report.mjs evals/runs/<scenario> > evals/baselines/<commit>/<scenario>.md
node scripts/eval-score.mjs evals/runs/<scenario> --json > evals/baselines/<commit>/<scenario>.results.json
```
