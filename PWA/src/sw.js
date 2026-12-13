importScripts('./resource-transfer.js');
const prefix='hanzi-'+self.registration.scope+'-';
const cacheName=prefix+'hybrid-'+RELEASE.version;
const key=path=>new URL(path,self.registration.scope).href;
const total=RELEASE.resources.reduce((sum,r)=>sum+r.bytes,0);
const resources=new Map(RELEASE.resources.map(resource=>[key(resource.path),resource]));
const legacyPaths=new Set(['data/lexicon/index.sqlite','data/stroke-order/characters.hanzi']);
const inFlight=new Map();
const failures=new Set();
const diagnostics=[];
function record(item){
  diagnostics.push(item);
  if(diagnostics.length>150)diagnostics.shift();
}
let downloaded=0, networkTime=0, hashTime=0, cacheTime=0, requests=0;
let job, verification, checkingPath, state='idle';

const measured=async(action,record)=>{
  const start=performance.now();
  try{return await action();}finally{record(performance.now()-start);}
};
async function oldCaches(){
  // Cache Storage lists caches in creation order. A newer staging cache belongs to a waiting worker.
  const versions=(await caches.keys()).filter(name=>name.startsWith(prefix));
  const current=versions.indexOf(cacheName);
  return current<0?[]:versions.slice(0,current).reverse();
}
async function valid(response,resource){
  if(!response?.ok)return false;
  return measured(async()=>{
    const bytes=await response.clone().arrayBuffer();
    if(bytes.byteLength!==resource.bytes)return false;
    const hash=await crypto.subtle.digest('SHA-256',bytes);
    return [...new Uint8Array(hash)].map(b=>b.toString(16).padStart(2,'0')).join('')===resource.sha;
  },duration=>hashTime+=duration);
}
function ensure(resource,background=false){
  const url=key(resource.path);
  const existing=inFlight.get(url);
  if(existing){
    if(!background)existing.foreground=true;
    return existing.task.then(file=>file.clone());
  }
  const transfer={foreground:!background,controller:new AbortController(),received:0};
  transfer.task=(async()=>{
    let cache,file,details;
    const cacheDetails={url,type:resource.stage,expectedBytes:resource.bytes,attempt:0,stage:'cache'};
    try{
      cache=await caches.open(cacheName);
      const cached=await cache.match(url);
      if(cached){failures.delete(resource.path);return cached;}
      for(const name of await oldCaches()){
        const candidate=await caches.match(url,{cacheName:name});
        if(await valid(candidate,resource)){
          file=candidate;
          details={...cacheDetails,receivedBytes:resource.bytes,integrity:'passed',cache:'found in older cache'};
          break;
        }
      }
    }catch(error){record({...cacheDetails,error:error.message,cache:'read failed'});}
    if(!file){
      const onFailure=attempt=>{
        record(attempt);requests++;networkTime+=attempt.durationMs;transfer.received=0;
      };
      ({file,details}=await transferTrainerResource(resource,url,{signal:transfer.controller.signal,
        background:!transfer.foreground,record:onFailure,progress:bytes=>{downloaded+=bytes;transfer.received+=bytes;}}));
      requests++;networkTime+=details.durationMs;hashTime+=details.hashMs??0;
    }
    try{
      if(!cache)throw Error('Cache Storage is unavailable');
      await measured(()=>cache.put(url,file.clone()),duration=>cacheTime+=duration);
      details.cache='saved';details.stage='complete';
      failures.delete(resource.path);
    }catch(error){
      details.cache='write failed';details.stage='cache';details.error=error.message;
      failures.add(resource.path);
    }
    record(details);
    return file;
  })().catch(error=>{if(!error.cancelled)failures.add(resource.path);throw error;}).finally(()=>inFlight.delete(url));
  inFlight.set(url,transfer);
  return transfer.task.then(file=>file.clone());
}
let reconciliation;
function reconcile(){
  if(!reconciliation){
    reconciliation=(async()=>{
      const cache=await caches.open(cacheName);
      const marker=key('__offline_reconciled__');
      if(await cache.match(marker))return;
      const previous=await oldCaches();
      if(previous.length){
        const saved=new Set((await cache.keys()).map(request=>request.url));
        for(const [url,resource] of resources){
          if(saved.has(url))continue;
          for(const name of previous){
            const candidate=await caches.match(url,{cacheName:name});
            if(!await valid(candidate,resource))continue;
            if(!inFlight.has(url)&&!await cache.match(url))await cache.put(url,candidate);
            break;
          }
        }
      }
      await cache.put(marker,new Response('checked'));
    })().catch(error=>{reconciliation=undefined;throw error;});
  }
  return reconciliation;
}
function resourceGroup(path){
  if(path.startsWith('data/lexicon/')||path.startsWith('vendor/'))return 'dictionary';
  if(path.startsWith('data/stroke-order/')||path.startsWith('data/character-breakdown/'))return 'characters';
  return 'application';
}
function verifyOffline(){
  verification??=status(true).finally(()=>{verification=undefined;checkingPath=undefined;});
  return verification;
}
async function status(verify=false){
  await reconcile();
  const cache=await caches.open(cacheName);
  const saved=new Set((await cache.keys()).map(request=>request.url));
  let loaded=0;const items=[];
  for(const [url,resource] of resources){
    let present=saved.has(url);
    if(present&&verify){
      checkingPath=url;
      if(!await valid(await cache.match(url),resource)){
        await cache.delete(url);failures.add(resource.path);present=false;
      }
    }
    if(present)loaded+=resource.bytes;
    const transfer=inFlight.get(url);
    items.push({path:resource.path,stage:resource.stage,group:resourceGroup(resource.path),bytes:resource.bytes,
      received:present?resource.bytes:Math.min(resource.bytes,transfer?.received??0),
      status:!verify&&checkingPath===url?'Verifying':present?'Saved':transfer?
        (transfer.received>=resource.bytes?'Verifying':'Downloading'):failures.has(resource.path)?'Failed':'Not downloaded'});
  }
  let previousReady=false;
  if(loaded<total){
    if(await cache.match(key('__offline_ready__')))await cache.delete(key('__offline_ready__'));
    for(const name of await oldCaches()){
      if(await caches.match(key('__offline_ready__'),{cacheName:name})){previousReady=true;break;}
    }
  }else if(!await cache.match(key('__offline_ready__'))){
    await cache.put(key('__offline_ready__'),new Response(RELEASE.version));
    for(const name of await oldCaches())await caches.delete(name);
  }
  return {type:'offline-status',version:RELEASE.version,ready:loaded===total,previousReady,state,loaded,total,items,
    downloaded,requests,networkTime,hashTime,cacheTime};
}
async function notify(){
  const info=await status();
  for(const client of await self.clients.matchAll())client.postMessage(info);
}
function download(){
  if(job||state==='downloading')return;
  state='downloading';
  job=(async()=>{
    const snapshot=await verifyOffline();
    const groups=['application','dictionary','characters'];
    const remaining=snapshot.items.filter(item=>item.status!=='Saved')
      .sort((a,b)=>groups.indexOf(a.group)-groups.indexOf(b.group)).map(item=>resources.get(key(item.path)));
    let position=0, consecutiveFailures=0, limit=2;
    async function consume(lane){
      while(state==='downloading'&&lane<limit&&position<remaining.length){
        const resource=remaining[position++];
        try{await ensure(resource,true);consecutiveFailures=0;}
        catch(error){
          if(error.retryable){limit=1;if(++consecutiveFailures>=3&&state==='downloading')state='paused';}
        }
      }
    }
    await Promise.all([consume(0),consume(1)]);
    if(state==='downloading')state='idle';
    await notify();
  })().finally(()=>{job=undefined;});
  return job;
}
self.addEventListener('install',event=>event.waitUntil(Promise.all(RELEASE.resources.filter(resource=>resource.shell).map(resource=>ensure(resource)))));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
  const {request}=event;
  const scope=self.registration.scope;
  if(request.method!=='GET'||!request.url.startsWith(scope))return;
  const url=new URL(request.url);
  if(url.searchParams.has('direct-resource'))return;
  if(request.url.startsWith(key('__legacy__/'))){
    const path=request.url.slice(key('__legacy__/').length);
    if(!legacyPaths.has(path))return;
    event.respondWith((async()=>{
      for(const name of await oldCaches()){
        const response=await caches.match(key(path),{cacheName:name});
        if(response)return response;
      }
      return new Response('Unavailable',{status:404});
    })());
    return;
  }
  const resource=resources.get(url.pathname===new URL(scope).pathname?key('index.html'):url.origin+url.pathname);
  if(resource)event.respondWith(ensure(resource).catch(error=>new Response(error.message,{status:503})));

});
self.addEventListener('message',event=>{
  const port=event.ports[0];
  const reply=promise=>event.waitUntil(promise.then(info=>port?.postMessage(info),error=>port?.postMessage({error:error.message})));
  if(event.data?.type==='decode-error'){
    const resource=resources.get(key(event.data.path));
    if(resource)record({url:key(resource.path),type:resource.stage,expectedBytes:resource.bytes,
      stage:'decompression or format',error:String(event.data.error).slice(0,200),cache:'unchanged'});
    return;
  }
  switch(event.data){
    case 'ACTIVATE':event.waitUntil(self.skipWaiting());break;
    case 'DOWNLOAD':{
      const work=job&&state!=='downloading'?job.then(()=>download()):download();
      if(work)event.waitUntil(work.catch(()=>{state='idle';}));
      reply(status());break;
    }
    case 'PAUSE':if(job)state='paused';reply(status());break;
    case 'CANCEL':
      if(job){
        state='idle';
        for(const transfer of inFlight.values())if(!transfer.foreground)transfer.controller.abort();
      }
      reply(status());break;
    case 'DIAGNOSTICS':reply(status().catch(error=>({cacheError:error.message})).then(info=>({
      workerVersion:RELEASE.version,manifestVersion:RELEASE.version,scope:self.registration.scope,
      cache:{name:cacheName,state,verifiedBytes:info.loaded??null,ready:info.ready??false,error:info.cacheError??null},
      attempts:[...diagnostics],
    })));break;
    case 'VERIFY':reply(verifyOffline());break;
    case 'STATUS':reply(status());break;
  }
});

