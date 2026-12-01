# Why a cut-review desk?

## The observed failure

A subtitling reviewer [described a proofreading handoff](https://www.reddit.com/r/TranslationStudies/comments/ov88ea/what_is_the_best_software_for_proofreading/): changes to spotting and segmentation made it difficult to keep corresponding lines in view while tracking edits. This is one public practitioner report, not a survey or a finding about every version of an editor. The [Subtitle Edit point-sync documentation](https://github.com/SubtitleEdit/subtitleedit/blob/main/docs/features/point-sync-via-other.md) independently describes why two subtitle files do not necessarily line up cue by cue.

## Overlap with existing tools

| Tool | What its maintainers actually document | Our boundary |
| --- | --- | --- |
| [Subtitle Edit](https://nikse.dk/SubtitleEdit/) | Compare, split/merge, synchronize, translate and fix errors; [point sync](https://www.nikse.dk/se/) can use corresponding lines from another subtitle. | Keep using it to edit. Here the unit of sign-off is a group of reference/candidate cues plus evidence and a resumable decision. |
| [Aegisub timing post-processor](https://aegisub.org/docs/latest/timing_post-processor/) | Lead-ins/outs, adjacent timing and keyframe snapping for authoring. | This desk accepts two already exported tracks. It neither reads keyframes nor writes corrective timing behind the reviewer's back. |
| Text diff / spreadsheet | A same-language text change can be easy to scan manually. | Preserve timing words, cue group membership and review notes together; make a split visible even when languages share no words. |

The design inference is modest: build a portable second-cut approval record, not another complete editor or a claim that competitors have no review features. No interviews, market-size estimates or comparative accuracy scores are implied.

## How this shaped the release

- A deterministic rule must explain why two cues are paired; unrelated translated strings are not semantic evidence.
- A uniform new leader and a single late line need **different** treatment. Preserve both raw and residual delta.
- A session applied to a different edit is worse than no session. Reject it before mutating the active review.
- A local workstation and a batch gate should yield the same results. Both call the same ESM core.
- Test the original two-cut Harbor story against its authored cue relationships. This validates that scenario, not subtitle alignment in general.
