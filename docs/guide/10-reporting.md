# 10. Reporting & auditing

Two related things live here. The **session audit log** records what the gate actually did over time. The **`signoff-report`** command turns the vault into an approval coverage report, and can optionally fuse the audit log and approvals with Anthropic org usage data into one view. Both are useful before a release review meeting, for tracking progress across a sprint, and for answering "who did what, when" after the fact.

---

## The session audit log

Every time the gate makes a decision, and every time a document is published or submitted through the MCP server, SignOff appends one line to an audit log inside the vault. This is separate from the approval records: approvals capture the review outcome, while the audit log captures the stream of gate activity that happened under it.

Each entry is **metadata only**. It records the session, a timestamp, the actor's email, the feature, the repository, the tool, and whether the action was allowed or blocked. It never contains prompt text, file contents, or diffs.

The log lives in the vault under `audit/`, in one file per writer per day (for example `audit/jane-corp-com-2026-07-03.jsonl`). Splitting the files this way keeps two people working at the same time from colliding on one file. The entries are append only, and the desktop app commits them when you **Sync**, so after a sync you see the activity from other people's sessions too.

Two ways to read it:

- **In the desktop app:** open a feature and select the **Audit** tab in the inspector for a read only, newest first list of that feature's gate decisions. See [Reviewing & approving](04-reviewing-and-approving.md).
- **Across the whole vault:** run `signoff-report` (below), which folds the gate allow and block counts into its per person, per day rows.

Recording is best effort and fail open by design: if writing an audit entry ever fails, the gate outcome and the MCP tool call are unaffected. The log is an observation of the decision, never part of making it.

---

## The `signoff-report` command

`signoff-report` reads your vault and prints a coverage report to stdout.

```
signoff-report [--vault <path>] [--format md|csv] [--since <YYYY-MM-DD>] [--until <YYYY-MM-DD>]
```

| Flag | Default | Description |
|------|---------|-------------|
| `--vault <path>` | `./.signoff` | Path to the SignOff vault directory |
| `--format md\|csv` | `md` | Output format, Markdown or CSV |
| `--since <YYYY-MM-DD>` | 30 days ago | Start of the window for the org monitoring section (UTC) |
| `--until <YYYY-MM-DD>` | today | End of the window for the org monitoring section (UTC) |

The command exits with code `0` on success, `1` if the vault cannot be read, and `2` if you pass an unrecognized `--format` value. A missing Anthropic key is a normal state, not an error, so the command still exits `0` and prints the local sections.

---

## What the report covers

The report covers **spec** and **plan** documents only. ADR documents are tracked in the vault but are not included in report coverage.

For each feature the report shows:

| Column | Values |
|--------|--------|
| Feature | The feature slug (e.g. `user-auth`) |
| Spec | `approved`, `in_review`, `pending`, `rejected`, or `—` (not published) |
| Plan | Same as Spec |

A `(stale)` suffix appears when the document has changed since it was last approved, meaning the approval was granted on an earlier version of the file.

The report header shows aggregate counts:

- **Features**: total number of features in the vault
- **Approved spec**: count and percentage of features with an approved spec
- **Approved plan**: count and percentage of features with an approved plan
- **Stale approvals**: total number of stale spec or plan approvals across all features
- **By status (spec+plan docs)**: breakdown of all spec+plan document statuses: how many are `approved`, `in_review`, `pending`, `rejected`, or have no document (`none`)

---

## Example invocations

Run from your project root (where `.signoff` is the subdirectory):

```sh
signoff-report
```

Specify a vault in a different location:

```sh
signoff-report --vault /path/to/project/.signoff
```

Write a Markdown report to a file:

```sh
signoff-report --vault ./.signoff --format md > approval-report.md
```

Write a CSV for import into a spreadsheet or dashboard:

```sh
signoff-report --vault ./.signoff --format csv > approval-report.csv
```

---

## Sample Markdown output

```markdown
# SignOff approval report

- Features: 4
- Approved spec: 3/4 (75%)
- Approved plan: 2/4 (50%)
- Stale approvals: 1
- By status (spec+plan docs): approved 5 · in_review 1 · pending 0 · rejected 0 · none 2

| Feature | Spec | Plan |
|---|---|---|
| billing | approved | approved |
| notifications | approved | approved (stale) |
| payments | approved | in_review |
| user-auth | approved | — |
```

