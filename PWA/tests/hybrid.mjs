import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,extname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE??'playwright');
const current=resolve(fileURLToPath(new URL('../dist',import.meta.url)));
const base='/hanzi-trainer/';
const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css',
  '.json':'application/json','.webmanifest':'application/manifest+json','.wasm':'application/wasm','.png':'image/png'};
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN});
const wait=async(test)=>{for(let n=0;n<100;n++){if(await test())return;await delay(60);}throw Error('Condition did not become true');};
async function setup(root,replay=false){
  const overrides=replay?await referenceResources():new Map();
  const traffic=[];
  const flags={blocked:false,failPath:'',lag:35,root};
  const server=createServer(async(req,res)=>{
    const start=performance.now();
    const path=new URL(req.url,'http://127.0.0.1').pathname.slice(base.length)||'index.html';
    const row={path,bytes:0,ms:0,status:0};
    traffic.push(row);
    await delay(flags.lag);
    const file=resolve(flags.root,path);
    if(flags.blocked||path===flags.failPath){row.status=503;res.writeHead(503);res.end();return;}
    const bytes=overrides.get(path)??(file.startsWith(flags.root+sep)?await readFile(file).catch(()=>null):null);
    row.status=bytes?200:404;row.bytes=bytes?.length??0;row.ms=performance.now()-start;
    res.writeHead(row.status,{'Content-Type':mime[extname(file)]??'application/octet-stream','Cache-Control':'no-cache'});
    res.end(bytes);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  return {url:'http://127.0.0.1:'+server.address().port+base,flags,traffic,close:()=>server.close()};
}
const context=()=>browser.newContext({viewport:{width:393,height:852},isMobile:true,hasTouch:true,acceptDownloads:true});
const metrics=list=>({requests:list.length,bytes:list.reduce((sum,row)=>sum+row.bytes,0),
  responseMs:Math.round(list.reduce((sum,row)=>sum+row.ms,0)),repeatRequests:list.length-new Set(list.map(row=>row.path)).size});
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const heading=(page,name)=>page.getByRole('heading',{name,exact:true});
const choose=async(page,category,group)=>{
  await page.getByRole('button',{name:new RegExp(category)}).click();
  await page.getByRole('radio',{name:new RegExp('^'+group+' ')}).click();
  await button(page,'Start Study').click();
  await page.getByRole('textbox',{name:'Pinyin'}).waitFor();
};
const status=page=>page.evaluate(()=>new Promise(resolve=>{
  const channel=new MessageChannel();
  channel.port1.onmessage=({data})=>resolve(data);
  navigator.serviceWorker.controller.postMessage('STATUS',[channel.port2]);
}));
async function benchmark(root,hybrid,replay=false){
  const host=await setup(root,replay);
  const tab=await context();
  try{
    const page=await tab.newPage();
    const start=performance.now();
    await page.goto(host.url);
    await heading(page,'Study').waitFor({timeout:180000});
    const usableMs=Math.round(performance.now()-start);
    await page.waitForFunction(()=>navigator.serviceWorker.controller);
    const firstUse=metrics(host.traffic.slice());
    if(hybrid){
      await button(page,'Open Settings').click();
      await button(page,'Download offline resources').click();
    }else await button(page,'Settings').click();
    await page.getByText('Ready for offline use',{exact:false}).waitFor({timeout:180000});
    const fullMs=Math.round(performance.now()-start);
    const details=await status(page);
    const idbMs=await page.evaluate(async()=>{
      const open=indexedDB.open('hanzi-test-timing',1);
      const db=await new Promise(resolve=>{
        open.onupgradeneeded=()=>open.result.createObjectStore('samples');
        open.onsuccess=()=>resolve(open.result);
      });
      const start=performance.now();
      await new Promise(resolve=>{
        const tx=db.transaction('samples','readwrite');
        tx.objectStore('samples').put({words:[{chinese:'你好',readings:[{pinyin:'nǐ hǎo',definitions:['hello']}]}],draft:'nǐ'},'data');
        tx.oncomplete=resolve;
      });
      db.close();
      return performance.now()-start;
    });
    const full=metrics(host.traffic);
    await page.addScriptTag({url:new URL('vendor/sql-wasm.js',host.url).href});
    const processing=await page.evaluate(async compressed=>{
      const engine=await window.initSqlJs({locateFile:name=>'./vendor/'+name});
      const file=await fetch('./data/lexicon/index.sqlite'+(compressed?'.gz':''));
      const read=file.body;
      const start=performance.now();
      const bytes=await new Response(compressed?read.pipeThrough(new DecompressionStream('gzip')):read).arrayBuffer();
      const decodeMs=performance.now()-start;
      const beforeOpen=performance.now();
      const db=new engine.Database(new Uint8Array(bytes));
      const openMs=performance.now()-beforeOpen;
      const beforeQuery=performance.now();
      const result=db.exec("SELECT id FROM search WHERE instr(plain,'xiexie')>0");
      const searchMs=performance.now()-beforeQuery;
      db.close();
      return {decodeMs,openMs,searchMs,matches:result[0].values.length};
    },hybrid);
    console.log(JSON.stringify({version:hybrid?'hybrid':replay?'baseline-replay':'baseline',usableMs,fullMs,firstUse,full,
      sw:{networkTime:details.networkTime,hashTime:details.hashTime,cacheTime:details.cacheTime},idbMs,processing}));
  }finally{await tab.close();host.close();}
}
async function referenceResources(){
  // Replay the previous release's mandatory sequential cache loop with its original data layout.
  const source=await readFile(resolve(current,'sw.js'),'utf8');
  const release=JSON.parse(source.slice('const RELEASE='.length,source.indexOf('\n')-1));
  const map=new Map();
  const resources=release.resources.filter(resource=>!resource.path.match(/^data\/(?:lexicon\/(?:groups\/|index\.sqlite\.gz)|stroke-order\/packs\/)/u));
  const shell=Buffer.from('<!doctype html><meta charset="utf-8"><main></main><button hidden>Settings</button><script>navigator.serviceWorker.register("./sw.js").then(()=>navigator.serviceWorker.ready).then(()=>{document.querySelector("main").innerHTML="<h1>Study</h1><p>Ready for offline use</p>";document.querySelector("button").hidden=false;});</script>');
  const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
  Object.assign(resources.find(resource=>resource.path==='index.html'),{bytes:shell.length,sha:sha(shell)});
  map.set('index.html',shell);
  for(const path of ['data/lexicon/index.sqlite','data/stroke-order/characters.hanzi']){
    const bytes=await readFile(resolve(current,'../',path));
    resources.push({path,bytes:bytes.length,sha:sha(bytes)});
    map.set(path,bytes);
  }
  resources.sort((a,b)=>a.path.localeCompare(b.path));
  const worker=`
let metrics={networkTime:0,hashTime:0,cacheTime:0};
const key=path=>new URL(path,self.registration.scope).href;
self.addEventListener("install",event=>event.waitUntil((async()=>{
  const cache=await caches.open("reference-baseline");
  for(const resource of resources){
    const url=key(resource.path);
    let at=performance.now();
    const response=await fetch(url,{cache:"no-store"});
    const bytes=await response.clone().arrayBuffer();
    metrics.networkTime+=performance.now()-at;
    at=performance.now();
    const hash=await crypto.subtle.digest("SHA-256",bytes);
    const digest=[...new Uint8Array(hash)].map(b=>b.toString(16).padStart(2,"0")).join("");
    if(digest!==resource.sha||bytes.byteLength!==resource.bytes)throw Error("Integrity failure");
    metrics.hashTime+=performance.now()-at;
    at=performance.now();
    await cache.put(url,response);
    metrics.cacheTime+=performance.now()-at;
  }
})()));
self.addEventListener("activate",event=>event.waitUntil(self.clients.claim()));
self.addEventListener("fetch",event=>event.respondWith(caches.match(event.request).then(response=>response??fetch(event.request))));
self.addEventListener("message",event=>event.ports[0].postMessage(metrics));
`;
  map.set('sw.js',Buffer.from('const resources='+JSON.stringify(resources)+';\n'+worker));
  return map;
}
async function functional(){
  const host=await setup(current);
  const tab=await context();
  try{
    let page=await tab.newPage();
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(host.url);
    await heading(page,'Study').waitFor();
    await button(page,'Dismiss').waitFor();
    assert.equal(host.traffic.filter(row=>row.path.startsWith('data/')).length,0);
    assert.ok(await page.locator('.category svg path').count()>=8);
    await button(page,'Dismiss').click();
    await page.reload();
    await heading(page,'Study').waitFor();
    assert.equal(await button(page,'Dismiss').count(),0);
    await choose(page,'HSK Vocabulary','HSK 1');
    assert.ok(host.traffic.some(row=>row.path.endsWith('hsk_1.sqlite.gz')));
    assert.ok(!host.traffic.some(row=>row.path.endsWith('index.sqlite.gz')));
    await page.getByRole('textbox',{name:'Pinyin'}).fill('nǐ');
    await page.close();
    host.flags.blocked=true;
    page=await tab.newPage();
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(host.url);
    const answer=page.getByRole('textbox',{name:'Pinyin'});
    await answer.waitFor();
    assert.equal(await answer.inputValue(),'nǐ');
    await button(page,'Dictionary').click();
    await button(page,'Retry').waitFor();
    await button(page,'My Words').click();
    await page.getByRole('button',{name:/My Group/}).first().click();
    await button(page,'My Group actions').click();
    await button(page,'Add Word').click();
    await page.getByRole('textbox',{name:'Chinese'}).fill('你好');
    await page.getByRole('textbox',{name:'Pinyin'}).fill('nǐ hǎo');
    await page.getByRole('textbox',{name:'English'}).fill('hello');
    await button(page,'Add').click();
    await page.locator('.word-row').getByText('你好',{exact:true}).click();
    await button(page,'Edit word').click();
    await page.getByRole('textbox',{name:'English'}).fill('hello; hi');
    await button(page,'Save').click();
    await page.getByText('hi',{exact:true}).waitFor();

    host.flags.blocked=false;
    await button(page,'Dictionary').click();
    await page.getByRole('searchbox').fill('xiè xie');
    await page.locator('.word-row .hanzi').getByText('谢谢',{exact:true}).first().click();
    await page.getByRole('img',{name:'Stroke diagram for 谢'}).waitFor();
    await button(page,'Previous stroke').click();
    assert.ok(host.traffic.some(row=>row.path.startsWith('data/stroke-order/packs/')));
    assert.ok(!host.traffic.some(row=>row.path==='data/stroke-order/characters.hanzi'));
    await button(page,'Study').click();
    await button(page,'End').click();
    await button(page,'End session').click();
    await button(page,'Settings').click();
    await button(page,'Light').click();
    await button(page,'Download offline resources').click();
    await button(page,'Pause').click();
    await button(page,'Resume').waitFor();
    assert.ok((await status(page)).loaded>0);
    await button(page,'Resume').click();
    await button(page,'Pause').waitFor();
    await button(page,'Cancel').click();
    await button(page,'Download offline resources').waitFor();
    host.flags.failPath='data/lexicon/details/118.json.gz';
    await button(page,'Download offline resources').click();
    await button(page,'Back').click();
    await heading(page,'Study').waitFor();
    await choose(page,'Topic Vocabulary','Essential Chinese');
    assert.ok(host.traffic.some(row=>row.path.endsWith('essential_chinese.sqlite.gz')&&row.status===200));
    await button(page,'End').click();
    await button(page,'End session').click();
    for(const category of ['Language Essentials','Most Common Words']){
      await page.getByRole('button',{name:new RegExp(category)}).click();
      await page.getByRole('radio').nth(1).click();
      await button(page,'Start Study').click();
      await page.getByRole('textbox',{name:'Pinyin'}).waitFor();
      await button(page,'End').click();
      await button(page,'End session').click();
    }
    await button(page,'Settings').click();
    await button(page,'Retry failed downloads').waitFor({timeout:180000});
    await page.close();
    host.flags.failPath='';
    page=await tab.newPage();
    await page.goto(host.url+'#settings');
    await button(page,'Download offline resources').click();
    await page.getByText('Ready for offline use',{exact:false}).waitFor({timeout:180000});
    const result=await status(page);
    assert.ok(result.ready);
    assert.notEqual(result.requests,0);
    assert.equal(host.traffic.filter(row=>row.path.endsWith('hsk_1.sqlite.gz')&&row.status===200).length,1);
    assert.equal(host.traffic.filter(row=>row.path.endsWith('index.sqlite.gz')&&row.status===200).length,1);
    assert.equal(host.traffic.filter(row=>row.path.endsWith('118.json.gz')&&row.status===200).length,1);
    await button(page,'Check offline resources').click();
    await wait(async()=> (await status(page)).ready);
    assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
    assert.equal(await page.locator('body').evaluate(body=>body.scrollWidth>innerWidth),false);
    await button(page,'Back').click();
    await heading(page,'Study').waitFor();
    assert.equal(await page.locator('footer').evaluate(footer=>[...footer.childNodes].filter(n=>n.nodeType===3&&n.textContent.trim()).length),0);
    assert.equal(await page.locator('nav [aria-current=page]').count(),1);
    assert.doesNotMatch(await page.locator('body').innerText(),/^(?:null|undefined|NaN|\[object Object\]|false)$/mu);
    assert.deepEqual(errors,[]);
    console.log('PASS hybrid first launch, HSK without full Dictionary, partial offline cold launch, local word editing, lazy stroke packs, manual controls, reconnect and cache reuse');
  }finally{await tab.close();host.close();}
}
try{
  if(process.env.BASELINE_DIR)await benchmark(resolve(process.env.BASELINE_DIR),false);
  else await benchmark(current,false,true);
  await benchmark(current,true);
  await functional();
}finally{await browser.close();}

