/** A fail-closed, text-preserving reader for UTF-8 subtitle delivery files. */
export class SubtitleError extends Error {
  constructor(line, message) {
    super(`Line ${line}: ${message}`);
    this.name = 'SubtitleError';
    this.line = line;
  }
}

function formatName(format) {
  const name = String(format).toLowerCase().replace(/^\./, '');
  if (name === 'webvtt' || name === 'vtt') return 'vtt';
  if (name === 'srt' || name === 'auto') return name;
  throw new TypeError(`Unknown subtitle format: ${format}`);
}

function timestamp(value, fmt, line) {
  const m = fmt === 'srt'
    ? /^(\d+):(\d{2}):(\d{2})[,.](\d{3})$/.exec(value)
    : /^(?:(\d{2,}):)?(\d{2}):(\d{2})\.(\d{3})$/.exec(value);
  if (!m || +m[2] > 59 || +m[3] > 59)
    throw new SubtitleError(line, `Invalid ${fmt.toUpperCase()} timestamp "${value}".`);
  const t = ((+(m[1] || 0) * 60 + +m[2]) * 60 + +m[3]) * 1000 + +m[4];
  if (!Number.isSafeInteger(t)) throw new SubtitleError(line, 'Timestamp is too large.');
  return t;
}

const timing = /^\s*(\S+)\s+-->\s+(\S+)(?:[ \t]+(.*?))?\s*$/;
const blank = (line) => /^[ \t]*$/.test(line);
const signature = /^WEBVTT(?:[ \t].*)?$/;

// Text evidence and QA share the same display approximation. Do not swallow
// ordinary comparisons such as "x < y and y > z", or reinterpret escaped tags.
const entities={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',lrm:'\u200E',rlm:'\u200F'};
export function visibleText(text) {
  return text.replace(/<\/?(?:b|i|u|c|v|lang|ruby|rt|font)(?=[\s.>/])[^<>\n]*>|<(?:\d+:)?\d{2}:\d{2}\.\d{3}>/gi,'')
    .replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp|lrm|rlm);/gi,(all,token)=>{
      if(token[0]!=='#') return entities[token.toLowerCase()];
      const num=token[1].toLowerCase()==='x'?parseInt(token.slice(2),16):Number(token.slice(1));
      return Number.isInteger(num) && num>=0 && num<=0x10ffff ? String.fromCodePoint(num) : all;
    }).replace(/[\u200e\u200f]/g,'');
}

export function parseSubtitles(text, format = 'auto') {
  if (typeof text !== 'string') throw new TypeError('Subtitle input must be decoded text.');
  const bom = text.startsWith('\uFEFF');
  const eol = text.match(/\r\n|\r|\n/)?.[0] || '\n';
  const lines = text.slice(bom ? 1 : 0).split(/\r\n|\r|\n/);
  const nulLine = lines.findIndex(line=>line.includes('\0'));
  if(nulLine>=0) throw new SubtitleError(nulLine+1,'Unexpected NUL character. Re-export the source as UTF-8.');
  let fmt = formatName(format);
  if (fmt === 'auto') fmt = signature.test(lines[0]) ? 'vtt' : 'srt';
  const doc = { format: fmt, bom, eol, header: [], metadata: [], cues: [] };
  let i = 0;
  if (fmt === 'vtt') {
    if (!signature.test(lines[0]) || lines[0].includes('-->'))
      throw new SubtitleError(1, 'Expected a WEBVTT header.');
    while (i < lines.length && !blank(lines[i])) {
      if (lines[i].includes('-->')) throw new SubtitleError(i+1, 'Missing blank line after WEBVTT header.');
      doc.header.push(lines[i++]);
    }
  }
  while (i < lines.length) {
    if (blank(lines[i])) { i++; continue; }
    const begin = i;
    while (i < lines.length && !blank(lines[i])) i++;
    const block = lines.slice(begin, i);
    if (fmt === 'vtt' && !block[1]?.includes('-->') &&
        (/^NOTE(?:[ \t]|$)/.test(block[0]) || /^(?:STYLE|REGION)[ \t]*$/.test(block[0]))) {
      if (!block[0].startsWith('NOTE') && doc.cues.length)
        throw new SubtitleError(begin+1, 'STYLE and REGION must precede the first cue.');
      const bad = block.findIndex(s => s.includes('-->'));
      if (bad >= 0) throw new SubtitleError(begin+bad+1, 'Unexpected arrow inside metadata; check the block separator.');
      doc.metadata.push({ beforeCue: doc.cues.length, text: block.join('\n') });
      continue;
    }
    const hasId = !block[0].includes('-->');
    const k = hasId ? 1 : 0;
    if (hasId && fmt === 'srt' && !/^\d+$/.test(block[0].trim()))
      throw new SubtitleError(begin+1, 'Expected a numeric cue identifier or timing line.');
    const row = begin + k + 1;
    const m = timing.exec(block[k] ?? '');
    if (!m) throw new SubtitleError(row, 'Expected two timestamps separated by " --> ".');
    const start = timestamp(m[1], fmt, row), end = timestamp(m[2], fmt, row);
    if (end <= start) throw new SubtitleError(row, 'Cue end must be later than its start.');
    for (let j = k+1; j < block.length; j++) {
      if (fmt === 'vtt' ? block[j].includes('-->') : /^\s*\d+:\d{2}:\d{2}[,.]\d{3}\s+-->/.test(block[j]))
        throw new SubtitleError(begin+j+1, 'Unexpected timing arrow in cue text; check the blank line between cues.');
    }
    const settings = m[3] || '';
    if (settings.includes('-->')) throw new SubtitleError(row, 'Unexpected second timing arrow.');
    doc.cues.push({ id: hasId ? block[0] : null, start, end, settings,
      text: block.slice(k+1).join('\n'), sourceIndex: doc.cues.length, line: row,
      sourceTiming: { start, end, settings, raw: block[k] } });
  }
  return doc;
}

