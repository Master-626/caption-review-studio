import {visibleText} from './subtitles.js';

// All scores use delivery timings and visible text; no language models or network.
const EPS = 1e-9;
const MAX_CUES = 20000;
const clamp = n => Math.max(0, Math.min(1, n));
const median = a => {
  const s = [...a].sort((x,y) => x-y), k = s.length >> 1;
  return s.length % 2 ? s[k] : (s[k-1]+s[k])/2;
};
const signed = n => (n >= 0 ? '+' : '') + n + ' ms';
const keyOf = (s) => visibleText(s).normalize('NFKC')
  .toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

function uniqueMap(keys) {
  const map = new Map();
  for (const [i, k] of keys.entries()) {
    if (k.length < 3) continue;  // "OK" is too weak to lock to a different scene.
    map.set(k, map.has(k) ? -1 : i);
  }
  return map;
}

// Pick a longest order-preserving chain. Remaining unique exact pairs cross it.
function orderedAnchors(pairs) {
  const tails = [], prev = new Int32Array(pairs.length).fill(-1);
  for (let i=0; i<pairs.length; i++) {
    let lo=0, hi=tails.length;
    while (lo<hi) {
      const m=(lo+hi)>>1;
      if (pairs[tails[m]][1] < pairs[i][1]) lo=m+1; else hi=m;
    }
    if (lo) prev[i]=tails[lo-1];
    tails[lo]=i;
  }
  const kept = new Set();
  for (let i=tails.at(-1); i!=null && i>=0; i=prev[i]) kept.add(i);
  return kept;
}

function lowerBound(a,t) {
  let l=0, h=a.length;
  while(l<h) { const m=(l+h)>>1; if(a[m].start<t) l=m+1; else h=m; }
  return l;
}

function estimateOffset(r,c,anchors) {
  const shifts = anchors.map(([i,j]) => c[j].start-r[i].start).sort((a,b) => a-b);
  if (shifts.length >= 2) {
    let left=0, bestStart=0, size=0;
    for (let k=0;k<shifts.length;k++) {
      while(shifts[k]-shifts[left]>600) left++;
      if (k-left+1>size) { bestStart=left; size=k-left+1; }
    }
    if (size >= 2 && size/shifts.length>0.5)
      return {offsetMs:Math.round(median(shifts.slice(bestStart,bestStart+size))), offsetSource:'text anchors', offsetSupport:size};
  }
  const none={offsetMs:0,offsetSource:'none',offsetSupport:0};
  if (Math.min(r.length,c.length)<3) return none;
  const ref=[...r].sort((a,b)=>a.start-b.start), cand=[...c].sort((a,b)=>a.start-b.start);
  // Bounded constellation vote rather than assuming row N corresponds to N.
  const bins=new Map(), samples=[];
  for (let k=0; k<Math.min(96,ref.length); k++) {
    const f=k/(Math.min(96,ref.length)-1), i=Math.round(f*(ref.length-1));
    samples.push(ref[i]);
    const mid=Math.round(f*(cand.length-1));
    for (let j=Math.max(0,mid-4);j<=Math.min(cand.length-1,mid+4);j++) {
      const shift=cand[j].start-ref[i].start, bucket=Math.round(shift/200);
      if (!bins.has(bucket)) bins.set(bucket,[]);
      bins.get(bucket).push(shift);
    }
  }
  const guesses=[...bins.values()].sort((a,b)=>b.length-a.length).slice(0,12)
    .map(x=>Math.round(median(x)));
  const scores=[...new Set([0,...guesses])].map(shift=>{
    let sum=0, supports=0;
    for(const a of samples) {
      const k=lowerBound(cand,a.start+shift);
      let best=0;
      for (let j=Math.max(0,k-2);j<Math.min(cand.length,k+2);j++) {
        const b=cand[j];
        const near=clamp(1-Math.abs(b.start-a.start-shift)/650);
        const span=clamp(1-Math.abs((b.end-b.start)-(a.end-a.start))/1000);
        best=Math.max(best,near*(0.52+0.48*span));
      }
      sum+=best;
      if(best>=0.7) supports++;
    }
    return {shift,score:sum/samples.length,supports};
  }).sort((a,b)=>b.score-a.score || Math.abs(a.shift)-Math.abs(b.shift));
  const best=scores[0], baseline=scores.find(x=>x.shift===0);
  const rival=scores.find(x=>Math.abs(x.shift-best.shift)>600);
  // Do not infer a large slip from repetitive rhythms that admit several solutions.
  if(best.shift && best.supports>=Math.max(3,samples.length*0.40) && best.score>=0.55 && best.score-baseline.score>0.12 &&
      (!rival || best.score-rival.score >= 0.055))
    return {offsetMs:best.shift,offsetSource:'timing vote',offsetSupport:best.supports};
  return none;
}

