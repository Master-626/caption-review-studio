import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { setTimeout as pause } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

export const root = fileURLToPath(new URL('../', import.meta.url));

// Exercise the shipped loopback server, not a separate test-only implementation.
export async function launchStudio() {
  const probe = createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const server = spawn(process.execPath, [
    'bin/caption-review.js', 'studio', '--port', String(port), '--no-open'
  ], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let logs = '';
  for (const stream of [server.stdout, server.stderr]) {
    stream.on('data', part => { logs = (logs + part).slice(-8192); });
  }
  const url = 'http://127.0.0.1:' + port + '/src/web/index.html';
  async function stop() {
    if (server.exitCode === null && server.signalCode === null) {
      const exited = once(server, 'exit');
      server.kill();
      await exited;
    }
  }
  try {
    for (let i = 0; i < 100; i++) {
      if (server.exitCode !== null || server.signalCode !== null) {
        throw Error('Studio exited before listening: ' + logs);
      }
      try { if ((await fetch(url)).ok) return { url, stop }; } catch { /* starting */ }
      await pause(75);
    }
    throw Error('Timed out starting studio: ' + logs);
  } catch (err) { await stop(); throw err; }
}

export function launchBrowser() {
  return chromium.launch({
    headless: true,
    ...(process.env.CAPTION_BROWSER_PATH ? { executablePath: process.env.CAPTION_BROWSER_PATH } : {})
  });
}
export async function ready(page, url) {
  if (url) await page.goto(url);
  await page.locator('#studio[data-ready="true"]').waitFor({ timeout: 12000 });
  await page.locator('.group-row').first().waitFor();
}
