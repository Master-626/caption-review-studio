# Inside the comparison engine

The two files are evidence, not edit commands. A group proposes which reference
and candidate cues to review together. **A 94% score means strong agreement
with this heuristic, not a 94% probability that the translation is correct.**
The engine never retimes the candidate. There is no media, translation API,
training corpus, network lookup or embedded semantic model in the algorithm.

## Read and write

`parseSubtitles(text, 'auto' | 'srt' | 'vtt')` accepts decoded text. A leading
WEBVTT signature selects VTT; otherwise it attempts SRT. Both readers use
integer milliseconds, reject invalid timestamp fields and non-positive intervals,
and identify the offending 1-based input line. Empty cue payloads are retained
for QA. Empty tracks can represent complete insertion/deletion.

The parser keeps file order, not a time-sorted reconstruction. On a same-format
`writeSubtitles(doc)` it retains cue identifiers (including missing identifiers),
payload line breaks, the first newline convention, BOM, timing-line spelling
when unchanged, and trailing timing settings. VTT additionally keeps the
signature, header metadata, and the relative placement of NOTE/STYLE/REGION
blocks; these are inert text and are **not rendered as HTML or CSS**. An edit to
one cue need not erase the settings of the next. Block separators and the final
newline are normalized: it is not a general-purpose byte-identical serializer.
On cross-format write, only times and raw cue payloads transfer; VTT styles,
region definitions, IDs, and format-specific timing settings do not translate.
There is no markup transcoder.

Accepted conveniences include unnumbered SRT, dot fractions in SRT and common
position suffixes; WebVTT timestamps may omit the hours. This is a strict
delivery-file reader, not a conformant playback implementation: a malformed
block or a missing cue separator fails the import instead of being silently
discarded. Cue settings, header metadata, and payload markup are preserved
as text, not validated as a complete WebVTT or CSS grammar. In particular,
X-TIMESTAMP-MAP is preserved, but matching compares the printed local cue
clocks, not HLS MPEG timestamps. NUL characters fail import. UTF-16/legacy
encoding detection, SSA/ASS, TTML, embedded media tracks and OCR are out of
scope. Convert those inputs to UTF-8 separately.

