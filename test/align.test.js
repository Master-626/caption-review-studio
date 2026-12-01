import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {alignCues as align} from '../src/core/align.js';
import {parseSubtitles} from '../src/core/subtitles.js';
const cue=(start,end,text)=>({start,end,text});
const fixture=(name)=>parseSubtitles(readFileSync(new URL('../examples/'+name,import.meta.url),'utf8')).cues;

function coverage(groups,n,m) {
  for(const [side,count] of [['ref',n],['cand',m]]) {
    const indices=groups.flatMap(g=>g[side]).sort((a,b)=>a-b);
    assert.deepEqual(indices,Array.from({length:count},(_,i)=>i),side+' must cover every cue exactly once');
  }
  assert.equal(new Set(groups.map(g=>g.id)).size,groups.length);
  assert.ok(groups.every(g=>g.reasons.length && g.confidence>=0 && g.confidence<=1));
}
test('the Harbor editorial ground truth: leader, split, merge, insertion, deletion and local drift',()=>{
  const r=fixture('harbor.reference.srt'), c=fixture('harbor.candidate.vtt');
  const {offsetMs,offsetSource,groups}=align(r,c);
  assert.equal(offsetMs,1200);assert.equal(offsetSource,'timing vote');
  assert.deepEqual(groups.find(g=>g.kind==='split').cand,[1,2]);
  assert.deepEqual(groups.find(g=>g.kind==='merge').ref,[2,3]);
  assert.deepEqual(groups.find(g=>g.kind==='insert').cand,[5]);
  assert.deepEqual(groups.find(g=>g.kind==='delete').ref,[5]);
  assert.equal(groups.find(g=>g.ref[0]===7).residualMs,850);
  coverage(groups,r.length,c.length);
});
test('same-language reordered cues keep identities; explain the crossing move',()=>{
  const r=fixture('moved.reference.srt'),c=fixture('moved.candidate.srt'), {groups}=align(r,c);
  for(const g of groups) assert.equal(r[g.ref[0]].text,c[g.cand[0]].text);
  assert.equal(groups.filter(g=>g.kind==='move').length,1);
  assert.match(groups.find(g=>g.kind==='move').reasons.join(' '),/crosses/);
  coverage(groups,r.length,c.length);
});

