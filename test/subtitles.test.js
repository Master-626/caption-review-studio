import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseSubtitles as read, writeSubtitles as write, formatTimestamp, SubtitleError} from '../src/core/subtitles.js';

test('SubRip: BOM, CRLF, non-sequential ids, inline text, position settings survive a timing edit',()=>{
  const raw='\uFEFF007\r\n00:01:02,003 --> 00:01:04,205 X1:32 X2:64\r\n<i>海雾</i>\r\nsecond line\r\n\r\n19\r\n00:02:00,000 --> 00:02:01,000\r\nNext\r\n';
  const doc=read(raw);
  assert.equal(doc.format,'srt'); assert.equal(doc.cues[0].start,62003);
  assert.equal(write(doc),raw);
  doc.cues[0].end++;
  assert.equal(write(doc),raw.replace('02,003 --> 00:01:04,205','02,003 --> 00:01:04,206'));
});

const vtt='WEBVTT review\nX-TIMESTAMP-MAP=LOCAL:00:00:00.000,MPEGTS:0\n\nSTYLE\n::cue { color: cyan }\n\nREGION\nid:port\nwidth:50%\n\nNOTE pinned\nkeep this\n\nport-a\n00:01.230 --> 00:02.450 line:80% align:start\n<v Mira>A light.</v>\n\nNOTE handoff\ncheck next cue\n\n00:03.000 --> 00:04.000\n灯\n\nNOTE end\n';
test('WebVTT exact sample: signature, map, identifiers, region/style/notes, short clocks and settings',()=>{
  const doc=read(vtt);
  assert.equal(doc.cues[1].id,null);
  assert.equal(doc.cues[0].settings,'line:80% align:start');
  assert.equal(doc.metadata.length,5); assert.equal(write(doc),vtt);
  doc.cues[0].text='Change.';
  assert.equal(write(doc),vtt.replace('<v Mira>A light.</v>','Change.'));
});

test('removing a cue leaves surrounding comments, styles and remaining identifiers',()=>{
  const doc=read(vtt); doc.cues.shift(); const output=write(doc);
  assert.ok(!output.includes('port-a')); assert.ok(output.includes('NOTE handoff\ncheck next cue\n\n00:03'));
  assert.equal(read(output).cues.length,1); assert.equal(read(output).metadata.length,5);
});
test('a valid second-line timing distinguishes a cue identifier from a metadata introducer',()=>{
  for(const id of ['NOTE pier','STYLE','REGION']) {
    const raw='WEBVTT\n\n'+id+'\n00:01.000 --> 00:02.000\nOne\n';
    const doc=read(raw);assert.equal(doc.cues[0].id,id);assert.equal(write(doc),raw);
  }
});
test('explicit cross-format write retains cue times and raw payload but drops format-only fields',()=>{
  const out=write(read(vtt),'srt'), cues=read(out).cues;
  assert.ok(!out.includes('line:80%')); assert.equal(cues[0].id,'1');
  assert.equal(cues[0].text,'<v Mira>A light.</v>'); assert.equal(cues[1].start,3000);
  assert.equal(read(write(read(out),'webvtt')).format,'vtt');
});
test('tolerate unnumbered SRT, decimal point and bare carriage return without normalizing unedited timing',()=>{
  const raw='00:00:00.000   -->  00:00:01.050\rHello\r';
  assert.equal(write(read(raw)),raw);
});

for(const [description,input,line,fmt] of [
  ['bad minutes','1\n00:61:00,000 --> 00:61:01,000\nHi',2],
  ['bad milliseconds','1\n00:01:00,00 --> 00:01:01,000\nHi',2],
  ['reversed interval','WEBVTT\n\n00:06.000 --> 00:03.000\nHi',3],
  ['bad cue separator','WEBVTT\n\n00:01.000 --> 00:02.000\nHi\n00:03.000 --> 00:04.000\nBye',5],
  ['missing header separator','WEBVTT\n00:01.000 --> 00:02.000\nOne',2],
  ['wrong explicit format','1\n00:00:01,000 --> 00:00:02,000\nHi',1,'vtt'],
  ['mid-track STYLE','WEBVTT\n\n00:00.000 --> 00:01.000\nHi\n\nSTYLE\n::cue {color: red}',6],
  ['missing cue timing','42',2],
  ['embedded NUL','1\n00:00:01,000 --> 00:00:02,000\nBad\0text',3],
  ['second arrow','WEBVTT\n\n00:01.000 --> 00:02.000 --> 00:04.000\nHi',3],
  ['overflow','1\n99999999999999999:01:01,000 --> 99999999999999999:01:01,050\nHi',2],
]) test(`reject ${description} with one-based source line`,()=>{
  assert.throws(()=>read(input,fmt),e=>e instanceof SubtitleError && e.line===line && e.message.includes('Line '+line));
});

test('writing invalid edited state is an error, not a second cue or silent truncation',()=>{
  for(const patch of [{end:0},{start:0.5},{id:'bad --> id'},{settings:'\nNOTE'},{text:'first\n\nsecond'},{text:'a --> b'}]) {
    const doc=read(vtt);Object.assign(doc.cues[0],patch);assert.throws(()=>write(doc),TypeError);
  }
});
test('empty payload and no-cue documents are represented explicitly',()=>{
  assert.equal(read('WEBVTT\n').cues.length,0);
  assert.equal(read('1\n00:00:01,000 --> 00:00:02,000\n').cues[0].text,'');
  assert.equal(write(read('','srt')),'');
});
test('milliseconds stable through generated timestamp boundaries and >24 h',()=>{
  for(const t of [0,1,999,1000,59999,60000,3599999,3600000,91473340]) {
    for(const fmt of ['srt','vtt']) {
      const out=write({format:fmt,cues:[{start:t,end:t+1,text:'T',id:null}]});
      assert.equal(read(out,fmt).cues[0].start,t);
    }
  }
  assert.throws(()=>formatTimestamp(-1));assert.throws(()=>read('', 'ass'));
});