function makeFeatures(cues,indices,keys) {
  const bySize=[null,[],[],[]];
  return (i,n)=>{
    if(bySize[n][i]) return bySize[n][i];
    let start=Infinity,end=-Infinity,key='',concurrent=false;
    for(let k=i;k<i+n;k++) {
      const x=cues[indices[k]];
      if(k>i) {
        const prior=cues[indices[k-1]];
        const shared=Math.min(prior.end,x.end)-Math.max(prior.start,x.start);
        if(shared>0.5*Math.min(prior.end-prior.start,x.end-x.start)) concurrent=true;
      }
      start=Math.min(start,x.start); end=Math.max(end,x.end); key+=keys[indices[k]];
    }
    const alphabet=/^[a-z0-9]+$/.test(key)?1:/[a-z0-9]/.test(key)?3:2;
    return bySize[n][i]={start,end,key,alphabet,concurrent};
  };
}

function pairsOf(f) {
  if(f.grams) return f.grams;
  const grams=new Set(); let prev='',n=0;
  for(const ch of f.key) {
    if(prev) grams.add(prev+ch);
    prev=ch; if(++n>=192) break;
  }
  return f.grams=grams;
}
function dice(a,b) {
  if (!a.key || !b.key || !(a.alphabet & b.alphabet)) return 0;
  if (a.key===b.key) return 1;
  const x=pairsOf(a), y=pairsOf(b);
  const small=x.size<y.size?x:y, large=x.size<y.size?y:x;
  let common=0;
  for (const v of small) if(large.has(v)) common++;
  return 2*common/(x.size+y.size || 1);
}

function evidence(a,b,offset,withText) {
  const left=b.start-offset, right=b.end-offset;
  const overlap=Math.max(0,Math.min(a.end,right)-Math.max(a.start,left));
  const union=Math.max(a.end,right)-Math.min(a.start,left);
  const span=(a.end-a.start+right-left)/2;
  const centerError=Math.abs((a.start+a.end-left-right)/2);
  const overlapScore=overlap/union;
  const near=clamp(1-centerError/Math.max(1000,span*1.05));
  const balance=Math.min(a.end-a.start,right-left)/Math.max(a.end-a.start,right-left);
  const time=(0.58*overlapScore + 0.34*near + 0.08*balance*near);
  // Exact strings are useful over cuts. Fuzzy comparisons outside the time
  // window are deliberately skipped to avoid pairing boilerplate across reels.
  const lexical=a.key && a.key===b.key ? 1 : time>0.05 ? dice(a,b) : 0;
  const score=Math.max(time*(withText?0.81:0.94)+0.06*lexical,lexical*(0.76+0.24*time));
  return {score,time,lexical,overlapScore};
}

