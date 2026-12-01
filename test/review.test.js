import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createReview, setDecision, sessionObject, restoreSession, reportObject, reportMarkdown, exportCandidate} from '../src/core/review.js';
import {parseSubtitles} from '../src/core/subtitles.js';
const [ref,cand]=await Promise.all(['harbor.reference.srt','harbor.candidate.vtt'].map(s=>readFile(new URL('../examples/'+s,import.meta.url),'utf8')));
test('original bilingual edit decision list matches the authored recut, independent of row positions',async()=>{
  const m=await createReview(ref,cand), pairs=Object.fromEntries(m.alignment.groups.map(g=>[g.id,g.kind]));
  assert.equal(m.alignment.offsetMs,1200);
  assert.deepEqual(pairs,{'r1:c1':'match','r2:c2.3':'split','r3.4:c4':'merge','r5:c5':'match','r6:c-':'delete','r-:c6':'insert','r7:c7':'match','r8:c8':'match','r9:c9':'match','r10:c10':'match'});
  assert.equal(m.alignment.groups.find(g=>g.id==='r8:c8').residualMs,850);
  assert.deepEqual(parseSubtitles(exportCandidate(m)).cues,parseSubtitles(cand).cues);
});
test('portable decisions bind to ordered contents and settings, not names',async()=>{
  const m=await createReview(ref,cand);
  setDecision(m,'r2:c2.3','flagged','Read as one phrase.');
  const snap=JSON.parse(JSON.stringify(sessionObject(m)));
  assert.ok(!JSON.stringify(snap).includes('At low tide'));
  const m2=await createReview('\uFEFF'+ref,cand,{refName:'Renamed.srt'});
  restoreSession(m2,snap);assert.deepEqual(m.decisions,m2.decisions);
  assert.equal(reportObject(m2).summary.decisions.flagged,1);
  assert.match(reportMarkdown(m2),/Read as one phrase/);
  assert.throws(()=>restoreSession(m2,{...snap,offsetMs:1000}),/settings/i);
  assert.throws(()=>restoreSession(m2,{...snap,fingerprint:'changed'}),/different subtitle/);
  const bad=structuredClone(snap);bad.decisions.unknown={status:'approved',note:''};
  assert.throws(()=>restoreSession(m2,bad),/group/i);assert.deepEqual(m2.decisions,m.decisions);
  const m3=await createReview(ref,cand.replace('港口','河口'));
  assert.notEqual(m.fingerprint,m3.fingerprint);
  assert.throws(()=>restoreSession(m3,snap));
});
test('notes remain literal in Markdown and approval never hides findings',async()=>{
  const m=await createReview(ref,cand);
  for(const g of m.alignment.groups)setDecision(m,g.id,'approved','<img src=x> [ref](link)');
  const r=reportObject(m);
  assert.equal(r.summary.allApproved,true);
  assert.ok(r.summary.qaFindings>0);
  assert.ok(!reportMarkdown(m).includes('<img'));
  setDecision(m,'r1:c1','pending');assert.equal(reportObject(m).summary.allApproved,false);
  assert.throws(()=>setDecision(m,'absent','flagged'));
  assert.throws(()=>setDecision(m,'r1:c1','wrong'));
  assert.throws(()=>setDecision(m,'r1:c1','flagged','x'.repeat(8193)));
});
test('rule validation and file diagnostics survive the integration boundary',async()=>{
  await assert.rejects(createReview(ref,cand,{rules:{typo:5}}),/Unknown QA/);
  await assert.rejects(createReview(ref,'not a file',{candName:'rough.vtt'}),/rough.vtt: Line/);
  await assert.rejects(createReview('',''),/empty/);
});
