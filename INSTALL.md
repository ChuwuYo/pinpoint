# Install Pinpoint

Pinpoint uses the open Agent Skills format.

## Quick Install

### From terminal

```bash
npx skills add ChuwuYo/pinpoint --skill '*' -g
```

- Omit `-g` to install only in the current project.
- Replace `'*'` with a single Skill name (`pinpoint`, `pinpoint-review`, `pinpoint-deliver`, or `pinpoint-help`) to install one Skill.

### With your agent

Give this prompt to your coding agent:

```text
Install Pinpoint globally from https://github.com/ChuwuYo/pinpoint following INSTALL.md.
```

## Verify

List the globally installed Skills (omit `-g` for project scope):

```bash
npx skills list -g
```

Confirm that all four names appear:

```text
pinpoint
pinpoint-review
pinpoint-deliver
pinpoint-help
```

Then start a new session and invoke `pinpoint-help` by name (or via your agent's native Skill trigger).

## Update & Remove

Update globally installed Skills:

```bash
npx skills update -g
```

Remove all four Pinpoint Skills globally (omit `-g` for project scope):

```bash
npx skills remove pinpoint pinpoint-review pinpoint-deliver pinpoint-help -g
```

## Installation Boundaries

- Installation does not authorize repository edits, commits, pushes, PR creation, or deployment.
- Do not install globally when the user requests project-only scope.
- Do not install across unrelated agents unless the user requests that scope.
- Do not replace an existing Skill or command with the same name when ownership is unclear.
