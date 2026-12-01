import { readFile, mkdir, mkdtemp, copyFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { setTimeout as pause } from 'node:timers/promises';
import { launchBrowser, launchStudio, ready, root } from '../test-browser/harness.js';

const run = promisify(execFile), ffmpeg = process.env.FFMPEG || 'ffmpeg';
const media = join(root, 'docs', 'media');
const scratch = await mkdtemp(join(tmpdir(), 'caption-review-capture-'));
await mkdir(media, { recursive: true });
const ui = join(media, 'studio.png'), handoff = join(media, 'handoff.png');
const server = await launchStudio(), browser = await launchBrowser();
const chapters = [], caption = (at, text) => chapters.push({ at, text });
let elapsed;
try {
  const viewport = { width: 1440, height: 900 };
  const ctx = await browser.newContext({ viewport, recordVideo: { dir: scratch, size: viewport } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(9000);
  const start = performance.now(), now = () => (performance.now() - start) / 1000;
  await ready(page, server.url);
  caption(0, 'Open the local English SRT and Mandarin WebVTT pair.');
  await pause(1800);
  const split = page.locator('.group-row[data-kind=split]').first();
  await split.click();
  await page.mouse.move(1280, 118);
  await page.evaluate(() => window.scrollTo(0, 0));
  await pause(600);
  await page.screenshot({ path: ui, animations: 'disabled' });
  caption(now(), 'Focus on the split: one reference cue maps to two candidate cues.');
  await pause(1500);
  await page.locator('#view-group').click();
  await pause(2200);
  await page.locator('#note').click();
  caption(now(), 'Keep the split, but leave a note for the localization delivery reviewer.');
  await page.locator('#note').pressSequentially('Confirm the revised cue break before delivery.', { delay: 50 });
  await pause(700);
  await page.locator('#flag').click();
  await pause(1000);
  await page.screenshot({ path: handoff, animations: 'disabled' });
  await page.mouse.wheel(0, -1150);
  await pause(650);
  await page.locator('#view-all').click();
  await page.locator('#filter').selectOption('flagged');
  caption(now(), 'Filter to flagged cues. Reload to check the saved review.');
  await pause(1700);
  await page.reload();
  await ready(page);
  await page.locator('#filter').selectOption('flagged');
  await page.locator('.group-row').first().click();
  await pause(1200);
  await page.locator('#open-export').click();
  caption(now(), 'Download the Markdown handoff or a portable review session.');
  await pause(2000);
  await Promise.all([page.waitForEvent('download'), page.locator('#download-report').click()]);
  await pause(900);
  elapsed = now();
  const video = page.video();
  await ctx.close();
  const raw = await video.path();
  const mp4 = join(media, 'review-demo.mp4');
  await run(ffmpeg, ['-hide_banner','-loglevel','error','-y','-i',raw,'-map','0:v:0','-an','-c:v','libx264','-preset','medium','-crf','20','-pix_fmt','yuv420p','-movflags','+faststart',mp4]);
  function time(s) {
    const ms = Math.round(Math.max(0, s) * 1000);
    return [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60, Math.floor(ms / 1000) % 60].map(x => String(x).padStart(2, '0')).join(':') + '.' + String(ms % 1000).padStart(3, '0');
  }
  const vtt = 'WEBVTT\n\n' + chapters.map(({at, text}, i) => time(at) + ' --> ' + time(chapters[i+1]?.at || elapsed) + '\n' + text + '\n').join('\n');
  await writeFile(join(media, 'review-demo.en.vtt'), vtt, 'utf8');
  const layout = await readFile(join(root, 'scripts', 'media-cover.html'), 'utf8');
  const composed = layout.replace('SCREENSHOT_DATA', (await readFile(ui)).toString('base64'))
    .replace('MARK_DATA', (await readFile(join(root,'src/web/mark.svg'))).toString('base64'));
  const coverPage = await browser.newPage({ viewport: {width:1280,height:640},deviceScaleFactor:1 });
  await coverPage.setContent(composed, {waitUntil:'load'});
  await coverPage.screenshot({path:join(media,'cover.png')});
  await run(ffmpeg,['-hide_banner','-loglevel','error','-y','-i',join(media,'cover.png'),'-vf','scale=320:160:flags=lanczos','-frames:v','1',join(scratch,'cover-thumbnail.png')]);
  console.log('Captured: docs/media/{studio.png,handoff.png,cover.png,review-demo.mp4,review-demo.en.vtt}');
  console.log('Original capture + cover thumbnail for visual inspection:', scratch);
} finally {
  try { await browser.close(); } finally { await server.stop(); }
}