test('translated three-way split and merge without matching language or IDs',()=>{
  const single=[cue(0,6000,'One continuous thought.')];
  const multiple=[cue(0,1900,'一'),cue(2000,3900,'二'),cue(4000,6000,'三')];
  assert.deepEqual(align(single,multiple,{offsetMs:0}).groups.map(g=>g.kind),['split']);
  assert.deepEqual(align(multiple,single,{offsetMs:0}).groups.map(g=>g.kind),['merge']);
});
test('manual negative offset is in delivery coordinates, never applied to cue times',()=>{
  const r=[cue(9100,10100,'West.')], c=[cue(2000,3000,'西')];
  const result=align(r,c,{offsetMs:-7100});
  assert.equal(result.offsetSource,'manual');assert.equal(result.groups[0].deltaMs,-7100);
  assert.equal(result.groups[0].residualMs,0);assert.equal(c[0].start,2000);
  assert.throws(()=>align(r,c,{offsetMs:'10'}),/integer/);
});
test('consensus text anchors tolerate one timing outlier and markup/case changes',()=>{
  const r=['The lighthouse','On gravel','First boat','A new cut'].map((s,i)=>cue(4000*i,4000*i+1200,s));
  const c=r.map((v,i)=>cue(v.start+800+(i===2?5000:0),v.end+800+(i===2?5000:0),'<i>'+v.text.toUpperCase()+'</i>'));
  const result=align(r,c);
  assert.equal(result.offsetSource,'text anchors');assert.equal(result.offsetMs,800);
  assert.equal(result.groups[2].residualMs,5000);
});
test('nearly indistinguishable adjacent timed translations expose uncertainty',()=>{
  const x=align([cue(0,1000,'Hello'),cue(0,1000,'World')],
    [cue(0,1000,'你好'),cue(0,1000,'世界')],{offsetMs:0});
  assert.ok(x.groups.every(g=>g.confidence<0.60));
  assert.match(x.groups[0].reasons.join(' '),/Ambiguous/);
});
test('two parallel speaker cues are not a high-confidence sequential split',()=>{
  const x=align([cue(0,3000,'Listen by the sea.')],[cue(0,3000,'一位'),cue(0,3000,'另一位')],{offsetMs:0});
  assert.deepEqual(x.groups.map(g=>g.kind).sort(),['insert','match']);
  assert.ok(x.groups.find(g=>g.kind==='match').confidence<0.6);
});
test('different reel offsets with tied anchor support do not imply a global shift',()=>{
  const r=['one','two','three','four'].map((s,i)=>cue(10000*i,10000*i+1200,s));
  const c=r.map((s,i)=>({...s,start:s.start+(i<2?800:4000),end:s.end+(i<2?800:4000)}));
  assert.equal(align(r,c).offsetSource,'none');
});
test('equivalent visible words survive entity/markup differences; literal comparisons are not stripped',()=>{
  const r=[cue(0,1200,'Measure A < B and B > C'),cue(2000,3400,'Meet at the ca&#102;é')];
  const c=[cue(2000,3200,'Measure A &lt; B and B &gt; C'),cue(4000,5400,'Meet at the <i>café</i>')];
  assert.equal(align(r,c).offsetSource,'text anchors');
  assert.ok(align(r,c).groups.every(g=>g.reasons[0].includes('identical')));
});
test('two unsupported distant translations remain unrelated; empty tracks are legal',()=>{
  const r=[cue(0,1000,'A thought')],c=[cue(100000,101000,'独白')];
  const x=align(r,c);assert.equal(x.offsetSource,'none');
  assert.deepEqual(x.groups.map(g=>g.kind).sort(),['delete','insert']);coverage(x.groups,1,1);
  coverage(align(r,[]).groups,1,0);coverage(align([],c).groups,0,1);
  assert.deepEqual(align([],[]).groups,[]);
});
test('a distant insertion cannot be swept into a split merely to lower the gap cost',()=>{
  const x=align([cue(0,3000,'Across the basin.')],[cue(0,3000,'对岸'),cue(8000,9000,'新增')],{offsetMs:0});
  assert.deepEqual(x.groups.map(g=>g.kind),['match','insert']);
});
test('long bilingual input uses the banded path, does not drop or duplicate rows',()=>{
  const n=510, make=(word,delta)=>Array.from({length:n},(_,i)=>cue(i*2000+delta,i*2000+1200+delta,word));
  const r=make('Repeated words',0),c=make('重复的话',1500);
  const x=align(r,c,{offsetMs:1500}); coverage(x.groups,n,n);
  assert.equal(x.groups.filter(g=>g.kind==='match').length,n);
});
test('deterministic coverage across generated cuts, timing jitter, missing cues and repeats',()=>{
  let seed=52021;const rnd=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
  for(let it=0;it<32;it++) {
    let t=500;const r=[],c=[];
    for(let i=0;i<18;i++) {
      t+=700+Math.round(rnd()*2700);const end=t+500+Math.round(rnd()*450);
      r.push(cue(t,end,i%4===0?'Refrain':'Reference '+i)); const jitter=Math.round(rnd()*120);
      if(rnd()>0.2)c.push(cue(t+jitter,end+jitter,i%3===0?'Candidate '+i:r.at(-1).text));
      if(rnd()<0.12)c.push(cue(end+10,end+400,'Insert'));
    }
    const x=align(r,c);
    coverage(x.groups,r.length,c.length);assert.deepEqual(x,align(r,c));
  }
});
test('invalid intervals and excessive track size fail explicitly',()=>{
  assert.throws(()=>align([cue(0,0,'')],[]),TypeError);
  assert.throws(()=>align(Array(20001),[]),RangeError);
});
