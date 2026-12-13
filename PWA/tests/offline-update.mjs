import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {readFile,stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {join,resolve,sep,extname} from 'node:path';
import {fileURLToPath} from 'node:url';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE??'playwright');
const root=resolve(fileURLToPath(new URL('../dist',import.meta.url)));
const base='/hanzi-trainer/';
const source=await readFile(join(root,'sw.js'),'utf8');
const split=source.indexOf('\n');
const oldRelease=JSON.parse(source.slice('const RELEASE='.length,split-1));
const extra='data/update-probe.txt';
const probe=Buffer.from('Verified resource in the new release');
const upgraded={...oldRelease,version:oldRelease.version+'-update',resources:[...oldRelease.resources,
  {path:extra,stage:'Application files',shell:true,bytes:probe.length,sha:createHash('sha256').update(probe).digest('hex')}]};
const changedPath='data/changed-probe.bin',changedBytes=Buffer.alloc(500000,17);
const changed={...upgraded,version:upgraded.version+'-data',resources:[...upgraded.resources,
  {path:changedPath,stage:'Chinese Dictionary',shell:false,bytes:changedBytes.length,
    sha:createHash('sha256').update(changedBytes).digest('hex')}]};
const workerFor=release=>'const RELEASE='+JSON.stringify(release)+';\n'+source.slice(split+1);
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css',
  '.json':'application/json','.webmanifest':'application/manifest+json','.wasm':'application/wasm','.png':'image/png'};