const STEPS=[[1,1],[1,2],[2,1],[1,3],[3,1],[1,0],[0,1]];
function fitSegment(ri,ci,r,c,rk,ck,offset,withText,makeGroup) {
  const n=ri.length,m=ci.length;
  if(!n) return ci.map(j=>makeGroup([], [j]));
  if(!m) return ri.map(i=>makeGroup([i], []));
  const af=makeFeatures(r,ri,rk), bf=makeFeatures(c,ci,ck);
  // Compact trace, last four cost rows. Add the previous centre to each row's
  // range so even a very unbalanced insertion-only stretch is traversable.
  const full=(n+1)*(m+1)<=45000;
  const width=Math.min(56,Math.max(14,Math.floor(420000/(n+1))));
  const trace=[], rolling=[];
  for(let i=0;i<=n;i++) {
    const center=Math.round(i*m/n);
    const lo=full?0:Math.max(0,Math.round(Math.max(0,i-1)*m/n)-width);
    const hi=full?m:Math.min(m,center+width);
    const costs=new Float64Array(hi-lo+1).fill(Infinity);
    const row={lo,steps:new Uint8Array(costs.length)};
    trace.push(row); rolling[i%4]={lo,costs};
    for(let j=lo;j<=hi;j++) {
      const idx=j-lo;
      if(i===0&&j===0) { costs[idx]=0; continue; }
      for (let s=0;s<STEPS.length;s++) {
        const [p,q]=STEPS[s];
        if(i<p||j<q) continue;
        const prev=rolling[(i-p)%4], col=j-q-prev.lo;
        if(col<0 || col>=prev.costs.length || !Number.isFinite(prev.costs[col])) continue;
        let loss=0.58;
        if (p&&q) {
          const a=af(i-p,p), b=bf(j-q,q), ev=evidence(a,b,offset,withText);
          if (ev.score<0.30 || ((p+q)>2 && ev.score<0.54)) continue;
          if ((a.concurrent||b.concurrent) && ev.lexical<0.86) continue;
          if (p+q>2 && ev.lexical<0.86) {
            // All children must be inside the opposite span (small timing
            // tolerance), not just the better-fitting first child.
            let covered=true;
            for(let k=i-p;k<i;k++) {
              const z=r[ri[k]], mid=(z.start+z.end)/2+offset;
              if(mid<b.start-150 || mid>b.end+150) covered=false;
            }
            for(let k=j-q;k<j;k++) {
              const z=c[ci[k]], mid=(z.start+z.end)/2-offset;
              if(mid<a.start-150 || mid>a.end+150) covered=false;
            }
            if(!covered) continue;
          }
          loss=(1-ev.score)*1.58+(p+q-2)*0.25;
        }
        const total=prev.costs[col]+loss;
        if(total+EPS<costs[idx]) {costs[idx]=total; row.steps[idx]=s+1;}
      }
    }
  }
  const out=[];
  for(let i=n,j=m;i||j;) {
    const row=trace[i], step=STEPS[row.steps[j-row.lo]-1];
    if(!step) throw new Error('Could not trace subtitle alignment.');
    const [p,q]=step;
    const ev=p&&q?evidence(af(i-p,p),bf(j-q,q),offset,withText):null;
    out.push(makeGroup(ri.slice(i-p,i),ci.slice(j-q,j),ev)); i-=p;j-=q;
  }
  return out.reverse();
}

