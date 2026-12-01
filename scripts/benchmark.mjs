#!/usr/bin/env node
// Reproducible CPU benchmark (not a browser/UI time or a real-corpus accuracy estimate).
// Each size runs in a fresh process so maxRSS does not leak across cases.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {performance} from 'node:perf_hooks';
import {alignCues} from '../src/core/align.js';

function example(n) {
  let seed=92418, t=500;
  const next=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/2**32);
  const ref=[],cand=[],truth=[];
  for(let i=0;i<n;i++) {
    const duration=1750+Math.floor(next()*1500);
    ref.push({start:t,end:t+duration,text:'Read the harbor marker at station '+i+'.'});
    t+=duration+160+Math.floor(next()*1400);
  }
  const add=(start,end,id)=>cand.push({start:start+1200,end:end+1200,
    text:'请读出第'+String(id).replace(/\d/g,m=>'零一二三四五六七八九'[Number(m)])+'站的港口标记。'});
  for(let i=0;i<n;i++) {
    const a=ref[i], j=cand.length, block=i-(i%20), whole=block+20<=n;
    if(whole && i%20===4) {
      const mid=Math.floor((a.start+a.end)/2);
      add(a.start,mid-30,j);add(mid+30,a.end,j+1);truth.push(['split',[i],[j,j+1]]);
    } else if(whole && i%20===9) {
      add(a.start,ref[i+1].end,j);truth.push(['merge',[i,i+1],[j]]);i++;
    } else {
      add(a.start,a.end,j);truth.push(['match',[i],[j]]);
    }
  }
  return {ref,cand,truth};
}
const args=process.argv.slice(2);
const sizes=(args[0]==='--case'?args.slice(1):args.length?args:['1000','5000']).map(Number);
if(sizes.some(n=>!Number.isInteger(n)||n<20||n>20000)) throw Error('Choose sizes between 20 and 20000.');
if(args[0]==='--case') {
  const {ref,cand,truth}=example(sizes[0]);
  const start=performance.now(),result=alignCues(ref,cand),alignMs=Math.round(performance.now()-start);
  assert.equal(result.offsetMs,1200);
  assert.deepEqual(result.groups.map(g=>[g.kind,g.ref,g.cand]),truth);
  console.log(JSON.stringify({node:process.version,platform:process.platform,arch:process.arch,seed:92418,
    referenceCues:ref.length,candidateCues:cand.length,groups:truth.length,
    exactGroupMatches:truth.length,offsetMs:result.offsetMs,alignMs,
    processPeakMiB:Math.round(process.resourceUsage().maxRSS/1024)}));
} else {
  for(const n of sizes) {
    const res=spawnSync(process.execPath,[fileURLToPath(import.meta.url),'--case',String(n)],{stdio:'inherit'});
    if(res.error) throw res.error;
    if(res.status!==0) process.exit(res.status??1);
  }
}