let version=1, interrupted=true, interruptedRequests=0, reread=0, unavailable=false, changedRequests=0;
const host=createServer(async(req,res)=>{
  const relative=new URL(req.url,'http://127.0.0.1').pathname.slice(base.length)||'index.html';
  if(relative===extra&&interrupted){
    interruptedRequests++;res.writeHead(503);res.end('Temporary outage');return;
  }
  if(relative==='sw.js'){
    await delay(250);
    if(unavailable){res.writeHead(503);res.end();return;}
    res.writeHead(200,{'Content-Type':'text/javascript','Cache-Control':'no-store'});
    res.end(version===1?source:workerFor(version===2?upgraded:changed));return;
  }
  if(relative===extra){await delay(400);res.writeHead(200);res.end(probe);return;}
  if(relative===changedPath){
    changedRequests++;
    res.writeHead(unavailable?503:200);res.end(unavailable?'Unavailable':changedBytes);return;
  }
  if(relative==='data/lexicon/index.sqlite.gz')reread++;
  const file=resolve(root,relative);
  if(!file.startsWith(root+sep)||!await stat(file).then(s=>s.isFile(),()=>false)){res.writeHead(404);res.end();return;}
  res.writeHead(200,{'Content-Type':types[extname(file)]??'application/octet-stream','Cache-Control':'no-cache'});
  createReadStream(file).pipe(res);
});
await new Promise(resolve=>host.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+host.address().port+base;
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN});
try{
  const page=await browser.newPage({viewport:{width:393,height:852},isMobile:true,hasTouch:true});
  const button=name=>page.getByRole('button',{name,exact:true});
  await page.goto(url);
  await page.getByRole('heading',{name:'Study',exact:true}).waitFor();
  await button('Settings').click();
  await page.getByText('Ready for offline use',{exact:false}).waitFor({timeout:180000});
  assert.equal(reread,1);
  await button('Light').click();
  await button('Back').click();
  await page.getByRole('button',{name:/HSK Vocabulary/}).click();
  await page.getByRole('radio',{name:/HSK 1/}).click();
  await button('Start Study').click();
  const answer=page.getByRole('textbox',{name:'Pinyin'});
  await answer.fill('nǐ');
  await button('Settings').click();
  await page.getByText('Ready for offline use',{exact:false}).waitFor();
  await button('Check for updates').click();
  await button('Checking for updates...').waitFor();
  await page.getByText('You’re up to date.',{exact:true}).waitFor();
  assert.ok(await button('Download resources').isDisabled());
  unavailable=true;
  await button('Check for updates').click();
  await page.getByText(/Could not check for updates/).waitFor();
  unavailable=false;
  version=2;
  await button('Check for updates').click();
  await button('Preparing update...').waitFor();
  await page.getByRole('progressbar',{name:'Update preparation'}).waitFor();
  await page.getByText('Ready for offline use',{exact:true}).waitFor();
  await page.getByText('The update could not be prepared',{exact:false}).waitFor();
  assert.equal(interruptedRequests,3);
  assert.equal(await button('Apply update').count(),0);
  await page.getByText('Ready for offline use',{exact:true}).waitFor();
  assert.equal(reread,1);
  interrupted=false;
  await button('Check for updates').click();
  await button('Preparing update...').waitFor();
  await button('Back').click();
  await button('Settings').click();
  await button('Apply update').waitFor();
  await page.reload();
  await button('Apply update').waitFor();
  await button('Apply update').click();
  await page.getByText('Finish the current Study session',{exact:false}).waitFor();
  await button('Back').click();
  assert.equal(await answer.inputValue(),'nǐ');
  await button('End').click();
  await button('End session').click();
  await button('Settings').click();
  await page.evaluate(()=>{
    const send=ServiceWorker.prototype.postMessage;
    ServiceWorker.prototype.postMessage=function(message,...args){
      if(message==='ACTIVATE'){ServiceWorker.prototype.postMessage=send;throw Error('Simulated activation error');}
      return send.call(this,message,...args);
    };
  });
  await button('Apply update').click();
  await page.getByText(/Could not apply the update/).waitFor();
  await page.evaluate(()=>{
    const send=ServiceWorker.prototype.postMessage;
    window.sendUpdate=()=>{ServiceWorker.prototype.postMessage=send;
      return navigator.serviceWorker.getRegistration().then(registration=>registration.waiting.postMessage('ACTIVATE'));};
    ServiceWorker.prototype.postMessage=function(message,...args){
      if(message==='ACTIVATE')return;
      return send.call(this,message,...args);
    };
  });
  await button('Apply update').click();
  await button('Applying update...').waitFor();
  await page.evaluate(async()=>{await window.sendUpdate();});
  await page.getByText('Ready for offline use',{exact:true}).waitFor();
  await button('Check for updates').waitFor();
  assert.equal(await page.getByRole('heading',{name:'Preparing your app',exact:true}).count(),0);
  assert.ok(await button('Download resources').isDisabled());
  assert.equal(reread,1);
  assert.equal(await page.locator('html').getAttribute('data-theme'),'light');

  version=3;
  await button('Check for updates').click();
  await button('Apply update').click();
  await page.getByText('Available to download',{exact:true}).waitFor();
  assert.equal(changedRequests,0);
  const offline=page.locator('#offline-resources');
  const progress=offline.getByRole('progressbar');
  const missing=await progress.evaluate(element=>element.max-element.value);
  assert.equal(missing,changedBytes.length);
  assert.deepEqual(await offline.getByRole('button').allTextContents(),['Download resources','Check offline resources']);
  await page.reload();
  await page.getByText('Available to download',{exact:true}).waitFor();
  assert.equal(await progress.evaluate(element=>element.max-element.value),missing);
  await button('Check offline resources').click();
  await page.getByText('Available to download',{exact:true}).waitFor();
  assert.equal(changedRequests,0);
  unavailable=true;
  await button('Download resources').click();
  await page.getByText(/Download incomplete/).waitFor({timeout:30000});
  assert.equal(changedRequests,3);
  unavailable=false;
  await button('Download resources').click();
  await page.getByText('Ready for offline use',{exact:true}).waitFor();
  assert.equal(changedRequests,4);
  assert.equal(reread,1);

  await page.evaluate(async path=>{
    const names=(await caches.keys()).filter(name=>name.includes('-hybrid-'));
    const cache=await caches.open(names.at(-1));
    await cache.put(path,new Response('damaged'));
  },new URL(changedPath,url).href);
  await page.context().setOffline(true);
  await button('Check offline resources').click();
  await page.getByText('Available to download',{exact:true}).waitFor();
  assert.equal(await progress.evaluate(element=>element.max-element.value),missing);
  assert.equal(changedRequests,4);
  await page.context().setOffline(false);
  await button('Download resources').click();
  await page.getByText('Ready for offline use',{exact:true}).waitFor();
  assert.equal(changedRequests,5);
  assert.equal(reread,1);
  console.log('PASS update lifecycle, update errors, navigation and reload, Study guard, automatic full/partial cache reuse, offline verification and targeted repairs.');
}finally{
  await browser.close();
  host.close();
}
