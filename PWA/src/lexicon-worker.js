let database;
let logic;
const db = async () => {
  if (!database) {
    database = (async () => {
      importScripts('./vendor/sql-wasm.js');
      logic = await import('./logic.mjs');
      const [engine, file] = await Promise.all([
        self.initSqlJs({locateFile: name => './vendor/' + name}),
        fetch('./data/lexicon/index.sqlite'),
      ]);
      if (!file.ok) throw Error('The offline dictionary file is unavailable.');
      return new engine.Database(new Uint8Array(await file.arrayBuffer()));
    })().catch(error => { database = undefined; throw error; });
  }
  return database;
};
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
    const response=await fetch('./data/lexicon/details/'+number+'.json.gz');
    if(!response.ok)throw Error('Missing local dictionary details');
    const data=await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json();
    detailShards.set(number,data);
    if(detailShards.size>4)detailShards.delete(detailShards.keys().next().value);
  }
  return detailShards.get(number)[(id-1)%1024];
}
self.onmessage=async({data:{request, method,args}})=>{
  try {
    const dbx=await db();
    let value;
    if(method==='search'){
      const [group,text]=args;
      const matched=browse(dbx,group,text.trim().normalize('NFC'));
      ids.set(request,matched);if(ids.size>8)ids.delete(ids.keys().next().value);
      value={handle:request,total:matched.length};
    }else if(method==='page'){
      const [handle,offset,limit]=args;
      const list=ids.get(handle)?.slice(offset,offset+limit)??[];
      const lookup=list.length?rows(dbx,'SELECT id,key,chinese,pinyin,english FROM word WHERE id IN ('+list.map(()=>'?').join(',')+')',list):[];
      const byId=new Map(lookup.map(row=>[row.id,row]));
      value=list.map(id=>byId.get(id)).filter(Boolean);
    }else if(method==='entry'){
      const [id]=args;
      const row=rows(dbx,typeof id==='number'?'SELECT id,key,chinese FROM word WHERE id=?':'SELECT id,key,chinese FROM word WHERE key=?',[id])[0];
      if(row){
        const payload=await details(row.id);
        value={...payload,id:row.id,key:row.key,chinese:row.chinese,source:'dictionary',
          readings:payload.readings.map(reading=>({...reading,definitions:reading.definitions.map(d=>d.display),links:reading.definitions}))};
      }
    }else if(method==='keys'){
      const [keys]=args;
      const matches=keys.length?rows(dbx,'SELECT key,id FROM word WHERE key IN ('+keys.map(()=>'?').join(',')+')',keys):[];
      value=matches.map(row=>[row.key,row.id]);
    }else if(method==='queue'){
      value=browse(dbx,args[0],'');
    }else throw Error('Unknown dictionary request');
    self.postMessage({request,value});
  }catch(error){self.postMessage({request,error:error.message});}
};


