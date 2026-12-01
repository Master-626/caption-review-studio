import {createReview, setDecision, sessionObject, restoreSession, reportMarkdown, reportObject, exportCandidate, SESSION_SCHEMA} from '../core/review.js';
import {DEFAULT_RULES} from '../core/qa.js';
import {drawTimeline, time} from './timeline.js';

const $ = id => document.getElementById(id);
const el = (tag, text, cls) => {
  const n=document.createElement(tag); if (text!=null) n.textContent=text; if(cls)n.className=cls; return n;
};
const stateKey = 'caption-review/v1:' + new URL('.',location.href).pathname;
const optOutKey = stateKey+':no-save';
const loopback = ['localhost','127.0.0.1','[::1]'].includes(location.hostname);
const kinds = {match:'Match',split:'Split',merge:'Merge',insert:'Insertion',delete:'Deletion',move:'Moved passage'};
const ruleLabels = {maxCps:'Maximum characters / second',maxLineLength:'Maximum characters / line',maxLines:'Maximum lines / cue',minDurationMs:'Minimum duration (ms)',maxDurationMs:'Maximum duration (ms)',maxDriftMs:'Maximum residual drift (ms)',minConfidence:'Minimum confidence (0–1)'};
const PAGE=60, TRACK_LIMIT=8*1024*1024, SESSION_LIMIT=16*1024*1024;
let model=null, selected=null, issueMap=new Map(), indices=new Map(), visible=[], page=0, focus=false, duration=1000;
let pendingSave=0, resizeFrame=0, remember=true, generation=0, isExample=false;
const icons={
  match:'M2 5h16M2 13h16',split:'M2 9h5m0 0 5-5h6M7 9l5 5h6',merge:'M2 4h5l5 5h6M2 14h5l5-5',
  insert:'M2 9h9m3-4v8m-4-4h8',delete:'M2 9h4m4 0h8',move:'M2 4h4l7 10h5M2 14h4l7-10h5'
};
function icon(kind) {
  const box=el('span',null,'row-icon'+(kind==='match'?'':' change'));box.setAttribute('aria-hidden','true');
  const s=document.createElementNS('http://www.w3.org/2000/svg','svg');s.setAttribute('viewBox','0 0 20 18');
  const p=document.createElementNS(s.namespaceURI,'path');p.setAttribute('d',icons[kind]||icons.match);
  s.append(p);box.append(s);return box;
}
const getState = g => model.decisions[g.id] || {status:'pending',note:''};
const signMs = n => (n>0?'+':n<0?'−':'') + Math.abs(n).toLocaleString('en-US') + ' ms';
const allGroups = () => model?.alignment.groups||[];
const getGroup = () => indices.has(selected)?allGroups()[indices.get(selected)]:null;
function notify(text,err=false) {
  $('message').hidden=!text; $('message').classList.toggle('error',err); $('status').textContent=text;
}
function diagError(id,error) { const n=$(id);n.hidden=!error; n.textContent=error ? (error.message||String(error)) : ''; }
function persist() {
  clearTimeout(pendingSave);pendingSave=0;if(!remember || !model)return;
  try {
    const data={version:1,refText:model.refText,candText:model.candText,refName:model.refName,candName:model.candName,
      session:sessionObject(model),selected,filter:$('filter').value,focus,example:isExample};
    localStorage.setItem(stateKey,JSON.stringify(data));
    $('storage-state').textContent='Saved on this device · last pair and review decisions';
  } catch {
    // Never leave an older pair disguised as the current saved workspace.
    try {localStorage.removeItem(stateKey);}catch{}
    $('storage-state').textContent='Not saved on this device. Export a portable session to keep your work.';
  }
}
function soonSave() {clearTimeout(pendingSave);pendingSave=setTimeout(persist,300);}
function refreshCache() {
  issueMap=new Map();indices=new Map();
  for (const issue of model.issues){if(!issueMap.has(issue.groupId))issueMap.set(issue.groupId,[]);issueMap.get(issue.groupId).push(issue);}
  allGroups().forEach((g,i)=>indices.set(g.id,i));
  duration=1000;
  for(const track of [model.ref.cues,model.cand.cues])for(const cue of track)duration=Math.max(duration,cue.end);
}
function setView(next,{id,filter='all',zoom=false,example=false}={}) {
  model=next;isExample=example;refreshCache();focus=!!zoom;
  $('filter').value=Array.from($('filter').options).some(o=>o.value===filter)?filter:'all';
  selected=indices.has(id)?id:((example?allGroups().find(g=>g.kind==='split'||g.kind==='merge'):null)||allGroups()[0])?.id;
  page=0; $('studio').dataset.ready='true'; $('open-export').disabled=false; $('open-rules').disabled=false;
  $('ref-name').textContent=model.refName;$('cand-name').textContent=model.candName;
  $('pair-caption').textContent=(example?'Harbor example':'Local subtitle pair')+' · '+model.ref.cues.length+' reference cues / '+model.cand.cues.length+' candidate cues';
  $('offset-tag').textContent=(model.offsetMs==null?'Estimated':'Manual')+' offset '+signMs(model.alignment.offsetMs);
  renderAll();
}
function filteredGroups() {
  const filter=$('filter').value;
  return allGroups().filter(g=>filter==='all' || (filter==='issues'?issueMap.has(g.id):filter==='structure'?g.kind!=='match':getState(g).status===filter));
}
function renderAll() {
  visible=filteredGroups();
  if(!visible.some(g=>g.id===selected))selected=visible[0]?.id??null;
  const selectedIndex=visible.findIndex(g=>g.id===selected);
  page=selectedIndex<0?0:Math.floor(selectedIndex/PAGE);
  updateProgress();renderList();renderDetail();renderChart();
}
function updateProgress(){
  const done=Object.values(model.decisions).filter(d=>d.status!=='pending').length;
  const n=allGroups().length;
  $('review-count').textContent=done+' / '+n+' reviewed';$('review-percent').textContent=(n?Math.round(100*done/n):0)+'%';
  $('progress').max=n||1;$('progress').value=done;$('queue-count').textContent=String(n);
}
function renderList() {
  const list=$('group-list'), fragment=document.createDocumentFragment();
  for (const g of visible.slice(page*PAGE,(page+1)*PAGE)) {
    const st=getState(g), issues=issueMap.get(g.id)?.length || 0;
    const cue=g.ref.length?model.ref.cues[g.ref[0]]:model.cand.cues[g.cand[0]];
    const btn=el('button',null,'group-row');btn.type='button';btn.dataset.kind=g.kind;btn.dataset.group=g.id;btn.dataset.status=st.status;
    btn.setAttribute('aria-current',String(g.id===selected));
    const label=el('span',null,'row-label'),text=cue?.text?.trim().replace(/\s+/gu,' ')||'Empty cue';
    label.append(el('strong',text),el('small',String(indices.get(g.id)+1).padStart(2,'0')+' · '+(kinds[g.kind]||g.kind)+' · '+time(cue?.start||0,false)));
    const stateLabel=st.status==='approved'?'✓':st.status==='flagged'?'Flag':issues?String(issues)+' QA':'';
    const mark=el('span',stateLabel,'row-state '+(st.status==='pending'&&issues?'warning':st.status));
    if(stateLabel)mark.setAttribute('aria-label',st.status==='pending'?issues+' quality findings':st.status);
    btn.append(icon(g.kind),label,mark);fragment.append(btn);
  }
  if(!visible.length)fragment.append(el('p','No groups in this filter. Choose All groups to continue.','empty'));
  list.replaceChildren(fragment);const pages=Math.ceil(visible.length/PAGE);
  $('queue-meta').textContent=visible.length+' shown';$('pager').hidden=pages<=1;
  $('page-state').textContent=(page+1)+' / '+pages;$('prev-page').disabled=page===0;$('next-page').disabled=page+1>=pages;
}
function cueList(target,track,ids) {
  const nodes=document.createDocumentFragment();
  for(const i of ids){const cue=track.cues[i], item=el('div',null,'cue');
    item.append(el('small','#'+(i+1)+'　'+time(cue.start)+' – '+time(cue.end)),el('p',cue.text||'Empty cue'));nodes.append(item);
  }
  if(!ids.length)nodes.append(el('p','No corresponding cue','empty'));$(target).replaceChildren(nodes);
}
function renderDetail() {
  const g=getGroup();$('detail-body').hidden=!g;
  $('selected-number').textContent=g?'Group '+String(indices.get(g.id)+1).padStart(2,'0'):'';
  $('group-title').textContent=g?(kinds[g.kind]||g.kind)+' · '+g.ref.length+' → '+g.cand.length:'No group selected';
  if(!g){$('decision-state').textContent='';$('decision-state').className='';return;}
  const state=getState(g);
  $('decision-state').className='state-label '+state.status;$('decision-state').textContent=state.status==='pending'?'Pending review':state.status==='approved'?'Approved':'Flagged';
  cueList('ref-cues',model.ref,g.ref);cueList('cand-cues',model.cand,g.cand);
  $('confidence').textContent=g.ref.length&&g.cand.length?Math.round(g.confidence*100)+'% confidence':'Unpaired cue';
  const reasons=el('ul');for(const msg of g.reasons)reasons.append(el('li',msg));$('reasons').replaceChildren(reasons);
  const issues=issueMap.get(g.id)||[];$('issue-count').textContent=issues.length+' '+(issues.length===1?'finding':'findings');
  const issueNodes=document.createDocumentFragment();
  for(const issue of issues) {const box=el('div',null,'issue '+issue.severity);box.append(el('strong',issue.severity==='error'?'Error: ':'Check: '),document.createTextNode(issue.message));issueNodes.append(box);}
  if(!issues.length)issueNodes.append(el('p','No findings under the active rules.','ok'));$('issues').replaceChildren(issueNodes);
  $('note').value=state.note||'';$('approve').setAttribute('aria-pressed',String(state.status==='approved'));$('flag').setAttribute('aria-pressed',String(state.status==='flagged'));
}
function renderChart(){
  if(!model)return;$('view-group').disabled=!getGroup();$('view-all').setAttribute('aria-pressed',String(!focus));$('view-group').setAttribute('aria-pressed',String(focus));
  $('chart-hint').textContent=drawTimeline($('plot'),model,getGroup(),focus,pickFromTimeline,duration);
}
function pick(id,scroll=false) {
  if(!indices.has(id))return;const keepFocus=$('group-list').contains(document.activeElement);
  selected=id;renderAll();
  if(keepFocus)$('group-list').querySelector('[aria-current="true"]')?.focus({preventScroll:true});
  if(scroll){const row=$('group-list').querySelector('[aria-current="true"]');if(row){const list=$('group-list'),a=row.getBoundingClientRect(),b=list.getBoundingClientRect();
    if(a.top<b.top)list.scrollTop+=a.top-b.top;else if(a.bottom>b.bottom)list.scrollTop+=a.bottom-b.bottom;}}
  soonSave();
}
function pickFromTimeline(id) {
  if(!visible.some(g=>g.id===id)){$('filter').value='all';notify('Showing all groups to inspect the timeline selection.');}pick(id,true);
}
function decide(status) {
  const g=getGroup();if(!g)return;
  const oldIndex=visible.findIndex(x=>x.id===g.id);
  try{setDecision(model,g.id,status,$('note').value);}catch(error){notify(error.message,true);return;}
  const filtered=filteredGroups();
  if(!filtered.some(x=>x.id===g.id))selected=filtered[Math.min(filtered.length-1,oldIndex)]?.id;
  renderAll();persist();notify((status==='approved'?'Approved':status==='flagged'?'Flagged':'Reset')+' group '+(indices.get(g.id)+1)+'.');
}
function dialog(id) {$(id).showModal();}
function openImport(){diagError('import-error',null);dialog('import-dialog');}
function showRules(rules,offset) {
  for(const k of Object.keys(DEFAULT_RULES))$('rule-'+k).value=rules[k]??'';$('offset-ms').value=offset??'';
}
function makeInputs() {
  for(const [k,v] of Object.entries(DEFAULT_RULES)) {
    const label=el('label',ruleLabels[k]||k), input=el('input');input.id='rule-'+k;input.type='number';input.min='0';
    input.step=['maxCps','minConfidence'].includes(k)?'any':'1';if(k==='minConfidence')input.max='1';input.placeholder='Disabled';input.value=v;
    label.append(input);$('rule-inputs').append(label);
  }
}
async function readFile(file,session=false){
  if(!file)throw new Error('Select a file first.');
  if(file.size>(session?SESSION_LIMIT:TRACK_LIMIT))throw new Error(session?'Session JSON exceeds the 16 MiB browser import limit.':'Subtitle files must be 8 MiB or smaller per track. Split larger projects into reels.');
  try {return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());}
  catch{throw new Error(file.name+' could not be read as UTF-8. Save a UTF-8 copy and try again.');}
}
async function loadExample(){
  const fetchText=async url=>{const r=await fetch(new URL(url,import.meta.url));if(!r.ok)throw new Error('Could not open the bundled harbor example. Open your own pair instead.');return r.text();};
  const names=['harbor.reference.srt','harbor.candidate.vtt'];
  const [ref,cand]=await Promise.all(names.map(n=>fetchText('../../examples/'+n)));
  return createReview(ref,cand,{refName:names[0],candName:names[1]});
}
function download(name,content,type) {
  const url=URL.createObjectURL(new Blob([content],{type}));
  const a=el('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),5000);
}
function json(value){return JSON.stringify(value,null,2)+'\n';}
function events(){
  $('dismiss-status').onclick=()=>notify('');
  for(const b of document.querySelectorAll('dialog .close'))b.onclick=()=>b.closest('dialog').close();
  $('open-import').onclick=openImport;
  $('open-help').onclick=()=>dialog('help-dialog');
  $('open-rules').onclick=()=>{showRules(model.rules,model.offsetMs);diagError('rules-error',null);dialog('rules-dialog');};
  $('reset-rules').onclick=()=>showRules(DEFAULT_RULES,null);
  $('open-export').onclick=()=>{const n=allGroups().length, done=Object.values(model.decisions).filter(d=>d.status!=='pending').length;
    $('export-summary').textContent=done+' of '+n+' groups reviewed. Pending groups remain visible in reports.';dialog('export-dialog');};
  $('group-list').addEventListener('click',e=>{const row=e.target.closest('.group-row');if(row)pick(row.dataset.group);});
  $('group-list').addEventListener('keydown',e=>{
    if((e.key==='Enter'||e.key===' ')&&e.target.closest('.group-row')){
      e.preventDefault();pick(e.target.closest('.group-row').dataset.group);$('group-list').querySelector('[aria-current="true"]')?.focus({preventScroll:true});}
  });
  $('filter').onchange=()=>{renderAll();soonSave();};
  $('prev-page').onclick=()=>{if(page>0)pick(visible[(page-1)*PAGE].id,true);};
  $('next-page').onclick=()=>{if((page+1)*PAGE<visible.length)pick(visible[(page+1)*PAGE].id,true);};
  for (const [id,value] of [['view-all',false],['view-group',true]]) $(id).onclick=()=>{focus=value;renderChart();soonSave();};
  $('note').oninput=()=>{const g=getGroup();if(!g)return;try{setDecision(model,g.id,getState(g).status,$('note').value);soonSave();}catch(error){notify(error.message,true);}};
  for (const [id,status] of [['approve','approved'],['flag','flagged'],['pending','pending']])$(id).onclick=()=>decide(status);
  $('import-form').onsubmit=async e=>{
    e.preventDefault();diagError('import-error',null);const run=++generation;
    const a=$('reference-file').files[0],b=$('candidate-file').files[0];$('import-pair').disabled=true;
    try {const [r,c]=await Promise.all([readFile(a),readFile(b)]);const next=await createReview(r,c,{refName:a.name,candName:b.name});
      if(run!==generation)return;setView(next);persist();$('import-dialog').close();notify('Opened '+a.name+' and '+b.name+'.');}
    catch(error){diagError('import-error',error);}finally{$('import-pair').disabled=false;}
  };
  $('load-demo').onclick=async()=>{
    const run=++generation;diagError('import-error',null);
    try{const next=await loadExample();if(run!==generation)return;setView(next,{example:true});persist();$('import-dialog').close();notify('Opened the original harbor example.');}catch(error){diagError('import-error',error);}
  };
  $('restore-file').onchange=async()=>{
    const input=$('restore-file'),run=++generation;diagError('import-error',null);
    try {
      if(!model)throw new Error('Open the original subtitle pair first.');
      const snapshot=JSON.parse(await readFile(input.files[0],true));
      if(!snapshot || snapshot.schema!==SESSION_SCHEMA)throw new Error('Not a supported review session. Choose the exported portable session JSON, not a report.');
      const next=await createReview(model.refText,model.candText,{refName:model.refName,candName:model.candName,rules:snapshot.rules,offsetMs:snapshot.offsetMs});
      restoreSession(next,snapshot);if(run!==generation)return;
      setView(next,{id:selected,example:isExample});persist();$('import-dialog').close();notify('Restored review decisions from the portable session.');
    }catch(error){diagError('import-error',error);}finally{input.value='';}
  };
  $('rules-form').onsubmit=async e=>{
    e.preventDefault();const run=++generation;diagError('rules-error',null);$('apply-rules').disabled=true;
    try {
      const rules=Object.fromEntries(Object.keys(DEFAULT_RULES).map(k=>[k,$('rule-'+k).value===''?null:Number($('rule-'+k).value)]));
      const offsetMs=$('offset-ms').value===''?null:Number($('offset-ms').value);
      const next=await createReview(model.refText,model.candText,{refName:model.refName,candName:model.candName,rules,offsetMs});
      if(run!==generation)return;
      const original=Object.entries(model.decisions),newGroups=new Map(next.alignment.groups.map(g=>[g.id,g]));let kept=0;
      for(const [id,d] of original){const before=allGroups()[indices.get(id)],after=newGroups.get(id);
        if(before && after && before.ref.join(',')===after.ref.join(',') && before.cand.join(',')===after.cand.join(',')){
          setDecision(next,id,d.status,d.note);kept++;}}
      setView(next,{id:selected,filter:$('filter').value,zoom:focus,example:isExample});persist();$('rules-dialog').close();
      notify('Rules applied. '+kept+' decisions or notes retained on unchanged groups; '+(original.length-kept)+' no longer matched.');
    }catch(error){diagError('rules-error',error);}finally{$('apply-rules').disabled=false;}
  };
  const actions={
    'download-report':()=>download('caption-review.md',reportMarkdown(model),'text/markdown;charset=utf-8'),
    'download-json':()=>download('caption-review.report.json',json(reportObject(model)),'application/json'),
    'download-session':()=>download('caption-review.session.json',json(sessionObject(model)),'application/json'),
    'download-candidate':()=>download('reviewed.'+model.cand.format,exportCandidate(model),'text/plain;charset=utf-8')};
  for(const [id,fn] of Object.entries(actions))$(id).onclick=()=>{try{fn();}catch(error){$('export-dialog').close();notify(error.message,true);}};
  function changeRemember(value) {
    remember=value;$('remember').checked=value;clearTimeout(pendingSave);pendingSave=0;
    try {
      if(value){localStorage.setItem(optOutKey,'0');persist();}
      else{localStorage.removeItem(stateKey);localStorage.setItem(optOutKey,'1');$('storage-state').textContent='Session only · export a portable session before closing this tab.';}
    }catch{$('storage-state').textContent='Browser storage unavailable. Export a portable session before closing.';}
  }
  $('remember').onchange=()=>changeRemember($('remember').checked);
  $('forget').onclick=()=>{changeRemember(false);$('import-dialog').close();notify('Automatic saving is off. The current pair remains open in this tab.');};
  document.addEventListener('keydown',e=>{
    if(e.repeat||e.ctrlKey||e.metaKey||e.altKey||e.isComposing||document.querySelector('dialog[open]'))return;
    if(/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)||e.target.isContentEditable)return;
    const key=e.key.toLowerCase();if(key==='?'){e.preventDefault();dialog('help-dialog');return;}if(!model)return;
    if(key==='j'||key==='k'){e.preventDefault();const i=visible.findIndex(g=>g.id===selected)+(key==='j'?1:-1);if(i>=0&&i<visible.length)pick(visible[i].id,true);}
    else if(key==='a'||key==='f'){e.preventDefault();decide(key==='a'?'approved':'flagged');}
    else if(key==='n'&&getGroup()){e.preventDefault();$('note').focus();}
  });
  window.addEventListener('pagehide',()=>{if(pendingSave)persist();});
  const resize=()=>{cancelAnimationFrame(resizeFrame);resizeFrame=requestAnimationFrame(renderChart);};
  if(typeof ResizeObserver==='function')new ResizeObserver(resize).observe($('plot'));else window.addEventListener('resize',resize);
}
async function start(){
  makeInputs();events();let cached=null,failure=null;
  if(!loopback)$('processing-mode').textContent='Local processing';
  try{const pref=localStorage.getItem(optOutKey);remember=pref===null?loopback:pref==='0';if(remember)cached=localStorage.getItem(stateKey);}catch{remember=false;}
  $('remember').checked=remember;if(!remember)$('storage-state').textContent='Session only · export a portable session before closing.';
  const run=++generation;
  if(cached)try{
    const d=JSON.parse(cached);if(d.version!==1)throw new Error('Unrecognized saved workspace version.');
    const next=await createReview(d.refText,d.candText,{refName:d.refName,candName:d.candName,rules:d.session.rules,offsetMs:d.session.offsetMs});
    restoreSession(next,d.session);if(run!==generation)return;
    setView(next,{id:d.selected,filter:d.filter,zoom:d.focus,example:d.example});$('storage-state').textContent='Restored on this device · last pair and review decisions';return;
  }catch(error){failure=error;}
  try{const next=await loadExample();if(run!==generation)return;setView(next,{example:true});
    if(failure){remember=false;$('remember').checked=false;$('storage-state').textContent='Automatic saving paused; the unreadable saved copy has not been replaced.';notify('Could not restore the last workspace: '+failure.message+' Open your pair and restore an exported session.',true);}
    else persist();
  }catch(error){if(run!==generation)return;$('pair-caption').textContent='Open a reference and candidate subtitle to begin.';notify(error.message,true);}
}
start().catch(error=>notify(error.message,true));
