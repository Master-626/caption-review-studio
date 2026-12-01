[简体中文](README.zh-CN.md) · [Try the studio](https://master-626.github.io/caption-review-studio/) · [Watch the recorded review](https://master-626.github.io/caption-review-studio/docs/media/player.html) · [Download](https://github.com/Master-626/caption-review-studio/releases/latest)

# Caption Review Studio

![Caption Review Studio cover featuring the real bilingual harbor review](docs/media/cover.png)

**A second-cut review desk for localization teams.** One reference cue becomes two translated cues; the next two collapse into one. A row-by-row diff stops being useful. Caption Review Studio groups the cues by evidence and lets a reviewer decide what can ship.

### Try a 60-second review

1. [Open the Harbor example](https://master-626.github.io/caption-review-studio/). The cyan-green candidate track begins **1.2 seconds later** than the reference. Select **Split · 1 → 2** and compare the pilot-house clock and the waterline with the two Mandarin cues.
2. Switch to **QA findings**. Find the line about untying the ferry: it starts **2,050 ms** after its reference, **850 ms** beyond the leader. Flag it and add a note. To test reload, enable **Open pair → Remember this workspace on this device** first (already enabled on loopback); then reload. The decision survives.
3. **Export** a Markdown review for the editor and a session JSON for the next reviewer. To resume on another device, open the *same two subtitle files* and restore the session. No server account, API key or upload.

![Reviewing a split across two subtitle tracks](docs/media/studio.png)

### Run offline

Install **Node.js 22.13 or later**. From the [v1.0.0 release](https://github.com/Master-626/caption-review-studio/releases/tag/v1.0.0), download the installable tarball. In the download directory:

```sh
npm install --global --offline --ignore-scripts ./caption-review-studio-1.0.0.tgz
caption-review studio
```

The command opens a loopback-only server at `127.0.0.1:4173`. To use another port or skip opening a browser, run `caption-review studio --port 4180 --no-open`. To run a source checkout, **no install step** is needed:

```sh
node bin/caption-review.js studio
```

### What comes out of a review?

| Output | Use it for |
| --- | --- |
| Alignment groups | Navigate 1:1, up to 1:3/3:1, insertions, deletions and out-of-order unique text. Each group shows its evidence. |
| QA findings | Tune seven thresholds. Inspect duration, line length/count, Unicode reading speed, overlaps, timing order, residual drift and uncertain matches. |
| Session JSON | Portable decisions and notes bound to the ordered input pair, rules and offset. Does not contain the subtitle tracks. |
| Markdown / JSON report | Human-readable handoff or pipeline input with both texts, timecodes, deltas, findings and outstanding decisions. |
| Candidate SRT / WebVTT | Re-serialize the reviewed candidate with its timings and same-format metadata. Approval does **not** silently fix, retime or omit cues. |

```sh
# From a checkout. Each --out must name a NEW directory.
node bin/caption-review.js compare examples/harbor.reference.srt examples/harbor.candidate.vtt --out reports/harbor
node bin/caption-review.js batch examples/batch.json --out reports/drop01 --fail-on open
```

The second command intentionally exits **1**: the sample groups have not been signed off. Outputs are still written. Malformed input exits **2**. See the [CLI cookbook](docs/cli.md) for restoring review sessions, batch failures and recovery.

### Where it fits

Use your existing subtitle editor to author and retime. Use this desk between editorial cuts to decide **which changes need a person** and leave a traceable handoff. It has no video/audio decoding, transcription or translation model. Timing agreement cannot certify the meaning of a translation; same-language move detection needs unique normalized text. Ambiguous scenes need a human editor. [Design evidence and alternatives](docs/research.md) · [Engine and limitations](docs/engine.md) · [Architecture and privacy](docs/architecture.md).

### Reproduce and contribute

```sh
npm ci --ignore-scripts
npm test
npx playwright install chromium
npm run test:e2e
node scripts/package-smoke.mjs
npm run build:site
```

The first test command covers the shared engine and CLI. The browser tests use the **shipped server**, local file inputs and real downloads. The package smoke test packs twice, compares SHA-256, installs without registry access, and runs the installed CLI. [Media capture recipe](docs/media/README.md) · [Contributing](CONTRIBUTING.md).

[MIT](LICENSE). Code, Harbor stories, fixtures and visual identity were created for this project with AI assistance. Screenshots and the silent, captioned walkthrough capture the running software; no film clips, stock footage or customer tracks are included.
