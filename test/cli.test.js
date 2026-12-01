import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {mkdtemp,writeFile,readFile,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
const root=fileURLToPath(new URL('../',import.meta.url));
const run=(...args)=>spawnSync(process.execPath,['bin/caption-review.js',...args],{cwd:root,encoding:'utf8'});
const ref='examples/harbor.reference.srt',cand='examples/harbor.candidate.vtt';
test('CLI handoff can reopen the browser session; delivery gates are distinct from bad input',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'harbor-cli-')),dest=path.join(dir,'reports');
  assert.equal(run('compare',ref,cand,'--out',dest,'--fail-on','open').status,1);
  const report=JSON.parse(await readFile(path.join(dest,'report.json')));
  const session=JSON.parse(await readFile(path.join(dest,'session.json'))),first=report.groups[0].id;
  session.decisions[first]={status:'approved',note:'Checked at the dock.'};
  const handoff=path.join(dir,'review.json');await writeFile(handoff,JSON.stringify(session));
  const saved=run('compare',ref,cand,'--session',handoff,'--format','md');
  assert.equal(saved.status,0);assert.match(saved.stdout,/Checked at the dock/);
  assert.equal(run('compare',ref,cand,'--out',dest).status,2);
  assert.equal(run('compare',ref,cand,'--rules','does-not-exist.json').status,2);
  assert.equal(run('compare',ref,cand,'--offset-ms','oops').status,2);
});
test('batch isolates a failed pair, keeps successes and never overwrites an old run',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'harbor-batch-')),dest=path.join(dir,'deliveries'),manifest=path.join(dir,'batch.json');
  const refFile=path.join(root,ref),candFile=path.join(root,cand);
  const input={version:1,jobs:[{id:'broken',reference:'missing.srt',candidate:candFile},{id:'good',reference:refFile,candidate:candFile}]};
  await writeFile(manifest,JSON.stringify(input));
  const res=run('batch',manifest,'--out',dest);assert.equal(res.status,2);
  const index=JSON.parse(await readFile(path.join(dest,'index.json')));assert.deepEqual(index.jobs.map(j=>j.status),['error','ok']);
  await access(path.join(dest,'good','report.md'));
  assert.equal(run('batch',manifest,'--out',dest).status,2);
  input.jobs[0].reference=refFile;await writeFile(manifest,JSON.stringify(input));
  assert.equal(run('batch',manifest,'--out',path.join(dir,'retry')).status,0);
});
test('unsafe or case-colliding batch job identifiers fail before output is created',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'harbor-manifest-')),dest=path.join(dir,'x'),manifest=path.join(dir,'list.json');
  const job=id=>({id,reference:'a',candidate:'b'});
  for(const ids of [['../overwrite'],['One','one'],['aux']]){
    await writeFile(manifest,JSON.stringify({version:1,jobs:ids.map(job)}));
    assert.equal(run('batch',manifest,'--out',dest).status,2);await assert.rejects(access(dest));
  }
});
test('malformed UTF-8 is reported rather than turning into replacement text',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'harbor-charset-')),f=path.join(dir,'old.srt');
  await writeFile(f,Buffer.from([0xfe,0xff,0x00,0x31]));
  const res=run('compare',ref,f);assert.equal(res.status,2);assert.match(res.stderr,/UTF-8/);
});
