# Contributing

Use original or redistributable subtitle examples. An effective matching issue contains two short tracks, the expected cue groups, the settings used, and the observed report. Replace personal text and paths before opening a public issue. Never attach customer subtitles, film footage, private exports or credentials.

Run `npm ci --ignore-scripts`, `npm test`, and `npm run test:e2e` (install Chromium first with `npx playwright install chromium`). A fix that changes proposed groups should include a deterministic regression test clarifying **why** the new match is better. Changes to session identity need explicit migration or a schema bump.

Source, original fixtures, documentation and contributions are licensed under MIT. The optional Playwright development dependency uses Apache-2.0 and is not bundled in the runtime distribution. Chromium and FFmpeg are development/recording tools, not redistributed with the package.