The `(stale)` flag on `notifications / Plan` means the plan document was edited after its approval, it needs re-review.

---

## Sample CSV output

```csv
feature,spec,plan,spec_stale,plan_stale
billing,approved,approved,false,false
notifications,approved,approved,false,true
payments,approved,in_review,false,false
user-auth,approved,,false,false
```

CSV columns: `feature`, `spec`, `plan`, `spec_stale`, `plan_stale`. Empty `spec` or `plan` cells mean the document has not been published. The `spec_stale` and `plan_stale` columns are `true`/`false` strings.

---

## Org monitoring: fusing local and Anthropic data

`signoff-report` can add an **org monitoring** section that combines what your vault knows locally (approvals and the audit log) with what Anthropic knows about your organization's Claude Code usage. The two sides are joined on **actor email plus date**, so each row is one person on one day.

This section is gated on an Anthropic organization Admin API key, read from the `ANTHROPIC_ADMIN_KEY` environment variable:

```sh
export ANTHROPIC_ADMIN_KEY=sk-ant-admin-...
signoff-report --since 2026-06-01 --until 2026-06-30
```

When the key is present, the command calls two Anthropic Admin endpoints for the chosen window: the Claude Code Analytics report (sessions, commits, pull requests, lines of code, tokens, and cost per user per day) and the Compliance activity feed (per user activity counts). It merges those figures with the local approval counts and the gate allow and block counts from the audit log.

When the key is **absent**, nothing is sent over the network. The report still renders, showing the local columns and marking the Anthropic columns as not configured. This is why the command exits `0` either way: an unset key is a normal state.

A few practical notes:

- **The key is org scoped and lives only in the environment.** SignOff never stores it in the vault, never reads it from a prompt, and never writes it to output or logs. Provide it as a CI secret or a shell export for the reporting run only.
- **The join is by email and day.** Set your git `user.email` to the same address as your Anthropic account so your local rows and your Anthropic rows land on the same line. SignOff normalizes case and surrounding spaces, but the address itself has to match.
- **Rows are kept from both sides.** A day with approvals but no Anthropic usage, and a day with Anthropic usage but no local activity, both appear. Nothing is dropped. Cells with no Anthropic data show as `—` in Markdown and as empty fields in CSV, which is distinct from a real zero.
- **Adapter errors do not abort the run.** If one Anthropic endpoint returns an error (for example a `403` from a key that lacks a scope), the report notes it and still renders the local data and whatever else succeeded.

Publishing the libraries to npm is not required for any of this. The report reads the vault on disk and calls Anthropic directly.

---

## Using the report in practice

**Before a release gate meeting:** run `signoff-report --format md` and paste the output into your meeting notes or a pull request description. The aggregate line gives reviewers an instant summary; the per-feature table lets them spot gaps.

**In a CI/CD dashboard:** add a step that runs `signoff-report --format csv` and uploads or posts the CSV to your reporting tool. The CSV format is stable and easy to parse.

**Tracking stale approvals:** the `Stale approvals` count and `(stale)` row annotations tell you which documents need re-review after late edits. A stale plan approval will also cause the `signoff-ci check` to fail, the CI check verifies the approved content hash. Fix by requesting a fresh review and re-approval in the SignOff desktop app.

---

## Scope notes

- ADR documents are not included in report coverage. The report covers spec and plan only. This is a known limitation, ADRs appear in the vault and can be approved, but they do not show up in the report output.
- Categories, tags, and ticket data are not included in the report output. See [Organizing work](09-organizing-work.md).
- The report reads directly from the vault on disk. If your vault is a separate git repository (as in CI setups), run `git pull` in the vault directory first, or use `signoff-ci clone-vault` to get a fresh copy.

---

## See also

- [Reviewing & approving](04-reviewing-and-approving.md): the Audit tab in the desktop inspector
- [Reference](12-reference.md): the `audit/` layout, `ANTHROPIC_ADMIN_KEY`, and `signoff-report` flags
- [Organizing work](09-organizing-work.md): categories, tags, and tickets
- [GitHub enforcement](11-github-enforcement.md): how stale approvals block PRs in CI
- [Feature tiers](06-feature-tiers.md): how tier affects what must be approved
