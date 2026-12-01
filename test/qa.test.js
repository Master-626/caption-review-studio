import {test} from 'node:test';
import assert from 'node:assert/strict';
import {alignCues} from '../src/core/align.js';
import {checkQA,DEFAULT_RULES,resolveRules} from '../src/core/qa.js';
const cue=(start,end,text)=>({start,end,text});
const qa=(r,c,settings={},offsetMs=0)=>checkQA(r,c,alignCues(r,c,{offsetMs}).groups,settings);
const codes=arr=>arr.map(x=>x.code);

test('graphemes count emoji sequences and decomposed accents once; omit tags and line breaks',()=>{
  const c=[cue(0,1000,'<v Lin>👩‍🔬e\u0301</v>\n&amp;港')];
  assert.deepEqual(qa(c,c,{maxCps:4,maxLineLength:2}),[]);
  const findings=qa(c,c,{maxCps:3,maxLineLength:1});
  assert.deepEqual(codes(findings).sort(),['line-length','reading-speed']);
  assert.equal(findings.find(x=>x.code==='reading-speed').value,4);
});
test('timecode inline tags and character entities do not turn into width artifacts',()=>{
  const c=[cue(0,1000,'<00:00:00.150><c.gold>灯</c>&#x1F6A2;&lrm;')];
  assert.deepEqual(qa(c,c,{maxCps:2,maxLineLength:2}),[]);
});
test('two-stage gate: key error on removed cues, warning on novel material',()=>{
  const x=qa([cue(0,1000,'Before')],[cue(8000,9000,'新句')]);
  assert.equal(x.find(f=>f.code==='missing-candidate').severity,'error');
  assert.equal(x.find(f=>f.code==='new-candidate').severity,'warning');
  assert.ok(x.every(f=>f.groupId && f.message));
});
test('drift uses alignment residual, preserving actual source displacement as evidence',()=>{
  const r=[cue(0,3500,'Light')], c=[cue(2000,5500,'Light')];
  assert.ok(!codes(qa(r,c,{},2000)).includes('start-drift'));
  const x=qa(r,c,{},1300).find(f=>f.code==='start-drift');assert.equal(x.value,700);assert.equal(x.rawDeltaMs,2000);
});
test('nested overlaps, file-order inversion and touching endpoints are distinguished',()=>{
  const c=[cue(0,7000,'Top'),cue(2000,3000,'Later'),cue(1000,1900,'Earlier'),cue(7000,8000,'Touch')];
  const x=qa(c,c);
  assert.deepEqual(x.filter(f=>f.code==='overlap').map(f=>[f.candidateIndex,f.otherCandidateIndex]),[[2,0],[1,0]]);
  assert.deepEqual(x.filter(f=>f.code==='unsorted-cue').map(f=>f.candidateIndex),[2]);
});
test('unchanged entrance but mistimed exit is flagged even if absolute display duration is legal',()=>{
  const r=[cue(0,1500,'The sound fades.')],c=[cue(1200,3700,'The sound fades.')];
  const x=qa(r,c,{},1200);assert.deepEqual(codes(x),['end-drift']);assert.equal(x[0].value,1000);
});
test('duration, line count, and empty visible cue have localized, independently tunable findings',()=>{
  const c=[cue(0,400,'one\ntwo\nthree'),cue(1000,10000,'<i></i>')];
  const x=qa(c,c,{maxCps:null});
  assert.deepEqual(codes(x).sort(),['empty-cue','line-count','long-duration','short-duration']);
  assert.deepEqual(codes(qa(c,c,{maxCps:null,maxLines:null,minDurationMs:null,maxDurationMs:null})),['empty-cue']);
  assert.equal(DEFAULT_RULES.maxLines,2);
});
test('low-confidence/ambiguous pair is reviewable; manual zero limit does not disable checks',()=>{
  const r=[cue(0,1000,'first'),cue(0,1000,'second')],c=[cue(0,1000,'一'),cue(0,1000,'二')];
  const x=qa(r,c,{maxCps:0}); assert.equal(x.filter(f=>f.code==='low-confidence').length,2);
  assert.equal(x.filter(f=>f.code==='reading-speed').length,2);
});
test('unknown, invalid or contradictory limits fail instead of silently disabling the gate',()=>{
  for(const bad of [{maximum:12},{maxCps:Infinity},{maxCps:'20'},{minConfidence:1.2},{maxLines:1.5},
    {maxLineLength:-1},{minDurationMs:7001},[]]) assert.throws(()=>resolveRules(bad));
  assert.equal(resolveRules({maxCps:15.5}).maxCps,15.5);
});
