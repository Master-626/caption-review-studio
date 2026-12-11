import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {mkdtemp,writeFile,readFile,access,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
const root=fileURLToPath(new URL('../',import.meta.url));
const cli=(cwd,...args)=>spawnSync(process.execPath,[path.join(root,'bin/caption-review.js'),...args],{cwd,encoding:'utf8'});
const run=(...args)=>cli(root,...args);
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
  const res=run('batch',manifest,'--out',dest,'--fail-on','open');assert.equal(res.status,2);
  const index=JSON.parse(await readFile(path.join(dest,'index.json')));assert.deepEqual(index.jobs.map(j=>j.status),['error','gate-failed']);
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

test('compare treats --help after the option separator as a filename', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'caption-cli-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  await writeFile(path.join(dir, '--help'), await readFile(path.join(root, cand)));
  const result = cli(dir, 'compare', '--', path.join(root, ref), '--help');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).groups.length > 0, true);
  assert.match(run('compare', '--help').stdout, /caption-review compare/);
});

test('batch accepts an empty session path for existing manifests', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'caption-cli-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const manifest = path.join(dir, 'batch.json');
  const out = path.join(dir, 'out');
  await writeFile(manifest, JSON.stringify({
    version: 1,
    jobs: [{id: 'empty-session', reference: path.join(root, ref),
      candidate: path.join(root, cand), session: ''}]
  }));
  const result = run('batch', manifest, '--out', out, '--fail-on', 'open');
  assert.equal(result.status, 1, result.stderr);
  const index = JSON.parse(await readFile(path.join(out, 'index.json')));
  assert.equal(index.jobs[0].status, 'gate-failed');
});

test('flagged gate rejects a supplied session file containing null', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'caption-cli-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const session = path.join(dir, 'session.json');
  await writeFile(session, 'null');

  const compare = run('compare', ref, cand, '--session', session, '--fail-on', 'flagged');
  assert.equal(compare.status, 2);
  assert.match(compare.stderr, /Not a supported review session/);

  const manifest = path.join(dir, 'batch.json');
  const out = path.join(dir, 'out');
  await writeFile(manifest, JSON.stringify({
    version: 1,
    jobs: [{id: 'invalid-session', reference: path.join(root, ref),
      candidate: path.join(root, cand), session: 'session.json'}]
  }));
  const batch = run('batch', manifest, '--out', out, '--fail-on', 'flagged');
  assert.equal(batch.status, 2, batch.stderr);
  const index = JSON.parse(await readFile(path.join(out, 'index.json')));
  assert.equal(index.jobs[0].status, 'error');
  assert.match(index.jobs[0].message, /Not a supported review session/);
});

test('flagged gate allows pending groups and retains reports for flagged groups', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'caption-cli-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const seed = path.join(dir, 'seed');
  const initial = run('compare', ref, cand, '--out', seed, '--fail-on', 'flagged');
  assert.equal(initial.status, 0, initial.stderr);
  const report = JSON.parse(await readFile(path.join(seed, 'report.json')));
  assert.ok(report.summary.decisions.pending > 0);

  const sessionPath = path.join(seed, 'session.json');
  const session = JSON.parse(await readFile(sessionPath));
  const [group] = report.groups;
  session.decisions[group.id] = {status: 'flagged', note: 'Check timing.'};
  await writeFile(sessionPath, JSON.stringify(session));

  const compare = run('compare', ref, cand, '--session', sessionPath, '--fail-on', 'flagged');
  assert.equal(compare.status, 1, compare.stderr);
  assert.deepEqual(JSON.parse(compare.stdout).groups[0].decision, session.decisions[group.id]);

  const manifest = path.join(dir, 'batch.json');
  await writeFile(manifest, JSON.stringify({
    version: 1,
    jobs: [
      {id: 'flagged', reference: path.join(root, ref), candidate: path.join(root, cand),
        session: path.relative(dir, sessionPath)},
      {id: 'pending', reference: path.join(root, ref), candidate: path.join(root, cand)}
    ]
  }));
  const out = path.join(dir, 'batch');
  const batch = run('batch', manifest, '--out', out, '--fail-on', 'flagged');
  assert.equal(batch.status, 1, batch.stderr);
  const index = JSON.parse(await readFile(path.join(out, 'index.json')));
  assert.equal(index.gate, 'flagged');
  assert.deepEqual(index.jobs.map(job => job.status), ['gate-failed', 'ok']);
  await access(path.join(out, 'flagged', 'report.json'));
});
