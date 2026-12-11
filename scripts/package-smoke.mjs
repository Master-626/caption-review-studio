import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const root=fileURLToPath(new URL('../',import.meta.url));
const scratch=await mkdtemp(path.join(tmpdir(),'caption-release-'));
const npm=(args,cwd)=>{
  const cli=process.env.npm_execpath || (process.platform==='win32'?path.join(path.dirname(process.execPath),'node_modules/npm/bin/npm-cli.js'):null);
  return execFileSync(cli?process.execPath:'npm',cli?[cli,...args]:args,{cwd,encoding:'utf8',stdio:['ignore','pipe','inherit']});
};
const sha=async f=>createHash('sha256').update(await readFile(f)).digest('hex');
const hashes=[];
for(const pass of ['first','second']){
  const d=path.join(scratch,pass);await mkdir(d);
  const pkg=JSON.parse(npm(['pack','--ignore-scripts','--json','--pack-destination',d],root))[0];
  const tar=path.join(d,pkg.filename);
  assert.ok(pkg.files.some(f=>f.path==='src/web/index.html'));
  assert.ok(pkg.files.every(f=>!/(^|\/)(node_modules|\.git|work)(\/|$)/.test(f.path)));
  hashes.push(await sha(tar));
  if(pass==='first'){
    await writeFile(path.join(d,'package.json'),JSON.stringify({name:'caption-smoke-consumer',private:true}));
    npm(['install','--offline','--ignore-scripts','--no-audit','--no-fund','./'+pkg.filename],d);
    assert.equal(npm(['exec','--offline','--','caption-review','--version'],d).trim(),'1.0.1');
    const installed=path.join(d,'node_modules/caption-review-studio');
    const report=JSON.parse(execFileSync(process.execPath,['bin/caption-review.js','compare','examples/harbor.reference.srt','examples/harbor.candidate.vtt'],{cwd:installed}));
    assert.equal(report.alignment.offsetMs,1200);assert.equal(report.summary.kinds.split,1);
  }
}
assert.equal(hashes[0],hashes[1],'two packs of the same input must be identical');
console.log('Verified offline install, CLI and repeat build SHA-256: '+hashes[0]);
