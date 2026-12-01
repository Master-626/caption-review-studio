import {visibleText} from './subtitles.js';

/** Candidate-side delivery checks, not a universal subtitle style guide. */
export const DEFAULT_RULES = Object.freeze({
  maxCps:20, maxLineLength:42, maxLines:2, minDurationMs:700, maxDurationMs:7000,
  maxDriftMs:500, minConfidence:0.60
});

export function resolveRules(overrides = {}) {
  if(!overrides || typeof overrides!=='object' || Array.isArray(overrides)) throw new TypeError('Rules must be an object.');
  const out={...DEFAULT_RULES};
  for(const [k,v] of Object.entries(overrides)) {
    if(!Object.hasOwn(DEFAULT_RULES,k)) throw new TypeError(`Unknown QA rule: ${k}`);
    if(v!==null && (!Number.isFinite(v)||v<0||
       (k!=='maxCps' && k!=='minConfidence' && !Number.isSafeInteger(v)) ||
       (k==='minConfidence' && v>1)))
      throw new RangeError(`Invalid value for ${k}; use a nonnegative threshold or null.`);
    out[k]=v;
  }
  if(out.minDurationMs!=null && out.maxDurationMs!=null && out.minDurationMs>out.maxDurationMs)
    throw new RangeError('minDurationMs cannot exceed maxDurationMs.');
  return out;
}

const segmenter=new Intl.Segmenter('und',{granularity:'grapheme'});
const lengthOf = s => {let n=0; for(const _ of segmenter.segment(s)) n++; return n;};

export function checkQA(referenceCues,candidateCues,groups,options={}) {
  const rules=resolveRules(options), findings=[], byCandidate=new Map();
  const flag=(groupId,code,severity,message,extra={})=>findings.push({groupId,code,severity,message,...extra});
  for(const g of groups) {
    for(const j of g.cand) byCandidate.set(j,g.id);
    if(g.kind==='delete') flag(g.id,'missing-candidate','error','Reference has no candidate cue. Confirm the deletion.');
    if(g.kind==='insert') flag(g.id,'new-candidate','warning','Candidate has no reference cue. Confirm the insertion.');
    if(g.kind==='move') flag(g.id,'changed-order','warning','An exact text anchor appears in a different sequence.');
    if(g.ref.length && g.cand.length && rules.minConfidence!==null && g.confidence<rules.minConfidence)
      flag(g.id,'low-confidence','warning',`Match confidence ${Math.round(100*g.confidence)}% is below ${Math.round(100*rules.minConfidence)}%.`,
        {value:g.confidence,limit:rules.minConfidence});
    const drift = g.residualMs ?? g.deltaMs;
    if(drift!=null && rules.maxDriftMs!==null && Math.abs(drift)>rules.maxDriftMs)
      flag(g.id,'start-drift','warning',`Candidate start differs by ${drift} ms after alignment offset (raw ${g.deltaMs} ms; limit ±${rules.maxDriftMs} ms).`,
        {value:drift,rawDeltaMs:g.deltaMs,limit:rules.maxDriftMs});
    else if(drift!=null && g.ref.length && g.cand.length && rules.maxDriftMs!==null) {
      const raw=Math.max(...g.cand.map(i=>candidateCues[i].end))-Math.max(...g.ref.map(i=>referenceCues[i].end));
      const endDrift=raw-(g.deltaMs-drift);
      if(Math.abs(endDrift)>rules.maxDriftMs) flag(g.id,'end-drift','warning',
        `Candidate end differs by ${endDrift} ms after alignment offset (raw ${raw} ms; limit ±${rules.maxDriftMs} ms).`,
        {value:endDrift,rawDeltaMs:raw,limit:rules.maxDriftMs});
    }
  }
  const times=[];
  for(const [j,c] of candidateCues.entries()) {
    const groupId=byCandidate.get(j), num=j+1, duration=c.end-c.start;
    const report=(code,severity,why,extra)=>flag(groupId,code,severity,`Cue ${num}: ${why}`,{candidateIndex:j,...extra});
    const lines=visibleText(c.text).split('\n').map(x=>x.trim()), lengths=lines.map(lengthOf);
    const count=lengths.reduce((a,b)=>a+b,0), cps=count*1000/duration;
    if(count===0) report('empty-cue','error','no visible text.');
    if(rules.minDurationMs!==null && duration<rules.minDurationMs)
      report('short-duration','warning',`duration ${duration} ms is below ${rules.minDurationMs} ms.`,{value:duration,limit:rules.minDurationMs});
    if(rules.maxDurationMs!==null && duration>rules.maxDurationMs)
      report('long-duration','warning',`duration ${duration} ms exceeds ${rules.maxDurationMs} ms.`,{value:duration,limit:rules.maxDurationMs});
    if(rules.maxCps!==null && cps>rules.maxCps)
      report('reading-speed','warning',`${cps.toFixed(1)} visible characters/s exceeds ${rules.maxCps}.`,{value:Math.round(cps*100)/100,limit:rules.maxCps});
    if(rules.maxLines!==null && lines.length>rules.maxLines)
      report('line-count','warning',`${lines.length} lines exceeds ${rules.maxLines}.`,{value:lines.length,limit:rules.maxLines});
    const longest=lengths.reduce((a,b)=>Math.max(a,b),0);
    if(rules.maxLineLength!==null && longest>rules.maxLineLength)
      report('line-length','warning',`longest line has ${longest} visible characters (limit ${rules.maxLineLength}).`,{value:longest,limit:rules.maxLineLength});
    if(j && c.start<candidateCues[j-1].start)
      report('unsorted-cue','warning','starts earlier than the previous file-order cue.');
    times.push(j);
  }
  // Track the furthest active end so nested intervals are not overlooked.
  times.sort((a,b)=>candidateCues[a].start-candidateCues[b].start || a-b);
  let prior=-1;
  for(const j of times) {
    const cue=candidateCues[j];
    if(prior>=0 && cue.start<candidateCues[prior].end)
      flag(byCandidate.get(j),'overlap','warning',`Cue ${j+1}: overlaps cue ${prior+1} by ${Math.min(cue.end,candidateCues[prior].end)-cue.start} ms.`,
        {candidateIndex:j,otherCandidateIndex:prior,value:Math.min(cue.end,candidateCues[prior].end)-cue.start});
    if(prior<0 || cue.end>candidateCues[prior].end) prior=j;
  }
  return findings;
}
