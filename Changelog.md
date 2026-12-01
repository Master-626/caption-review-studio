# Release notes

## 1.0.1 — First review desk

The first formal release includes a CI-driven test fix: the handoff check waits until asynchronous session restoration finishes before reading the restored note. The initial 1.0.0 source tag remains available; no release assets were published for it.

This release covers the handoff between an editorial reference and a subtitle delivery. The original Harbor example shows a constant leader, one split, one merge, an insertion, a deletion and a late line in a Mandarin candidate. A second same-language fixture changes the order of two lines.

- Parse, inspect and write UTF-8 SRT / WebVTT. Keep same-format cue IDs, timing settings and WebVTT metadata; malformed timestamps include the source line.
- Review explained groups on two interactive tracks; filter structural changes, open findings and decisions; approve or flag with a note.
- Resume a review in the installed browser desk or exchange a version-bound JSON session. Produce a Markdown handoff, machine-readable evidence or same-format candidate.
- Process named batches with separate review/QA gates, per-job errors and non-overwriting outputs.

**Known limits.** No translation semantics, video preview, automatic timing edits or arbitrary many-to-many correspondence. Cross-language reorderings can look like plausible timing matches. Reports contain both subtitle texts and notes.

**Install.** With Node 22.13+, download the release tarball and run `npm install --global --offline --ignore-scripts ./caption-review-studio-1.0.1.tgz`. Then run `caption-review studio`. No registry publication or cloud account is required. The release also includes the full source ZIP, SHA-256 checksums and the silent, captioned demonstration (caption file is also in the source ZIP).
