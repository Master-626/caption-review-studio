import {mkdir, readFile, writeFile, stat} from 'node:fs/promises';
import path from 'node:path';
import {createReview, restoreSession, sessionObject, reportObject, reportMarkdown, exportCandidate} from '../core/review.js';
import {serve} from './server.js';

const help = [
 'Caption Review Studio 1.0.1 — offline subtitle version review','',
 'caption-review studio [--port 4173] [--no-open]',
 'caption-review compare REFERENCE CANDIDATE [--out NEW_DIR | --format json|md]',
 'caption-review batch MANIFEST.json --out NEW_DIR','',
 'Review options: --rules FILE.json   --offset-ms SIGNED_INT   --session FILE.json (compare only)',
 '                --fail-on none|error|warning|flagged|open',
 'Codes: 0 completed, 1 review gate failed (outputs kept), 2 input/IO error.',
 'A batch continues after a bad pair. Paths in a manifest are relative to the manifest.',
 'Outputs never overwrite an existing directory. See docs/cli.md for settings and examples.'
].join('\n');
const flags={studio:['port','no-open'],compare:['out','format','rules','offset-ms','session','fail-on'],batch:['out','rules','offset-ms','fail-on']};
function parse(cmd,args) {
  const pos=[],o={};
  for(let i=0;i<args.length;i++) {
    const a=args[i];
    if(a==='--'){pos.push(...args.slice(i+1));break;}
    if(!a.startsWith('--')) {pos.push(a);continue;}
    const k=a.slice(2);
    if(!flags[cmd].includes(k)||Object.hasOwn(o,k)) throw Error('Unknown or repeated option: '+a);
    if(k==='no-open') o[k]=true;
    else if(!args[i+1]||args[i+1].startsWith('--')) throw Error('Missing value after '+a);
    else o[k]=args[++i];
  }
  return {pos,o};
}
function int(s,label){
  if(!/^-?\d+$/.test(s)||!Number.isSafeInteger(Number(s))) throw Error(label+' must be an integer.');
  return Number(s);
}
async function utf8(file,limit=8388608) {
  if((await stat(file)).size>limit) throw Error(path.basename(file)+' exceeds size limit.');
  try{return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await readFile(file));}
  catch(e){if(e.code==='ERR_ENCODING_INVALID_ENCODED_DATA') throw Error(path.basename(file)+': expected valid UTF-8.');throw e;}
}
const json=async file=>JSON.parse((await utf8(file)).replace(/^\uFEFF/,''));
const pretty=o=>JSON.stringify(o,null,2)+'\n';
async function model(ref,cand,rules,offsetMs,session) {
  const [a,b]=await Promise.all([utf8(ref),utf8(cand)]);
  const m=await createReview(a,b,{refName:path.basename(ref),candName:path.basename(cand),
    rules:rules??session?.rules,offsetMs:offsetMs??session?.offsetMs??null});
  if(session!==undefined) restoreSession(m,session);
  return m;
}
function gate(m,level) {
  if(level==='flagged')return m.alignment.groups.some(g=>m.decisions[g.id]?.status==='flagged');
  if(level==='open')return !m.alignment.groups.every(g=>m.decisions[g.id]?.status==='approved');
  if(level==='error')return m.issues.some(q=>q.severity==='error');
  return level==='warning' && m.issues.length>0;
}
async function newDir(d) {
  await mkdir(path.dirname(path.resolve(d)),{recursive:true});
  try {await mkdir(d);} catch(e){if(e.code==='EEXIST')throw Error('Output already exists; choose a new directory: '+d);throw e;}
}
async function emit(m,d) {
  // Render all four outputs before reserving a new destination. Never overwrite a prior run.
  const items=[['report.json',pretty(reportObject(m))],['report.md',reportMarkdown(m)],['session.json',pretty(sessionObject(m))],['candidate.'+m.cand.format,exportCandidate(m)]];
  await newDir(d);
  for(const [name,body] of items) await writeFile(path.join(d,name),body,{flag:'wx'});
}
const idOkay=s=>typeof s==='string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(s) && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(s);
export async function main(args) {
  const [cmd,...rest]=args;
  const separator=rest.indexOf('--');
  const options=separator===-1?rest:rest.slice(0,separator);
  if(!cmd || ['-h','--help','help'].includes(cmd) || options.includes('--help')) {console.log(help);return 0;}
  if(cmd==='--version'){console.log('1.0.1');return 0;}
  if(!Object.hasOwn(flags,cmd)) throw Error('Unknown command: '+cmd+'. Try --help.');
  const {pos,o}=parse(cmd,rest);
  if(cmd==='studio'){
    if(pos.length) throw Error('studio takes no positional arguments.');
    const p=int(o.port??'4173','Port'); if(p<0||p>65535)throw Error('Port must be 0–65535.');
    await serve(p,!o['no-open']);return 0;
  }
  const level=o['fail-on']||'none';
  if(!['none','open','flagged','warning','error'].includes(level))throw Error('Invalid --fail-on level.');
  const rules=o.rules?await json(o.rules):undefined, offsetMs=o['offset-ms']==null?null:int(o['offset-ms'],'Offset');
  if(cmd==='compare'){
    if(pos.length!==2 || (o.out && o.format) || (o.format && !['json','md'].includes(o.format)))throw Error('compare needs 2 paths and either --out NEW_DIR or --format json|md.');
    const m=await model(...pos,rules,offsetMs,o.session?await json(o.session):undefined);
    if(o.out) {await emit(m,o.out);console.log('Wrote '+o.out);}
    else process.stdout.write(o.format==='md'?reportMarkdown(m):pretty(reportObject(m)));
    return gate(m,level)?1:0;
  }
  if(pos.length!==1||!o.out)throw Error('batch needs a manifest file and --out NEW_DIR.');
  const manifest=await json(pos[0]), base=path.dirname(path.resolve(pos[0]));
  if(manifest?.version!==1||!Array.isArray(manifest.jobs)||!manifest.jobs.length||manifest.jobs.length>1000)throw Error('Use a version 1 manifest with 1–1000 jobs.');
  const seen=new Set();
  for(const j of manifest.jobs){
    if(!idOkay(j?.id)||seen.has(j.id.toLowerCase()))throw Error('Invalid or duplicate batch job ID: '+j?.id);
    if(![j.reference,j.candidate].every(x=>typeof x==='string' && x.length>0) || (j.session!=null && typeof j.session!=='string'))throw Error(j.id+': provide reference and candidate paths, with optional session.');
    seen.add(j.id.toLowerCase());
  }
  await newDir(o.out);
  const jobs=[];let code=0;
  for(const j of manifest.jobs) {
    try{
      const session=j.session?await json(path.resolve(base,j.session)):undefined;
      const m=await model(path.resolve(base,j.reference),path.resolve(base,j.candidate),rules,offsetMs,session);
      const failed=gate(m,level);await emit(m,path.join(o.out,j.id));
      jobs.push({id:j.id,status:failed?'gate-failed':'ok',summary:reportObject(m).summary});
      if(failed)code=Math.max(code,1);
    }catch(e){jobs.push({id:j.id,status:'error',message:e.message});code=2;}
  }
  await writeFile(path.join(o.out,'index.json'),pretty({schema:'caption-review/batch@1',gate:level,jobs}),{flag:'wx'});
  console.log(jobs.map(j=>j.id+': '+j.status).join('\n'));
  return code;
}
