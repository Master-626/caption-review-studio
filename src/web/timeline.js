// Plot original (not offset-corrected) time on both lanes. Ribbons represent
// comparison proposals, not audio features or playback. All text is DOM text.
const NS = 'http://www.w3.org/2000/svg';
const svg = (name, attrs = {}) => {
  const node = document.createElementNS(NS, name);
  for (const [key, val] of Object.entries(attrs)) node.setAttribute(key, val);
  return node;
};
export function time(ms, precision = true) {
  ms = Math.max(0, Math.round(ms));
  const minutes = Math.floor(ms / 60000), sec = String(Math.floor(ms / 1000) % 60).padStart(2, '0');
  return String(minutes).padStart(2, '0') + ':' + sec + (precision ? '.' + String(ms % 1000).padStart(3, '0') : '');
}
export function drawTimeline(host, model, selected, focus, pick, fullDuration) {
  const w = Math.max(150, host.clientWidth || 1000), h = 128;
  const refs = model.ref.cues, cands = model.cand.cues;
  const groupCues = g => [...g.ref.map(i => refs[i]), ...g.cand.map(i => cands[i])];
  let lo = 0, hi = Math.max(1000, fullDuration), hint = 'Original track time';
  if (focus && selected) {
    const cues = groupCues(selected);
    const first = Math.min(...cues.map(c => c.start)), last = Math.max(...cues.map(c => c.end));
    const pad = Math.max(500, (last - first) * .28);
    lo = Math.max(0, first - pad); hi = Math.min(hi, Math.max(lo + 500, last + pad)); hint = 'Selected group window';
  }
  const x = t => (t-lo) / (hi-lo) * (w-2) + 1;
  const exists = c => c.end >= lo && c.start <= hi;
  const shape = svg('svg',{viewBox:'0 0 '+w+' '+h, 'aria-hidden':'true', preserveAspectRatio:'none'});
  const defs = svg('defs'), gradient = svg('linearGradient',{id:'ribbon',x1:'0%',x2:'0%',y1:'0%',y2:'100%'});
  gradient.append(svg('stop',{offset:'0%','stop-color':'#b6acf6'}),svg('stop',{offset:'100%','stop-color':'#79cbbf'}));
  defs.append(gradient);shape.append(defs);
  const nodes = document.createDocumentFragment(); nodes.append(shape);
  const span = (cls, text, left, top, width) => {
    const s = document.createElement('span');s.className = cls; s.textContent = text; s.style.left = left+'px'; s.setAttribute('aria-hidden','true');
    if (top!=null) s.style.top = top+'px'; if (width!=null) s.style.width = width+'px'; nodes.append(s);return s;
  };
  // Select nice ruler increments and prevent collisions on small screens.
  const ideal = (hi-lo) / Math.max(2, Math.min(9, Math.floor(w/85)));
  const scale = 10 ** Math.floor(Math.log10(ideal));
  const step = ([1,2,2.5,5,10].find(i => i*scale >= ideal) || 10) * scale;
  for(let t=Math.ceil(lo/step)*step; t<=hi;t+=step) {
    const left=x(t); shape.append(svg('line',{x1:left,x2:left,y1:19,y2:116,stroke:'#535671','stroke-dasharray':'2 4','stroke-width':1}));
    if (left < w-36) span('axis-tick',time(t,step<1000).replace(/(\.\d)00$/,'$1'),left,null);
  }
  for (const y of [40,101]) shape.append(svg('line',{x1:0,x2:w,y1:y,y2:y,stroke:'#41455f'}));
  let groups = model.alignment.groups;
  if (focus) groups = groups.filter(g=>g===selected || groupCues(g).some(exists));
  const cap = Math.max(50,Math.round(w/4));
  if (groups.length>cap) {
    const stride=Math.ceil(groups.length/cap);
    groups=groups.filter((g,i)=>i%stride===0 || g===selected);
    hint='Sampled overview · use Focus for detail';
  }
  const byPriority=groups.filter(g=>g!==selected);
  if (selected) byPriority.push(selected);
  const ribbonLayer=svg('g'), cueLayer=svg('g');shape.append(ribbonLayer,cueLayer);
  for(const g of byPriority) {
    const active=g===selected;
    for (const [ri,i] of g.ref.entries()) for (const [cj,j] of g.cand.entries()) {
      const r=refs[i],c=cands[j];if (!exists(r) && !exists(c)) continue;
      const rx=x(r.start+(r.end-r.start)*cj/g.cand.length), re=x(r.start+(r.end-r.start)*(cj+1)/g.cand.length);
      const cx=x(c.start+(c.end-c.start)*ri/g.ref.length), ce=x(c.start+(c.end-c.start)*(ri+1)/g.ref.length);
      ribbonLayer.append(svg('path',{d:'M '+rx+' 50 C '+rx+' 71 '+cx+' 72 '+cx+' 92 L '+ce+' 92 C '+ce+' 72 '+re+' 71 '+re+' 50 Z',
        fill:'url(#ribbon)',opacity:active?'.77':'.25',stroke:active?'#b3aef2':'none','stroke-width':'.7'}));
    }
    for (const [track,ids,arr,fill,y] of [['A',g.ref,refs,active?'#d1c7ff':'#aba4da',31],['B',g.cand,cands,active?'#b7f3e3':'#82c4b7',92]]) {
      for(const i of ids) {
        const cue=arr[i];if (!exists(cue)) continue;
        const left=Math.max(1,x(cue.start)), right=Math.min(w-1,x(cue.end)), wide=Math.max(2,right-left);
        const target=svg('g',{class:'hit','data-group':g.id});
        const title=svg('title');title.textContent=track+' '+(i+1)+' · '+time(cue.start)+' – '+time(cue.end)+' · '+cue.text;target.append(title);
        target.append(svg('rect',{x:left,y,width:wide,height:18,rx:2.5,fill,stroke:active?'#fff':'none','stroke-width':active?1.4:0}));
        target.addEventListener('click',()=>pick(g.id));cueLayer.append(target);
        if(wide>=32) span('cue-chip',track+String(i+1).padStart(2,'0'),left,y,wide);
      }
    }
  }
  host.replaceChildren(nodes);return hint;
}
