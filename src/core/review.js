import {parseSubtitles, writeSubtitles, formatTimestamp} from './subtitles.js';
import {alignCues} from './align.js';
import {resolveRules, checkQA} from './qa.js';

export const SESSION_SCHEMA = 'caption-review/session@1';
export const REPORT_SCHEMA = 'caption-review/report@1';
const states = ['approved', 'flagged', 'pending'];
const encoder = new TextEncoder();
const plain = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const hex = buffer => Array.from(new Uint8Array(buffer), b => b.toString(16).padStart(2, '0')).join('');
const hash = async text => hex(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
// File.text() omits a UTF-8 BOM in browsers; use the same identity on both sides.
async function pairIdentity(r,c) {
  const [a,b] = await Promise.all([r,c].map(t=>hash(t.replace(/^\uFEFF/,''))));
  return hash('caption-review/pair@1:' + a + ':' + b);
}
export async function createReview(refText,candText,options={}) {
  for (const t of [refText,candText]) {
    if (typeof t !== 'string' || encoder.encode(t).length > 8 * 1024 * 1024) throw Error('Provide a UTF-8 subtitle file up to 8 MiB per track.');
  }
  function parse(text,name) {
    try { return parseSubtitles(text); }
    catch(e) { throw Error(name + ': ' + e.message, {cause:e}); }
  }
  const {refName='Reference',candName='Candidate',offsetMs=null}=options;
  const rules=resolveRules(options.rules);
  const ref=parse(refText,refName), cand=parse(candText,candName);
  if (!ref.cues.length && !cand.cues.length) throw Error('Both tracks are empty. Provide at least one cue.');
  const alignment=alignCues(ref.cues,cand.cues,{offsetMs});
  return {ref,cand,alignment,issues:checkQA(ref.cues,cand.cues,alignment.groups,rules),rules,offsetMs,
    fingerprint:await pairIdentity(refText,candText),refName,candName,refText,candText,decisions:Object.create(null)};
}
function decision(status,note) {
  if (!states.includes(status)) throw Error('Unknown decision status: ' + status);
  if (typeof note!=='string' || note.length>8192) throw Error('Notes must be text of at most 8,192 characters.');
  return {status,note};
}
export function setDecision(m,id,status,note='') {
  if (!m.alignment.groups.some(g=>g.id===id)) throw Error('Unknown review group: ' + id);
  const d=decision(status,note);
  if (status==='pending' && !note) delete m.decisions[id]; else m.decisions[id]=d;
  return d;
}
export function sessionObject(m) {
  return {schema:SESSION_SCHEMA,fingerprint:m.fingerprint,rules:{...m.rules},offsetMs:m.offsetMs,
    decisions:structuredClone(m.decisions)};
}
export function restoreSession(m,data) {
  if (!plain(data) || data.schema!==SESSION_SCHEMA) throw Error('Not a supported review session (version 1).');
  if (data.fingerprint!==m.fingerprint) throw Error('These are different subtitle versions. Reopen the exact original pair first.');
  const rules=resolveRules(data.rules);
  if (!plain(data.rules) || Object.keys(m.rules).some(k=>!Object.hasOwn(data.rules,k)||rules[k]!==m.rules[k]) || data.offsetMs!==m.offsetMs)
    throw Error('Review settings differ. Reopen the pair with the session rules and alignment offset.');
  if (!plain(data.decisions)) throw Error('Invalid decision map.');
  const checked=Object.create(null), ids=new Set(m.alignment.groups.map(g=>g.id));
  for (const [id,d] of Object.entries(data.decisions)) {
    if (!ids.has(id) || !plain(d)) throw Error('Invalid group in session: '+id);
    checked[id]=decision(d.status,d.note);
  }
  m.decisions=checked; // Commit only after validating every row.
  return m;
}
export function exportCandidate(m) { return writeSubtitles(m.cand); }
export function reportObject(m) {
  const byGroup=new Map(), counts={approved:0,flagged:0,pending:0}, kinds={};
  for(const issue of m.issues) {
    if (!byGroup.has(issue.groupId)) byGroup.set(issue.groupId,[]);
    byGroup.get(issue.groupId).push(issue);
  }
  const list=(cues,indices)=>indices.map(i=>({number:i+1,id:cues[i].id,startMs:cues[i].start,endMs:cues[i].end,text:cues[i].text}));
  const groups=m.alignment.groups.map(g=>{
    const d=m.decisions[g.id]||{status:'pending',note:''};
    counts[d.status]++; kinds[g.kind]=(kinds[g.kind]||0)+1;
    return {id:g.id,kind:g.kind,reference:list(m.ref.cues,g.ref),candidate:list(m.cand.cues,g.cand),confidence:g.confidence,
      deltaMs:g.deltaMs,residualMs:g.residualMs,reasons:g.reasons,decision:{...d},issues:byGroup.get(g.id)||[]};
  });
  const baseline=m.alignment;
  return {schema:REPORT_SCHEMA,fingerprint:m.fingerprint,reference:m.refName,candidate:m.candName,
    alignment:{offsetMs:baseline.offsetMs,source:baseline.offsetSource,support:baseline.offsetSupport,manualOffsetMs:m.offsetMs},
    rules:{...m.rules},summary:{referenceCues:m.ref.cues.length,candidateCues:m.cand.cues.length,groups:groups.length,kinds,decisions:counts,
    qaFindings:m.issues.length,allApproved:groups.length>0 && counts.approved===groups.length},groups};
}
const safe = s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/([\\\x60*_[\]#!|~()])/g,'\\$1').replace(/[\r\n]+/g,' ');
export function reportMarkdown(m) {
  const r=reportObject(m), s=r.summary;
  const out=['# Subtitle version review','',safe(r.reference)+' → '+safe(r.candidate),'',
    'Pair SHA-256: '+r.fingerprint,'','**'+(s.allApproved?'All groups approved':'Review open')+'** · '+s.decisions.approved+' approved · '+s.decisions.flagged+' flagged · '+s.decisions.pending+' pending',
    '',s.referenceCues+' reference cues / '+s.candidateCues+' candidate cues / '+s.groups+' groups / '+s.qaFindings+' QA findings.',
    '','Alignment baseline: '+r.alignment.offsetMs+' ms ('+r.alignment.source+'). Raw deltas are candidate minus reference.',
    '','Thresholds: '+Object.entries(r.rules).map(([k,v])=>k+'='+v).join(', ')+'.',''];
  for(const [n,g] of r.groups.entries()) {
    out.push('## '+(n+1)+'. '+g.kind+' · '+g.decision.status,'');
    for (const [label,cues] of [['Reference',g.reference],['Candidate',g.candidate]])
      for(const c of cues) out.push('- '+label+' '+c.number+' ('+formatTimestamp(c.startMs)+'–'+formatTimestamp(c.endMs)+'): '+safe(c.text));
    out.push('','Evidence: '+g.reasons.map(safe).join(' '));
    for(const q of g.issues) out.push('- '+q.severity+' / '+q.code+': '+safe(q.message));
    if(g.decision.note) out.push('','Reviewer note: '+safe(g.decision.note));
    out.push('');
  }
  return out.join('\n');
}
