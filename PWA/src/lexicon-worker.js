const dictionaries=new Map();
let engine,logic;
const unavailable=()=>Error('Dictionary data is unavailable. Try again when the host is reachable.');
async function digestResource(path,consume){
  const response=await fetch(path);
  if(!response.ok)throw unavailable();
  try{return await consume(new Response(response.body.pipeThrough(new DecompressionStream('gzip'))));}
  catch(error){
    self.postMessage({decodeFailure:{path,error:error.message}});
    throw Error('Couldn’t decode Dictionary data. Check offline resources, then retry.');
  }
}
async function legacyIndex(){
  const response=await fetch('./__legacy__/data/lexicon/index.sqlite').catch(()=>null);
  return response?.ok?response:null;
}
function db(group){
  const key=group||'all';
  if(dictionaries.has(key))return dictionaries.get(key);
  if(!engine){
    if(!self.initSqlJs)importScripts('./vendor/sql-wasm.js');
    engine=Promise.all([self.initSqlJs({locateFile:name=>'./vendor/'+name}),import('./logic.mjs')])
      .then(([sql,rules])=>{logic=rules;return sql;}).catch(error=>{engine=undefined;throw error;});
  }
  const task=(async()=>{
    const sql=await engine;
    if(group){
      try{
        return await digestResource('./data/lexicon/groups/'+encodeURIComponent(group)+'.sqlite.gz',
          async file=>new sql.Database(new Uint8Array(await file.arrayBuffer())));
      }catch(error){
        const legacy=await legacyIndex();
        if(!legacy)throw error;
        return new sql.Database(new Uint8Array(await legacy.arrayBuffer()));
      }
    }
    const legacy=await legacyIndex();
    if(legacy)return new sql.Database(new Uint8Array(await legacy.arrayBuffer()));
    return digestResource('./data/lexicon/index.sqlite.gz',async file=>new sql.Database(new Uint8Array(await file.arrayBuffer())));
  })().catch(error=>{dictionaries.delete(key);throw error;});
  dictionaries.set(key,task);
  return task;
}
function rows(database, sql, args=[]) {
  const stmt=database.prepare(sql,args);
  try {
    const result=[];
    while(stmt.step())result.push(stmt.getAsObject());
    return result;
  } finally { stmt.free(); }
}
const glob=text=>text.replace(/[\[*?]/gu,c=>'['+c+']');
const clean=text=>text.toLowerCase().replace(/u:|v/gu,'ü').replace(/[\s\p{Z}'’]+/gu,'');
function browse(database,group,text){
  if(!text)return group?
    rows(database,'SELECT word_id AS id FROM membership WHERE group_id=? ORDER BY position',[group]).map(r=>r.id):
    Array.from({length:121792},(_,i)=>i+1);
  const english=text.toLowerCase(), letters=logic.stripTones(clean(text));
  const nfd=clean(text).normalize('NFD'), marked=/[\u0304\u0301\u030c\u0300]/u.test(nfd);
  const variants={...logic.tones,m:'ḿ',n:'ńňǹ',ê:'ếề'};
  const pattern=marked?[...nfd.matchAll(/\P{M}\p{M}*/gu)].map(([cluster])=>{
    const base=logic.stripTones(cluster);
    return /[\u0304\u0301\u030c\u0300]/u.test(cluster)?glob(cluster.normalize('NFC')):
      variants[base]?'['+base+variants[base]+']':glob(base);
  }).join(''):glob(letters);
  const columns=[['han',glob(text)],['english',glob(english)]];
  if(letters)columns.push([marked?'marked':'plain',pattern]);
  const rankingArgs=[];
  const rank=[['\x1f','\x1f'],['\x1f',''],['','']].map(([l,r],i)=>{
    const fields=columns.map(([key,p])=>{rankingArgs.push('*'+l+p+r+'*');return key+' GLOB ?';});
    return 'WHEN '+fields.join(' OR ')+' THEN '+(3-i);
  }).join(' ');
  const source=group?'membership JOIN search ON search.id=membership.word_id AND membership.group_id=?':'search';
  const baseArgs=group?[...rankingArgs,group]:rankingArgs;
  const order=group?'membership.position':'search.id';
  const query=(where,args)=>rows(database,'SELECT search.id AS id,CASE '+rank+' ELSE 0 END AS relevance FROM '+source+
    ' WHERE '+where+' ORDER BY relevance DESC,'+order,[...baseArgs,...args]).filter(x=>x.relevance).map(x=>x.id);
  return query('(instr(search.han, ?) > 0 OR instr(search.english, ?) > 0'+(letters?' OR instr(search.plain, ?) > 0':'')+')',
    letters?[text,english,letters]:[text,english]);
}
const ids=new Map(), detailShards=new Map();
async function details(id){
  const number=Math.floor((id-1)/1024);
  if(!detailShards.has(number)){
    const data=await digestResource('./data/lexicon/details/'+number+'.json.gz',file=>file.json());
    detailShards.set(number,data);
    if(detailShards.size>4)detailShards.delete(detailShards.keys().next().value);
  }
  return detailShards.get(number)[(id-1)%1024];
}
self.onmessage=async({data:{request, method,args}})=>{
  try {
    let value;
    if(method==='search'){
      const [group,text]=args;
      const matched=browse(await db(group),group,text.trim().normalize('NFC'));
      ids.set(request,{matched,group});if(ids.size>8)ids.delete(ids.keys().next().value);
      value={handle:request,total:matched.length};
    }else if(method==='page'){
      const [handle,offset,limit]=args;
      const match=ids.get(handle);
      const list=match?.matched.slice(offset,offset+limit)??[];
      const lookup=list.length?rows(await db(match.group),'SELECT id,key,chinese,pinyin,english FROM word WHERE id IN ('+list.map(()=>'?').join(',')+')',list):[];
      const byId=new Map(lookup.map(row=>[row.id,row]));
      value=list.map(id=>byId.get(id)).filter(Boolean);
    }else if(method==='entry'){
      const [id,group]=args;
      const row=rows(await db(group),typeof id==='number'?'SELECT id,key,chinese FROM word WHERE id=?':'SELECT id,key,chinese FROM word WHERE key=?',[id])[0];
      if(row){
        const payload=await details(row.id);
        value={...payload,id:row.id,key:row.key,chinese:row.chinese,source:'dictionary',
          readings:payload.readings.map(reading=>({...reading,definitions:reading.definitions.map(d=>d.display),links:reading.definitions}))};
      }
    }else if(method==='keys'){
      const [keys]=args;
      const matches=keys.length?rows(await db(null),'SELECT key,id FROM word WHERE key IN ('+keys.map(()=>'?').join(',')+')',keys):[];
      value=matches.map(row=>[row.key,row.id]);
    }else if(method==='queue'){
      value=browse(await db(args[0]),args[0],'');
    }else throw Error('Unknown dictionary request');
    self.postMessage({request,value});
  }catch(error){self.postMessage({request,error:error.message});}
};


