# Reproduce the studio walkthrough

The two PNGs are screenshots of the actual locally served app. The cover composes the unmodified split screenshot with the original project mark. The MP4 records user actions in the same Chromium session, not a slideshow. It has no audio; turn on the timed English captions in the [player](./player.html).

Run from the source checkout:

```sh
npm ci
npx playwright install chromium
npm run test:e2e
# FFmpeg with libx264 on PATH. FFMPEG can also point to a full executable.
node scripts/capture-media.mjs
node scripts/verify-media.mjs
```

For a system installation of Chrome or Chromium set `CAPTION_BROWSER_PATH` to its executable. Capturing requires Playwright's FFmpeg helper (`npx playwright install ffmpeg` when using an existing browser). The capture script reports the temporary folder holding the untouched recording and a 320 × 160 cover thumbnail; inspect the thumbnail and full-size screenshots before publishing. To test an already published MP4, pass its direct HTTPS URL to the verification script. This checks playback, frame decoding and a seek through the end of the movie in a real browser. Do not use the recorder on private projects.

These media use the original harbor example subtitles distributed with the project, under its MIT license.
