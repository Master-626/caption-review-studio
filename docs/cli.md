# CLI cookbook

In an installed distribution use `caption-review`. From a source checkout substitute `node bin/caption-review.js`. All commands below assume the current directory contains the source examples.

## Compare, decide, hand off

```sh
caption-review compare examples/harbor.reference.srt examples/harbor.candidate.vtt --format md
caption-review compare examples/harbor.reference.srt examples/harbor.candidate.vtt --out reports/cut01
caption-review studio
```

Without `--out`, compare prints JSON by default, or Markdown with `--format md`. An output folder contains **report.json**, **report.md**, **session.json**, and **candidate.vtt** (or candidate.srt). Timings in JSON are integer milliseconds. Cue numbers in reports are one-based; raw engine index arrays are zero-based. A note can remain attached to a pending group. A flagged group is reviewed, but not approved.

In the browser open the same pair, approve/flag and annotate groups, export a portable session. To enforce a release gate on that actual review:

```sh
caption-review compare examples/harbor.reference.srt examples/harbor.candidate.vtt --session handoff.json --out reports/signed-cut01 --fail-on open
```

Rules and offset default to those in the session. Input changes, mismatched explicit settings, unknown group IDs, invalid statuses and unsupported schemas fail rather than partially restoring a session. With no session every group starts pending. Pass `--fail-on flagged` to check a saved session for explicitly flagged groups in either `compare` or `batch`. Never expect an unattended run to approve itself.

## Rules and alignment

```json
{"maxCps":16,"maxLineLength":32,"minDurationMs":800,"maxDriftMs":300,"minConfidence":0.65}
```

Save this as rules.json; add `--rules rules.json`. Unspecified values use the [defaults](engine.md#qa-profiles). A threshold of **null** disables that threshold only. Unknown keys, negative limits and inverted duration ranges fail. `--offset-ms 1200` means the candidate has a positive 1.2 s leader, **not** that timestamps should be rewritten. Use `--offset-ms 0` to disable automatic baseline estimation.

| Gate | Returns code 1 when… |
| --- | --- |
| none (default) | Never; findings and pending decisions remain visible. |
| open | Any group is flagged or pending. |
| flagged | At least one group is flagged in the restored review. Pending groups are allowed. |
| error | At least one error-level QA finding exists, even if reviewed. |
| warning | *Any* QA finding exists, even if reviewed. |

Code **0** means processing completed and the selected gate passed. **1** is a completed run that failed a gate; **2** is bad input or I/O. Code 2 takes precedence in a mixed batch. For an audit supporting both approval and quality gates, examine the two independent dimensions in report.json.

## Batch and recovery

```sh
caption-review batch examples/batch.json --out reports/drop01 --fail-on open
```

A version-1 JSON manifest contains a `jobs` array of 1–1,000 entries. Each entry has a unique case-insensitive `id`, `reference`, `candidate`, and an optional `session` filepath. Omit `session` to start a new review. Existing manifests can also use `null` or an empty string for the same behavior. Input paths resolve **relative to the manifest**, not the terminal. Use IDs of up to 64 ASCII letters/digits/hyphens/underscores starting with a letter/digit. Windows device names are reserved. Treat manifests as instructions to read the paths listed in them: only run your own or ones you have inspected.

| Failure | What to do |
| --- | --- |
| File/line error on a malformed cue | Correct the timestamp/separator in a copy; retry import. The browser leaves the previously loaded pair active. |
| A bad member of a batch | Read index.json. Successful jobs retain their own reports. Fix the bad input, make a one-job manifest and rerun in a new directory. |
| Disk full / interrupted write | An output folder without a finished index may be incomplete. Do not promote it. Free space and rerun into a fresh directory. |
| Output already exists | Choose another directory. No automatic overwrite, deletion or mutation of inputs. |
| Session rejected | Restore with the exact originals in the same order, including their line endings. To review a new cut, start a new session. |
| Browser quota or disabled storage | Export session JSON, keep the input files alongside it, then reopen the exact pair and restore. |
| Port unavailable | Use `studio --port 4180 --no-open`. Opening another port starts a separate browser storage origin. |

To verify the original Harbor edit, expect exactly one split, one merge, one deletion and one insertion. For a same-language moved passage, compare the two moved.*.srt files instead.
