const prefix='hanzi-'+self.registration.scope+'-';
const cacheName=prefix+RELEASE.version;
const key=path=>new URL(path,self.registration.scope).href;
const complete=key('__offline_ready__');
const total=RELEASE.resources.reduce((sum,r)=>sum+r.bytes,0);
const messages=async data=>{
  for(const client of await self.clients.matchAll({includeUncontrolled:true}))client.postMessage({...data,version:RELEASE.version,total});
};
async function valid(response,resource){
  if(!response?.ok)return false;
  const bytes=await response.clone().arrayBuffer();
  if(bytes.byteLength!==resource.bytes)return false;
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  return [...new Uint8Array(hash)].map(b=>b.toString(16).padStart(2,'0')).join('')===resource.sha;
}
async function fetchResource(url){
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),20000);
  try{return await fetch(url,{cache:'no-store',signal:controller.signal});}
  finally{clearTimeout(timeout);}
}
let preparing;
function prepare(){
  if(preparing)return preparing;
  preparing=(async()=>{
    const cache=await caches.open(cacheName);
    const old=(await caches.keys()).filter(name=>name.startsWith(prefix)&&name!==cacheName);
    let loaded=0; const failed=[];
    for(const resource of RELEASE.resources){
      const url=key(resource.path);
      try{
        let file=await cache.match(url);
        if(!await valid(file,resource)){
          file=undefined;
          for(const name of old){
            const candidate=await (await caches.open(name)).match(url);
            if(await valid(candidate,resource)){file=candidate;break;}
          }
          file??=await fetchResource(url);
          if(!await valid(file,resource))throw Error('Integrity check failed');
          await cache.put(url,file);
        }
        loaded+=resource.bytes;
      }catch{failed.push(resource.path);}
      await messages({type:'progress',loaded,stage:resource.stage,failed});
    }
    if(failed.length){
      await cache.delete(complete);
      await messages({type:'not-ready',loaded,failed});
      throw Error('Some offline resources could not be saved.');
    }
    await cache.put(complete,new Response(RELEASE.version));
    await messages({type:'ready',loaded});
  })().finally(()=>{preparing=undefined;});
  return preparing;
}
self.addEventListener('install',event=>event.waitUntil(prepare()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  await self.clients.claim();
  if(await (await caches.open(cacheName)).match(complete)){
    for(const name of await caches.keys())if(name.startsWith(prefix)&&name!==cacheName)await caches.delete(name);
  }
  await messages({type:'ready',loaded:total});
})()));
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET'||!event.request.url.startsWith(self.registration.scope))return;
  const path=event.request.mode==='navigate'?key('index.html'):event.request.url;
  if(path===key('sw.js'))return;
  event.respondWith((async()=>{
    const cache=await caches.open(cacheName);
    return await cache.match(path)??await fetch(event.request);
  })());
});
self.addEventListener('message',event=>{
  const port=event.ports[0];
  if(event.data==='ACTIVATE'){self.skipWaiting();return;}
  if(event.data==='REPAIR'){event.waitUntil(prepare().then(()=>port?.postMessage({ok:true}),()=>port?.postMessage({ok:false})));return;}
  if(event.data==='VERIFY'||event.data==='STATUS'){
    event.waitUntil((async()=>{
      const cache=await caches.open(cacheName);
      let loaded=0;const failed=[];
      for(const resource of RELEASE.resources){
        const response=await cache.match(key(resource.path));
        if(response&&(event.data==='STATUS'||await valid(response,resource)))loaded+=resource.bytes;
        else failed.push(resource.path);
      }
      const ready=!failed.length&&Boolean(await cache.match(complete));
      port?.postMessage({type:ready?'ready':'not-ready',version:RELEASE.version,total,loaded,failed,ready});
    })().catch(error=>port?.postMessage({error:error.message})));
  }
});
