# Architecture and data boundary

```text
UTF-8 subtitle pair ──→ parse ──→ align ──→ QA ──→ shared review model
                                                        │
                                 browser decisions ─────┤
                                 portable session ──────┤
                                                        ├─ Markdown & JSON evidence
                                                        └─ same-format candidate
```

**src/core** is browser/Node ESM with no runtime packages. The parser preserves file order and metadata. The aligner works in integer milliseconds; the QA module evaluates the resulting groups and delivered cue timings. The review module binds decisions to inputs and constructs reports. See the [engine notes](engine.md) for the actual search limits, grouped transitions and confidence interpretation.

**src/web** renders the group queue, dual timeline and reviewer panel. Inputs are decoded locally with a fatal UTF-8 decoder, not sent to the HTTP server. Imported subtitle tags and notes are displayed as text. **src/node** provides the identical review engine to compare/batch commands, and a static GET/HEAD loopback server. That server only exposes named asset classes in the distribution; it does not host your working directory. The optional GitHub Pages demo serves a copy of the static app. Use the local package if even the initial page request must stay offline.

**Persistence.** The browser can save one workspace, including the original text and decisions, in localStorage. The installed loopback studio remembers by default. The hosted demo starts session-only unless you explicitly opt in. This is not encrypted storage. On a shared machine, disable “Remember this workspace” or choose “Forget saved copy” before opening confidential work. A different port, browser profile, private window or storage eviction may hide or remove the saved copy. Export a portable session before opening another pair. No accounts, multi-user locking, background synchronization or audit-grade reviewer identity are provided.

**Portable identity.** Hash each track's decoded UTF-8 text with SHA-256 after stripping one optional leading BOM. Hash the namespace plus the two hex digests in reference/candidate order. Filenames are not identities; line endings and text edits matter. A session stores its schema, ordered-pair fingerprint, complete threshold set, manual offset (null for auto) and a group-ID map of status/note. Restoration validates all entries before replacing any decisions. The session is a mutable handoff, not a signed attestation. Changing rules interactively carries existing notes/decisions only to groups that retain the same membership; check the newly evaluated findings before signing off.

**Reports and confidentiality.** Reports intentionally include *both* tracks' cue text, input basenames and reviewer notes. Sessions omit the track payloads but include notes, which can still be sensitive. Batch failures may show local paths. Do not publish reports or sessions unless authorized. On the shared hosted demo, keep private work off persistent storage; a per-project storage key is not browser origin isolation. There are no upload endpoints, analytics, remote fonts or third-party runtime libraries. Using GitHub Pages exposes normal web requests for static assets to the hosting provider.

**Limits.** Maximum 8 MiB per input track and 20,000 cues/track. Large comparisons run synchronously: the browser can pause during alignment; prefer the CLI for the batch queue. Only a constant alignment baseline is estimated. Nonlinear drift, different speech order across languages, long disjoint recuts, overlapping speakers and repeated phrases may need human checking in an editor. You can record objections, not hand-author a new matching graph or edit source cue text in this version.

**Build.** Source modules are the runtime: no generated bundle, minifier, remote script or compilation step. The CLI tarball is allowlisted in package.json. npm pack uses repeatable tar metadata; compare builds with the same Node/npm version and LF checkout. The Pages build copies only static review assets, examples and public demo media. CI runs core/CLI/package tests on Node 22/24 and real Chromium tests on Linux. All development fixtures, visual assets and media are covered by the repository MIT license unless explicitly stated.
