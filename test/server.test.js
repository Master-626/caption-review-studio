import test from 'node:test';
import assert from 'node:assert/strict';
import {get} from 'node:http';
import {serve} from '../src/node/server.js';
test('studio serves its packaged UI on loopback, not the invoking directory or an upload endpoint',async t=>{
  const s=await serve(0,false);t.after(()=>new Promise(r=>s.close(r)));assert.equal(s.address().address,'127.0.0.1');
  const base='http://127.0.0.1:'+s.address().port;
  const page=await fetch(base);assert.equal(page.status,200);assert.match(await page.text(),/Cut comparison/);
  assert.match(page.headers.get('Content-Security-Policy'),/connect-src 'self'/);
  assert.equal((await fetch(base+'/package.json')).status,404);
  assert.equal((await fetch(base+'/examples/harbor.reference.srt')).status,200);
  assert.equal((await fetch(base+'/',{method:'POST'})).status,405);
  const hostStatus=await new Promise((resolve,reject)=>get(base+'/',{headers:{Host:'unrelated.example'}},res=>{res.resume();resolve(res.statusCode);}).on('error',reject));
  assert.equal(hostStatus,403);
});
