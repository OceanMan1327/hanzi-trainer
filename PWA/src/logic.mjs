export const MY_GROUP = 'my_group';
export const tones = { a:'āáǎà', e:'ēéěè', i:'īíǐì', o:'ōóǒò', u:'ūúǔù', ü:'ǖǘǚǜ' };
const marks = '\u0304\u0301\u030c\u0300';
export const stripTones = text => text.normalize('NFD').replace(/[\u0304\u0301\u030c\u0300]/gu,'').normalize('NFC');
export const hanKey = text => text.normalize('NFC').trim().toLowerCase().replace(/[\s\p{Z}]+/gu,'');
const aliases = text => text.replace(/u:|v/giu, v => v[0] === v[0].toUpperCase() ? 'Ü' : 'ü');
const markVowel = (v, n) => {
  const lower = stripTones(v).toLowerCase();
  const result = tones[lower]?.[n-1] ?? lower;
  return v === v.toUpperCase() ? result.toUpperCase() : result;
};
export function numberedPinyin(text) {
  return aliases(text.trim().normalize('NFC')).replace(/([a-züê]+)([0-5])/giu,(all, word, number, at, source) => {
    const low = word.toLowerCase(), n = +number;
    let i = ['a','e','ou'].map(v => low.indexOf(v)).find(i => i >= 0);
    if (i === undefined) i = [...low].findLastIndex(v => v in tones);
    if (i < 0) return all;
    return (n === 0 || n === 5 ? word : word.slice(0,i) + markVowel(word[i],n) + word.slice(i+1)) +
      (/\p{L}/u.test(source[at+all.length] ?? '') ? ' ' : '');
  });
}
export const pinyinKey = text => hanKey(numberedPinyin(text)).replace(/['’]/gu,'');
export const meanings = text => text.split(';').map(s=>s.trim()).filter(Boolean);
export function typedPinyin(text, selection) {
  let end = selection;
  for (const match of [...text.matchAll(/([aeiouüāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ])([1-4])/giu)].reverse()) {
    text = text.slice(0,match.index) + markVowel(match[1],+match[2]) + text.slice(match.index+2);
    if (match.index + 1 < selection) end--;
  }
  return { text, selection: end };
}
const finals = {
  '':'a ai an ang ao e ei en eng er o ou ê m n ng',
  b:'a ai an ang ao ei en eng i ian iao ie in ing o u',
  p:'a ai an ang ao ei en eng i ian iao ie in ing o ou u',
  m:'a ai an ang ao e ei en eng i ian iao ie in ing iu o ou u',
  f:'a an ang ei en eng o ou u',
  d:'a ai an ang ao e ei eng i ia ian iao ie ing iu ong ou u uan ui un uo',
  t:'a ai an ang ao e eng i ian iao ie ing ong ou u uan ui un uo',
  n:'a ai an ang ao e ei en eng i ian iang iao ie in ing iu ong ou u uan un uo ü üe',
  l:'a ai an ang ao e ei eng i ia ian iang iao ie in ing iu o ong ou u uan un uo ü üe',
  g:'a ai an ang ao e ei en eng ong ou u ua uai uan uang ui un uo',
  k:'a ai an ang ao e ei en eng ong ou u ua uai uan uang ui un uo',
  h:'a ai an ang ao e ei en eng m ng ong ou u ua uai uan uang ui un uo',
  j:'i ia ian iang iao ie in ing iong iu u uan ue un',
  q:'i ia ian iang iao ie in ing iong iu u uan ue un',
  x:'i ia ian iang iao ie in ing iong iu u uan ue un',
  zh:'a ai an ang ao e ei en eng i ong ou u ua uai uan uang ui un uo',
  ch:'a ai an ang ao e ei en eng i ong ou u ua uai uan uang ui un uo',
  sh:'a ai an ang ao e ei en eng i ou u ua uai uan uang ui un uo',
  r:'an ang ao e en eng i ong ou u ua uan ui un uo',
  z:'a ai an ang ao e ei en eng i ong ou u uan ui un uo',
  c:'a ai an ang ao e en eng i ong ou u uan ui un uo',
  s:'a ai an ang ao e en eng i ong ou u uan ui un uo',
  y:'a an ang ao e i in ing o ong ou u uan ue un',
  w:'a ai an ang ei en eng o u',
};
const syllables = new Set(Object.entries(finals).flatMap(([k,v])=>v.split(' ').map(end=>k+end)));
const valid = text => {
  const base = stripTones(text);
  return ([...text.normalize('NFD')].filter(c=>marks.includes(c)).length <= 1) &&
    (syllables.has(base) || base.endsWith('r') && syllables.has(base.slice(0,-1)));
};
function boundaries(chunk, recognize=valid) {
  const n=chunk.length, bad=n+1;
  const edges=Array.from({length:n},(_,i)=>Array.from({length:Math.min(8,n-i)},(_,k)=>i+k+1)
    .filter(j=>recognize(chunk.slice(i,j))));
  const left=Array(n+1).fill(bad), right=Array(n+1).fill(bad);
  left[0]=right[n]=0;
  edges.forEach((list,i)=>list.forEach(j=>{left[j]=Math.min(left[j],left[i]+1);}));
  if(left[n]===bad)return [];
  for(let i=n-1;i>=0;i--)for(const j of edges[i])right[i]=Math.min(right[i],right[j]+1);
  const crossed=new Set();
  edges.forEach((list,i)=>list.filter(j=>left[i]+1+right[j]===left[n]).forEach(j=>{
    for(let k=i+1;k<j;k++)crossed.add(k);
  }));
  return Array.from({length:n-1},(_,i)=>i+1).filter(i=>!crossed.has(i));
}
const separators = /[\s\p{Z}'’]+/gu;
export function matchesPinyin(answer, reading) {
  const typed = answer.normalize('NFC').trim().toLowerCase();
  if (!typed || /^['’]|['’]$/u.test(typed)) return false;
  const stored=reading.normalize('NFC').trim().toLowerCase().split(separators).filter(Boolean);
  const parts=typed.split(separators);
  if(parts.join('')!==stored.join(''))return false;
  if(parts.length===1)return true;
  let offset=0;
  const allowed=new Set();
  for(const chunk of stored){
    boundaries(chunk).forEach(i=>allowed.add(offset+i));
    offset+=chunk.length;
    allowed.add(offset);
  }
  offset=0;
  return parts.slice(0,-1).every(part=>allowed.has(offset+=part.length));
}
export function matchesTranslation(answer, english) {
  return meanings(english).some(value=>value.normalize('NFC').trim().toLowerCase()===answer.normalize('NFC').trim().toLowerCase());
}
function toneOf(text,number) {
  const normalized=aliases(text.toLowerCase()), accents=[...normalized.normalize('NFD')].filter(c=>marks.includes(c));
  if(!valid(normalized)||accents.length>1||number!==undefined&&accents.length)return null;
  if(number===undefined&&!accents.length&&/\p{Lu}/u.test(text)&&!/\p{Ll}/u.test(text))return null;
  return number!==undefined?(number===0?5:number):accents.length?marks.indexOf(accents[0])+1:5;
}
export function pinyinSpans(text) {
  return [...text.matchAll(/(?:[\p{L}\p{M}\p{N}]|(?<=[uU]):)+/gu)].flatMap(({0:chunk,index:start})=>{
    if(/\d/u.test(chunk)){
      const parts=[...chunk.matchAll(/[\p{L}\p{M}:]+[0-5]/gu)];
      return parts.map(m=>m[0]).join('')===chunk?parts.flatMap(m=>{
        const tone=toneOf(m[0].slice(0,-1),+m[0].at(-1));
        return tone===null?[]:[{start:start+m.index,end:start+m.index+m[0].length,tone}];
      }):[];
    }
    const tone=toneOf(chunk);
    if(tone!==null)return [{start,end:start+chunk.length,tone}];
    if(chunk.length>64||stripTones(chunk)===chunk)return [];
    const cuts=[0,...boundaries(chunk,s=>toneOf(s)!==null),chunk.length];
    const parts=cuts.slice(1).map((end,i)=>({start:start+cuts[i],end:start+end,tone:toneOf(chunk.slice(cuts[i],end))}));
    return parts.every(p=>p.tone!==null)?parts:[];
  });
}
export function hanziSpans(hanzi,pinyin,preferred) {
  const chars=[...hanzi];
  if(!chars.length||chars.some(c=>!/\p{Script=Han}/u.test(c)))return [];
  const variants=pinyin.split('/'), chosen=preferred&&variants.find(v=>pinyinKey(v)===preferred);
  const all=(chosen?[chosen]:variants).map(v=>{
    const spans=pinyinSpans(v);
    let at=0;
    for(const s of spans){
      if(!/^[\s\p{Z}'’]*$/u.test(v.slice(at,s.start)))return [];
      at=s.end;
    }
    return /^[\s\p{Z}'’]*$/u.test(v.slice(at))?spans.map(s=>s.tone):[];
  });
  if(all.some(v=>v.length!==chars.length))return [];
  let start=0;
  return chars.flatMap((c,i)=>{
    const tone=all[0][i], span={start,end:start+c.length,tone};
    start+=c.length;
    return all.every(v=>v[i]===tone)?[span]:[];
  });
}
export function makeSession(group,ids,random=Math.random) {
  const queue=[...ids];
  for(let i=queue.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[queue[i],queue[j]]=[queue[j],queue[i]];}
  return {id:crypto.randomUUID(),group,queue,originalQueue:[...queue],position:0,outcomes:{},draft:'',answer:''};
}
export const current = s => s?.queue[s.position];
export const result = s => s?.outcomes[current(s)] ?? '';
export function grade(s,word,skip=false) {
  if(!s||current(s)!==word.id||result(s)||!skip&&!s.draft.trim())return s;
  const status=skip?'skipped':word.readings.some(r=>matchesPinyin(s.draft,r.pinyin))?'correct':'incorrect';
  return {...s,answer:skip?'':s.draft,draft:'',outcomes:{...s.outcomes,[word.id]:status}};
}
export function next(s) {return result(s)?{...s,position:s.position+1,answer:'',draft:''}:s;}
export function retain(s,ids) {
  if(!s)return s;
  const queue=s.queue.filter(id=>ids.has(id)), keep=ids.has(current(s));
  const retained=new Set(queue.map(String));
  return {...s,queue,position:s.queue.slice(0,s.position).filter(id=>ids.has(id)).length,
    outcomes:Object.fromEntries(Object.entries(s.outcomes).filter(([id])=>retained.has(id))),
    answer:keep?s.answer:'',draft:keep?s.draft:''};
}
export function parseCSV(raw) {
  const rows=[]; let fields=[],field='',mode='start',ok=true;
  const finish=()=>{rows.push({fields:[...fields,field],ok:ok&&mode!=='quote'});fields=[];field='';mode='start';ok=true;};
  const text=raw.replace(/^\uFEFF/u,'');
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(mode==='quote'){if(c==='"')mode='closed';else field+=c;continue;}
    if(c===','){fields.push(field);field='';mode='start';continue;}
    if(c==='\r'||c==='\n'){if(c==='\r'&&text[i+1]==='\n')i++;finish();continue;}
    if(c==='"'){
      if(mode==='start')mode='quote';
      else if(mode==='closed'){field+='"';mode='quote';}
      else ok=false;
      continue;
    }
    if(mode==='closed'||mode==='after'){if(/\s/u.test(c)){mode='after';continue;}ok=false;}
    if(mode==='start'&&/\s/u.test(c))continue;
    mode='text';field+=c;
  }
  if(fields.length||field||mode!=='start')finish();
  const header=rows.shift();
  if(!header?.ok||header.fields.map(s=>s.trim()).join('|')!=='Chinese|Pinyin|English')throw Error('CSV must start with Chinese,Pinyin,English.');
  let invalid=0;
  const entries=[];
  for(const row of rows){
    if(row.ok&&row.fields.length===1&&!row.fields[0])continue;
    const [chinese,pinyin,english]=row.fields.map(s=>s.trim());
    if(!row.ok||row.fields.length!==3||!hanKey(chinese)||!pinyinKey(pinyin)||!meanings(english).length)invalid++;
    else entries.push({chinese,pinyin:numberedPinyin(pinyin),definitions:meanings(english)});
  }
  return {entries,invalid};
}
export function exportCSV(words) {
  const cell=s=>'"'+s.replaceAll('"','""')+'"';
  return 'Chinese,Pinyin,English\r\n'+words.flatMap(w=>w.readings.map(r=>[w.chinese,r.pinyin,r.definitions.join('; ')].map(cell).join(','))).join('\r\n');
}
