import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { once } from 'node:events';
import { join } from 'node:path';
import { launchBrowser, root } from '../test-browser/harness.js';

// Serve just the public video on loopback; support seeks using byte-range responses.
const path = join(root, 'docs/media/review-demo.mp4');
const remote = process.argv[2];
if (remote && new URL(remote).protocol !== 'https:') throw Error('Expected an https video URL');
const size = (await stat(path)).size;
const server = createServer((req, res) => {
  if (req.url === '/') {
    res.writeHead(200, {'Content-Type':'text/html; charset=utf-8'});
    res.end('<!doctype html><video controls muted preload="auto"></video>'); return;
  }
  if (req.url !== '/video.mp4') { res.writeHead(404).end(); return; }
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
  const start = range ? Number(range[1]) : 0;
  const end = range && range[2] ? Math.min(size-1,Number(range[2])) : size-1;
  if (start > end || start >= size) {res.writeHead(416,{'Content-Range':'bytes */'+size}).end();return;}
  res.writeHead(range ? 206 : 200, { 'Content-Type':'video/mp4', 'Content-Length':end-start+1, 'Accept-Ranges':'bytes',
    ...(range ? {'Content-Range':'bytes '+start+'-'+end+'/'+size} : {}) });
  const stream = createReadStream(path, { start, end });
  res.on('close', () => stream.destroy());
  stream.pipe(res);
});
server.listen(0,'127.0.0.1'); await once(server,'listening');
let browser;
try {
  browser = await launchBrowser();
  const page = await browser.newPage();
  await page.goto('http://127.0.0.1:'+server.address().port+'/');
  const result = await page.evaluate(async url => {
    const v = document.querySelector('video');
    const wait = (event, action) => new Promise((resolve, reject) => {
      const timer = setTimeout(() => { cleanup(); reject(Error('timeout: '+event)); },25000);
      function cleanup(){ clearTimeout(timer); v.removeEventListener(event, ok); v.removeEventListener('error', error); }
      function ok(){cleanup();resolve();}
      function error(){cleanup();reject(Error(v.error?.message || 'decode failed'));}
      v.addEventListener(event,ok,{once:true});v.addEventListener('error',error,{once:true});
      action();
    });
    await wait('loadeddata',() => {v.src=url;v.load();});
    await v.play();
    await new Promise(r=>setTimeout(r,1000));
    const playedTo = v.currentTime;
    await wait('seeked',() => {v.currentTime = Math.max(0,v.duration-1.4);});
    await wait('ended',() => {v.play().catch(()=>{});});
    return { width:v.videoWidth,height:v.videoHeight,duration:v.duration,playedTo,ended:v.ended,decodedFrames:v.getVideoPlaybackQuality().totalVideoFrames };
  }, remote || '/video.mp4');
  assert.equal(result.width,1440); assert.equal(result.height,900);
  assert.ok(result.duration > 12 && result.playedTo > 0.3 && result.ended && result.decodedFrames > 10,JSON.stringify(result));
  console.log(JSON.stringify({...result,source:remote || 'docs/media/review-demo.mp4'}));
} finally { await browser?.close(); server.closeAllConnections(); await new Promise(r=>server.close(r)); }