export function formatTimestamp(t, fmt = 'vtt') {
  if (!Number.isSafeInteger(t) || t < 0) throw new TypeError('Timestamp must be nonnegative integer milliseconds.');
  const pad = (n, width) => String(n).padStart(width, '0');
  return `${pad(Math.floor(t/3600000),2)}:${pad(Math.floor(t/60000)%60,2)}:${pad(Math.floor(t/1000)%60,2)}${fmt === 'srt' ? ',' : '.'}${pad(t%1000,3)}`;
}

export function writeSubtitles(doc, format = doc.format) {
  const fmt = formatName(format);
  if (fmt === 'auto') throw new TypeError('Specify an output format.');
  const same = fmt === doc.format;
  const blocks = [];
  if (fmt === 'vtt') blocks.push(same && doc.header?.length ? doc.header.join('\n') : 'WEBVTT');
  const metadata = same && fmt === 'vtt' ? doc.metadata || [] : [];
  let mi = 0;
  const flush = (index) => {
    while (mi < metadata.length && metadata[mi].beforeCue <= index) blocks.push(metadata[mi++].text);
  };
  flush(0);
  for (const [n, c] of doc.cues.entries()) {
    if (!Number.isSafeInteger(c.start) || c.start < 0 || !Number.isSafeInteger(c.end) || c.end <= c.start)
      throw new TypeError(`Cue ${n+1}: invalid interval.`);
    flush(c.sourceIndex ?? -1);
    const settings = same ? c.settings || '' : '';
    const original = same && c.sourceTiming;
    const line = original && c.start === original.start && c.end === original.end && settings === original.settings
      ? original.raw : `${formatTimestamp(c.start,fmt)} --> ${formatTimestamp(c.end,fmt)}${settings ? ' '+settings : ''}`;
    const id = same ? c.id : fmt === 'srt' ? String(n+1) : null;
    const payload = c.text.replace(/\r\n?/g, '\n');
    if ((id != null && (blank(String(id)) || /[\r\n]/.test(id) || String(id).includes('-->') ||
        (fmt === 'srt' && !/^\d+$/.test(String(id).trim())))) || /[\r\n]|-->/.test(settings))
      throw new TypeError(`Cue ${n+1}: invalid identifier or settings.`);
    if (payload && (payload.split('\n').some(blank) || (fmt === 'vtt' ? payload.includes('-->') :
        /^\s*\d+:\d{2}:\d{2}[,.]\d{3}\s+-->/m.test(payload))))
      throw new TypeError(`Cue ${n+1}: text would break subtitle block structure.`);
    blocks.push([...(id == null ? [] : [id]), line, ...(payload ? [payload] : [])].join('\n'));
  }
  flush(Infinity);
  const eol = same ? doc.eol || '\n' : '\n';
  return (same && doc.bom ? '\uFEFF' : '') + (blocks.join('\n\n') + (blocks.length ? '\n' : '')).replace(/\n/g, eol);
}
