import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { launchBrowser, launchStudio, ready } from './harness.js';

let server, browser;
before(async () => { server = await launchStudio(); browser = await launchBrowser(); });
after(async () => { try { await browser?.close(); } finally { await server?.stop(); } });

function fixture(name, text) {
  return { name, mimeType: 'text/plain', buffer: Buffer.from(text) };
}
async function download(page, selector) {
  if (!(await page.locator(selector).isVisible())) await page.locator('#open-export').click();
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.locator(selector).click()
  ]);
  const result = await readFile(await file.path(), 'utf8');
  await page.keyboard.press('Escape');
  return result;
}
async function cleanPage(t) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 920 } });
  t.after(() => ctx.close());
  const page = await ctx.newPage();
  page.setDefaultTimeout(6000);
  const external = [], errors = [];
  ctx.on('request', req => {
    if (/^https?:/.test(req.url()) && new URL(req.url()).origin !== new URL(server.url).origin) {
      external.push(req.url());
    }
  });
  page.on('pageerror', err => errors.push(err.message));
  t.after(() => { assert.deepEqual(external, [], 'unexpected network dependency'); assert.deepEqual(errors, []); });
  await ready(page, server.url);
  return page;
}

test('review a bilingual split, restore a note after reload, export a handoff and reopen it in a fresh browser context', async t => {
  const page = await cleanPage(t);
  const split = page.locator('.group-row[data-kind="split"]').first();
  await split.click();
  const note = 'Both candidate cues retain the harbor instruction.';
  await page.locator('#note').fill(note);
  await page.locator('#flag').click();
  await page.locator('#filter').selectOption('flagged');
  assert.equal(await page.locator('.group-row').count(), 1);
  await page.reload();
  await ready(page);
  await page.locator('#filter').selectOption('flagged');
  await page.locator('.group-row').first().click();
  assert.equal(await page.locator('#note').inputValue(), note);
  const session = await download(page, '#download-session');
  const report = await download(page, '#download-report');
  assert.ok(report.includes(note));
  const json = JSON.parse(await download(page, '#download-json'));
  assert.equal(json.summary.decisions.flagged, 1);
  assert.ok(json.groups.some(g => g.kind === 'split' && g.decision.status === 'flagged' && g.decision.note === note));
  const candidate = await download(page, '#download-candidate');
  assert.match(candidate.replace(/^\uFEFF/, ''), /^WEBVTT/);
  const fresh = await cleanPage(t);
  await fresh.locator('#open-import').click();
  await fresh.locator('#restore-file').setInputFiles(fixture('handoff.json', session));
  // Selecting a file starts async reading, alignment and hash verification. The
  // input event itself does not mean the imported decisions have been applied.
  await fresh.locator('#import-dialog').waitFor({ state: 'hidden' });
  await fresh.locator('#status').filter({ hasText: 'Restored review decisions' }).waitFor();
  await fresh.locator('#filter').selectOption('flagged');
  await fresh.locator('.group-row').first().click();
  assert.equal(await fresh.locator('#note').inputValue(), note);
  await fresh.locator('#filter').selectOption('all');
  const merge = fresh.locator('.group-row[data-kind="merge"]').first();
  await merge.click();
  await fresh.keyboard.press('a');
  await fresh.locator('#filter').selectOption('approved');
  assert.equal(await fresh.locator('.group-row[data-kind="merge"]').count(), 1);
});

test('recover from a malformed local candidate, apply a stricter QA rule and read the exported evidence', async t => {
  const page = await cleanPage(t);
  const ref = fixture('ferry.srt', '1\n00:00:00,000 --> 00:00:03,000\nFerry.\n');
  const cand = fixture('ferry.vtt', 'WEBVTT\n\n00:00.000 --> 00:03.000\nFerry to Pier 3.\n');
  await page.locator('#open-import').click();
  await page.locator('#reference-file').setInputFiles(ref);
  await page.locator('#candidate-file').setInputFiles(fixture('broken.srt', '1\ninvalid clock --> nowhere\nBroken\n'));
  await page.locator('#import-pair').click();
  await page.locator('#import-error').filter({ hasText: /\S/ }).waitFor();
  await page.locator('#candidate-file').setInputFiles(cand);
  await page.locator('#import-pair').click();
  const baseline = JSON.parse(await download(page, '#download-json'));
  assert.equal(baseline.summary.qaFindings, 0);
  const unrelated = JSON.parse(await download(page, '#download-session'));
  unrelated.fingerprint = 'a'.repeat(64);
  await page.locator('#open-import').click();
  await page.locator('#restore-file').setInputFiles(fixture('unrelated.json', JSON.stringify(unrelated)));
  await page.locator('#import-error').filter({ hasText: /different|mismatch|do not match/i }).waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#open-rules').click();
  await page.locator('#rule-maxCps').fill('2');
  await page.locator('#offset-ms').fill('0');
  await page.locator('#apply-rules').click();
  await page.locator('#filter').selectOption('issues');
  assert.equal(await page.locator('.group-row').count(), 1);
  const json = JSON.parse(await download(page, '#download-json'));
  assert.equal(json.rules.maxCps, 2);
  assert.equal(json.alignment.manualOffsetMs, 0);
  assert.ok(json.groups[0].issues.some(i => i.code === 'reading-speed' && i.limit === 2 && i.value > 2));
  assert.match(await download(page, '#download-candidate'), /Ferry to Pier 3\./);
});

test('the timeline and review controls are reachable at handset width', async t => {
  const page = await cleanPage(t);
  await page.setViewportSize({ width: 390, height: 844 });
  const width = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  assert.ok(width[0] <= width[1] + 1, 'document should not scroll sideways: ' + width);
  const merge = page.locator('.group-row[data-kind="merge"]').first();
  const group = await merge.getAttribute('data-group');
  await page.locator('#plot .hit[data-group="' + group + '"] rect').first().click();
  assert.equal(await merge.getAttribute('aria-current'), 'true');
  await page.keyboard.press('j');
  assert.equal(await merge.getAttribute('aria-current'), 'false');
  await page.keyboard.press('k');
  assert.equal(await merge.getAttribute('aria-current'), 'true');
  await page.locator('#view-group').click();
  assert.equal(await page.locator('#view-group').getAttribute('aria-pressed'), 'true');
  await page.locator('#approve').click();
  await page.locator('#filter').selectOption('approved');
  assert.equal(await page.locator('.group-row').count(), 1);
});