export function alignCues(referenceCues,candidateCues,options={}) {
  const r=referenceCues,c=candidateCues;
  for (const track of [r,c]) {
    if (!Array.isArray(track) || track.length>MAX_CUES) throw new RangeError(`Provide at most ${MAX_CUES} cues per track.`);
    if(track.some(z=>!Number.isSafeInteger(z.start)||z.start<0||!Number.isSafeInteger(z.end)||z.end<=z.start||typeof z.text!=='string'))
      throw new TypeError('Alignment needs cue text and valid integer-millisecond intervals.');
  }
  const rk=r.map(x=>keyOf(x.text)), ck=c.map(x=>keyOf(x.text));
  const ru=uniqueMap(rk),cu=uniqueMap(ck);
  const pairs=[];
  for(const [key,i] of ru) if(i>=0 && cu.has(key) && cu.get(key)>=0) pairs.push([i,cu.get(key)]);
  const kept=orderedAnchors(pairs), anchors=pairs.filter((_,k)=>kept.has(k));
  let estimated;
  if(options.offsetMs!=null) {
    if(!Number.isSafeInteger(options.offsetMs)) throw new TypeError('offsetMs must be a signed integer in milliseconds.');
    estimated={offsetMs:options.offsetMs,offsetSource:'manual',offsetSupport:0};
  } else estimated=estimateOffset(r,c,anchors);
  const offset=estimated.offsetMs;
  const withText=anchors.length>=Math.min(r.length,c.length)*0.2 && anchors.length>0;
  function makeGroup(ref,cand,ev=null,lock=null) {
    const kind=lock==='move'?'move':!ref.length?'insert':!cand.length?'delete':ref.length>1?'merge':cand.length>1?'split':'match';
    const deltaMs=ref.length&&cand.length?Math.min(...cand.map(i=>c[i].start))-Math.min(...ref.map(i=>r[i].start)):null;
    let confidence=0;
    const reasons=[];
    if(!ref.length || !cand.length) reasons.push(!ref.length?'No reference partner on the selected alignment path.':'No candidate partner on the selected alignment path.');
    else {
      if (lock) {
        confidence=0.97;
        reasons.push('Unique normalized text is identical in both tracks.');
        if(lock==='move') reasons.push('This exact pair crosses the order-preserving anchor chain.');
      } else {
        confidence=ev.score;
        reasons.push(`${Math.round(ev.overlapScore*100)}% time-span overlap after offset.`);
        if(ev.lexical>=0.48) reasons.push(`${Math.round(ev.lexical*100)}% normalized text similarity.`);
        else reasons.push('Timing-led proposal; translation meaning is not compared.');
        if(kind==='split'||kind==='merge') reasons.push(`Combined span covers ${ref.length} reference and ${cand.length} candidate cues.`);
        if(kind==='match') {
          const crowded=(track,idx)=>[idx-1,idx+1].some(j=>track[j]&&
            Math.abs(track[j].start-track[idx].start)<250 && Math.abs(track[j].end-track[idx].end)<350);
          if(crowded(c,cand[0]) || crowded(r,ref[0])) {
            confidence=Math.min(confidence,0.49);
            reasons.push('Ambiguous: adjacent cue has nearly the same time span.');
          }
        }
      }
      reasons.push(`Candidate starts ${signed(deltaMs)} from reference; residual ${signed(deltaMs-offset)} after offset.`);
    }
    return {id:`r${ref.map(i=>i+1).join('.')||'-'}:c${cand.map(i=>i+1).join('.')||'-'}`,
      kind,ref,cand,confidence:Math.round(clamp(confidence)*1000)/1000,reasons,deltaMs,
      residualMs:deltaMs===null?null:deltaMs-offset};
  }
  const moves=pairs.filter((_,k)=>!kept.has(k)), skipR=new Set(moves.map(p=>p[0])), skipC=new Set(moves.map(p=>p[1]));
  const groups=[];
  let i=0,j=0;
  for(const [stopR,stopC] of [...anchors,[r.length,c.length]]) {
    const ri=[],ci=[];
    while(i<stopR) { if(!skipR.has(i)) ri.push(i); i++; }
    while(j<stopC) { if(!skipC.has(j)) ci.push(j); j++; }
    for(const g of fitSegment(ri,ci,r,c,rk,ck,offset,withText,makeGroup)) groups.push(g);
    if(i<r.length) {groups.push(makeGroup([i],[j],null,'anchor'));i++;j++;}
  }
  // Weave out-of-sequence exact pairs into reference order, without disturbing
  // the relative position of insertion groups (which have no reference index).
  if(moves.length) {
    const stitched=[]; let k=0;
    for(const g of groups) {
      while(g.ref.length && k<moves.length && moves[k][0]<g.ref[0]) {
        const [a,b]=moves[k++];stitched.push(makeGroup([a],[b],null,'move'));
      }
      stitched.push(g);
    }
    for(;k<moves.length;k++) stitched.push(makeGroup([moves[k][0]],[moves[k][1]],null,'move'));
    return {...estimated,groups:stitched};
  }
  return {...estimated,groups};
}