Format references: [W3C WebVTT file structure](https://www.w3.org/TR/webvtt1/#file-structure)
and [Library of Congress: SubRip](https://www.loc.gov/preservation/digital/formats/fdd/fdd000569.shtml).

## Matching

1. **Anchors.** Normalize case and Unicode compatibility forms; remove markup,
   punctuation and whitespace for comparison only. A normalized string at least
   three UTF-16 units long that occurs exactly once in each file locks an exact
   pair. A longest increasing subsequence identifies the order-preserving chain.
   Exact pairs that cross this chain are reported as moves. With a two-line
   swap it is impossible to tell which sentence the editor physically moved:
   the deterministic chain reports one consistent explanation, not intent.
2. **Offset.** `offsetMs = candidate.start − reference.start`, so **+1200 ms**
   means the candidate starts 1.2 s later. A manual integer overrides estimation.
   Otherwise a majority cluster of at least two ordered text-anchor shifts
   supplies a median. Without that, up to 96 reference intervals vote on nearby
   candidate intervals at proportional file positions. The best shift needs
   multiple supporting starts, duration agreement, improvement over zero, and
   separation from competing shifts. Weak/repetitive evidence leaves the
   offset at zero (`offsetSource: "none"`), not a claim of synchronization.
3. **Between anchors.** A dynamic program chooses among 1:1, 1:2, 2:1,
   1:3, 3:1, insertion, and deletion. A pair's cost combines time intersection
   over union, centre displacement, duration ratio, and normalized character
   bigram overlap. Bigram sets use at most the first 192 Unicode code points per
   merged span. Exact text remains useful across cuts; different-language
   proposals may rely on time alone. Every extra grouped child incurs a
   penalty; weak spans do not qualify, and child midpoints must fit the proposed
   opposite interval unless there is strong textual evidence. Substantially
   concurrent children (often different speakers) cannot form a timing-only
   split or merge.
4. **Evidence.** Each group owns indices into the two unmodified inputs (zero
   based). Every cue appears exactly once on its own side. Group IDs encode
   one-based membership, e.g. `r2:c2.3`; they are meaningful only for that
   source pair. `deltaMs` is the raw candidate-minus-reference start difference.
   `residualMs` subtracts the global offset. Absence of either side yields
   null for both, not a synthetic zero. Similar neighbouring time spans reduce
   confidence when exact anchors cannot disambiguate them.

**Scale and limits.** Maximum 20,000 cues per track. For a gap of n×m rows,
up to 45,000 cells are searched exactly. Above that, search is restricted to a
14–56-cell half-band around proportional file position, plus the change in
centre between rows to keep paths connected. Costs retain four rows; trace
retains one byte per visited cell. This is deliberately bounded, not an
exhaustive arbitrary permutation solver. Long bilingual scene moves, sustained
speed changes, heavy asymmetric cuts and 4-to-1 or many-to-many resegmentation
can remain wrong or unmatched. Compare reel-sized segments or enter a known
offset and re-review. Common phrases can be accidental exact anchors;
plausible timings do not establish semantic equivalence.

## QA profiles

The defaults are starting points, **not broadcast or language-specific
standards**. Pass only overrides to `checkQA(ref, cand, groups, rules)`. Numeric
thresholds are inclusive (only values outside the limit are flagged); `null`
disables that numeric check, and `0` is a real threshold. Unknown/contradictory
rules, negative values and invalid types throw rather than weakening a gate.

| Key | Default | Meaning |
| --- | ---: | --- |
| maxCps | 20 | Visible graphemes per second, including internal spaces |
| maxLineLength | 42 | Visible graphemes per trimmed line |
| maxLines | 2 | Payload lines per candidate cue |
| minDurationMs | 700 | Shortest candidate display interval |
| maxDurationMs | 7000 | Longest candidate display interval |
| maxDriftMs | 500 | Maximum absolute **residual** displacement at either boundary; start has reporting priority |
| minConfidence | 0.60 | Minimum group heuristic confidence, in [0,1] |

All except `maxCps` and `minConfidence` take integer values or null. Counts use
Unicode grapheme segmentation, strip common subtitle tags and inline VTT clocks,
and decode common/numeric entities. Line breaks and outer line spaces do not
count toward speed. Grapheme counts are not pixel widths; no assigned speaker,
font metrics, punctuation rhythm, or target-language speed policy is inferred.

Structural checks remain active: empty candidate cues and reference cues with no
candidate are **errors**; candidate insertions, order changes, out-of-order
timestamps, and overlaps are **warnings**. Overlap checks sort by time only for
that check, cover nested intervals, and report one earlier active cue per later
cue; intentional multi-speaker overlaps may be valid. Threshold breaches are
warnings. Findings include `groupId/code/severity/message`, plus candidate index,
measured value or limit where applicable. A human decision and its rationale
belong in the review record; they do not rewrite the subtitle.

## Reproduce the example

With the supplied Harbor tracks and defaults, expect **+1200 ms** from the timing
vote: reference 2 splits into candidate 2–3; reference 3–4 merge into candidate
4; candidate 6 is new; reference 6 disappears. Reference 8 starts at 31.200 s,
candidate 8 at 33.250 s: raw +2050 ms, residual +850 ms. The moved example
instead has unique same-language lines whose relative order changes.

Run the dependency-free core suite:

```sh
node --test test/subtitles.test.js test/align.test.js test/qa.test.js
```

### Reproducible engine benchmark

From a source checkout run `node scripts/benchmark.mjs 1000 5000 20000`.
Each size uses a fresh process and the same deterministic generator (seed 92418):
irregular English/CJK intervals, a +1200 ms leader, one split and one merge
per 20 reference cues, and no shared exact text anchors. The script asserts
the global shift and **every** expected grouping before printing a JSON record.
One run on Node v24.19.0 / Windows x64:

| Cues per file | Exact groups / expected | Alignment only | Process peak RSS |
| ---: | ---: | ---: | ---: |
| 1,000 | 950 / 950 | 58 ms | 57 MiB |
| 5,000 | 4,750 / 4,750 | 190 ms | 92 MiB |
| 20,000 | 19,000 / 19,000 | 339 ms | 158 MiB |

Wall time varies by machine and band width. The peak is for the entire
benchmark process, including inputs and assertion. Neither number measures UI
rendering, parsing, QA, disk I/O, or handoff export. This synthetic ground
truth is a regression check, **not** an accuracy claim for natural subtitles.
Dense same-language cues can require many more bigram comparisons than this
disjoint-alphabet dataset. The 20,000-cue / 8 MiB-per-file application caps
limit input, not latency. Perfectly periodic timing can support several offsets
equally well: when the result says no offset evidence, enter a known leader
length or compare a section with distinctive timing.
