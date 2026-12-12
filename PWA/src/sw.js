const prefix='hanzi-'+self.registration.scope+'-';
const cacheName=prefix+'hybrid-'+RELEASE.version;
const key=path=>new URL(path,self.registration.scope).href;
const total=RELEASE.resources.reduce((sum,r)=>sum+r.bytes,0);
const resources=new Map(RELEASE.resources.map(resource=>[key(resource.path),resource]));
const legacyPaths=new Set(['data/lexicon/index.sqlite','data/stroke-order/characters.hanzi']);
const inFlight=new Map();
const failures=new Set();
let downloaded=0, networkTime=0, hashTime=0, cacheTime=0, requests=0;
let job, state='idle';

const measured=async(action,record)=>{
  const start=performance.now();
  try{return await action();}finally{record(performance.now()-start);}
};
const oldCaches=async()=> (await caches.keys()).filter(name=>name.startsWith(prefix)&&name!==cacheName).reverse();
async function valid(response,resource){
  if(!response?.ok)return false;
  return measured(async()=>{
    const bytes=await response.clone().arrayBuffer();
    if(bytes.byteLength!==resource.bytes)return false;
    const hash=await crypto.subtle.digest('SHA-256',bytes);
    return [...new Uint8Array(hash)].map(b=>b.toString(16).padStart(2,'0')).join('')===resource.sha;
  },duration=>hashTime+=duration);
}
async function fromNetwork(url,background){
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),15000);
  requests++;
  try{return await measured(async()=>{
    const response=await fetch(url,{cache:'no-store',signal:controller.signal,priority:background?'low':'high'});
    if(!response.ok)throw Error('Host returned '+response.status);
    const bytes=await response.arrayBuffer();
    downloaded+=bytes.byteLength;
    return new Response(bytes,{headers:{'Content-Type':response.headers.get('Content-Type')??'application/octet-stream'}});
  },duration=>networkTime+=duration);}
  finally{clearTimeout(timeout);}
}
function ensure(resource,background=false){
  const url=key(resource.path);
  if(!inFlight.has(url)){
    const task=(async()=>{
      const cache=await caches.open(cacheName);
      const cached=await cache.match(url);
      if(cached){failures.delete(resource.path);return cached;}
      let file;
      for(const name of await oldCaches()){
        const candidate=await caches.match(url,{cacheName:name});
        if(await valid(candidate,resource)){file=candidate;break;}
      }
      if(!file){
        file=await fromNetwork(url,background);
        if(!await valid(file,resource))throw Error('Integrity check failed');
      }
      await measured(()=>cache.put(url,file.clone()),duration=>cacheTime+=duration);
      failures.delete(resource.path);
      return file;
    })().catch(error=>{failures.add(resource.path);throw error;}).finally(()=>inFlight.delete(url));
    inFlight.set(url,task);
  }
  return inFlight.get(url).then(file=>file.clone());
}
async function status(verify=false){
  const cache=await caches.open(cacheName);
  const saved=new Set((await cache.keys()).map(request=>request.url));
  let loaded=0;const items=[];
  for(const [url,resource] of resources){
    let present=saved.has(url);
    if(present&&verify&&!await valid(await cache.match(url),resource)){
      await cache.delete(url);failures.add(resource.path);present=false;
    }
    if(present)loaded+=resource.bytes;
    items.push({path:resource.path,stage:resource.stage,status:present?'Saved':inFlight.has(url)?'Downloading':failures.has(resource.path)?'Failed':'Not downloaded'});
  }
  let previousReady=false;
  if(loaded<total){
    if(await cache.match(key('__offline_ready__')))await cache.delete(key('__offline_ready__'));
    for(const name of await oldCaches()){
      if(await caches.match(key('__offline_ready__'),{cacheName:name})){previousReady=true;break;}
    }
  }else if(!await cache.match(key('__offline_ready__'))){
    await cache.put(key('__offline_ready__'),new Response(RELEASE.version));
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
    const cache=await caches.open(cacheName);
    const saved=new Set((await cache.keys()).map(request=>request.url));
    const remaining=RELEASE.resources.filter(resource=>!saved.has(key(resource.path)));
    let position=0, consecutiveFailures=0;
    async function consume(){
      while(state==='downloading'&&position<remaining.length){
        const resource=remaining[position++];
        try{await ensure(resource,true);consecutiveFailures=0;}
        catch{if(++consecutiveFailures>=4&&state==='downloading')state='paused';}
      }
    }
    await Promise.all([consume(),consume(),consume()]);
    if(state==='downloading')state='idle';
    const result=await status();
    if(result.ready){
      for(const name of await oldCaches())await caches.delete(name);
    }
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
  const resource=resources.get(request.mode==='navigate'?key('index.html'):request.url);
  if(resource)event.respondWith(ensure(resource).catch(()=>new Response('Resource unavailable',{status:503})));
});
self.addEventListener('message',event=>{
  const port=event.ports[0];
  const reply=promise=>event.waitUntil(promise.then(info=>port?.postMessage(info),error=>port?.postMessage({error:error.message})));
  switch(event.data){
    case 'ACTIVATE':event.waitUntil(self.skipWaiting());break;
    case 'DOWNLOAD':{
      const work=job&&state!=='downloading'?job.then(()=>download()):download();
      if(work)event.waitUntil(work.catch(()=>{state='idle';}));
      reply(status());break;
    }
    case 'PAUSE':if(job)state='paused';reply(status());break;
    case 'CANCEL':if(job)state='idle';reply(status());break;
    case 'VERIFY':reply(status(true));break;
    case 'STATUS':reply(status());break;
  }
});

