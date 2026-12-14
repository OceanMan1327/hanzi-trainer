import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {seedLegacy} from './legacy-fixture.mjs';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE??'playwright');
const root=resolve(fileURLToPath(new URL('../dist',import.meta.url)));
const base='/hanzi-trainer/';
const source=(await readFile(resolve(root,'sw.js'),'utf8')).replace('reply(verifyOffline());break;',
  'reply(new Promise(resolve=>setTimeout(resolve,900)).then(verifyOffline));break;');
const delayed='data/lexicon/groups/hsk_1.sqlite.gz';
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css',
  '.json':'application/json','.webmanifest':'application/manifest+json','.wasm':'application/wasm','.png':'image/png'};
let unavailable=false,interrupted=true;
const requests=new Map();
const host=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://127.0.0.1').pathname.slice(base.length)||'index.html';
  if(unavailable||interrupted&&path===delayed){res.writeHead(503);res.end('Temporary outage');return;}
  if(path==='sw.js'){res.writeHead(200,{'Content-Type':'text/javascript','Cache-Control':'no-store'});res.end(source);return;}
  const file=resolve(root,path);
  const bytes=file.startsWith(root+sep)?await readFile(file).catch(()=>null):null;
  if(!bytes){res.writeHead(404);res.end();return;}
  if(path.startsWith('data/'))await delay(35);
  requests.set(path,(requests.get(path)??0)+1);
  res.writeHead(200,{'Content-Type':types[extname(file)]??'application/octet-stream','Cache-Control':'no-cache'});
  res.end(bytes);
});
await new Promise(resolve=>host.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+host.address().port+base;
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN});
const context=await browser.newContext({viewport:{width:393,height:852},isMobile:true,hasTouch:true,colorScheme:'dark'});
const marker=page=>page.evaluate(()=>new Promise((resolve,reject)=>{
  const request=indexedDB.open('hanzi-trainer',1);
  request.onerror=()=>reject(request.error);
  request.onsuccess=()=>{
    const db=request.result;
    const record=db.transaction('trainer').objectStore('trainer').get('initialSetup');
    record.onsuccess=()=>{db.close();resolve(record.result);};
    record.onerror=()=>reject(record.error);
  };
}));
try{
  let page=await context.newPage();
  const heading=name=>page.getByRole('heading',{name,exact:true});
  const button=name=>page.getByRole('button',{name,exact:true});
  const progress=()=>page.getByRole('progressbar',{name:'Resource preparation'});
  await page.goto(url+'#dictionary');
  await heading('Preparing your app').waitFor();
  assert.equal(await page.getByRole('navigation').count(),0);
  assert.equal(await button('Settings').count(),0);
  assert.equal(await button('Skip').count(),0);
  assert.equal(await button('Dismiss').count(),0);
  await page.getByRole('listitem',{name:'Application files: Complete'}).waitFor();
  await page.getByRole('listitem',{name:'Dictionary resources: In progress'}).waitFor();
  assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
  if(process.env.HANZI_SETUP_SCREENSHOT)await page.screenshot({path:process.env.HANZI_SETUP_SCREENSHOT});
  await page.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  await page.waitForFunction(()=>document.documentElement.dataset.theme==='light');
  assert.ok(await page.locator('.setup-stage svg').evaluateAll(nodes=>nodes.every(node=>getComputedStyle(node).animationName==='none')));
  await page.waitForFunction(()=>+document.querySelector('.setup-progress').value>1000000);
  const savedBefore=await progress().evaluate(node=>node.value);
  assert.equal(await marker(page),'pending');
  await page.close();

  page=await context.newPage();
  await page.goto(url+'#dictionary');
  await heading('Preparing your app').waitFor();
  await button('Retry').waitFor({timeout:60000});
  assert.equal(await marker(page),'pending');
  assert.ok(await progress().evaluate(node=>node.value)>=savedBefore);
  assert.equal(await page.getByRole('listitem',{name:'Dictionary resources: Failed'}).count(),1);
  assert.equal(await page.getByRole('listitem',{name:'Application files: Complete'}).count(),1);
  const priorData=[...requests].filter(([path])=>path.startsWith('data/'));
  assert.ok(priorData.length>0);
  interrupted=false;
  await button('Retry').click();
  await page.getByText('Verifying resources...',{exact:true}).waitFor();
  await page.locator('.setup-stage[data-state=active]').first().waitFor();
  await page.waitForFunction(()=>{
    const progress=document.querySelector('.setup-progress');
    return progress&&progress.value===progress.max;
  });
  assert.equal(await marker(page),'pending');
  assert.equal(await page.getByRole('navigation').count(),0);
  await heading('Dictionary').waitFor();
  assert.equal(await marker(page),'complete');
  for(const [path,count] of priorData)assert.equal(requests.get(path),count,path);
  assert.equal(requests.get(delayed),1);
  assert.equal(requests.get('data/character-breakdown/etymology.json.gz'),1);
  await page.close();

  unavailable=true;
  await context.setOffline(true);
  page=await context.newPage();
  await page.goto(url);
  await heading('Study').waitFor();
  assert.equal(await heading('Preparing your app').count(),0);
  await button('Dictionary').click();
  await page.getByRole('searchbox').fill('星期');
  await page.locator('.word-row .hanzi').getByText('星期',{exact:true}).first().click();
  await heading('Character Breakdown').waitFor();
  assert.match(await page.locator('.breakdown-card').first().textContent(),/Etymology/);
  await button('Back').click();
  await button('Settings').click();
  await page.getByText('Ready for offline use',{exact:true}).waitFor();
  await page.evaluate(async path=>{
    for(const name of await caches.keys())await (await caches.open(name)).delete(path);
  },new URL(delayed,url).href);
  await page.reload();
  await heading('Settings').waitFor();
  await page.getByText('Available to download',{exact:true}).waitFor();
  assert.equal(await marker(page),'complete');

  unavailable=false;
  const legacy=await browser.newContext({viewport:{width:320,height:680},isMobile:true,hasTouch:true});
  try{
    const tab=await legacy.newPage();
    await seedLegacy(tab,url,{
      settings:{theme:'light',tones:'both',keyboard:'system',strokeSpeed:1.5,group:'my_group'},
      words:[{id:'legacy-word',chinese:'爱',key:'爱',source:'personal',note:'Existing mnemonic',dictionaryKey:null,
        traditional:[],classifiers:[],readings:[{pinyin:'ài',definitions:['to love']}]}],
      preferred:{'personal:legacy-word':'ài'},
      session:{id:'legacy-session',group:'my_group',queue:['legacy-word'],position:0,outcomes:{},draft:'ài'},
    });
    await tab.goto(url);
    await tab.getByRole('heading',{name:'Study',exact:true}).waitFor();
    assert.equal(await tab.getByRole('heading',{name:'Preparing your app',exact:true}).count(),0);
    assert.equal(await marker(tab),'complete');
    assert.equal(await tab.locator('html').getAttribute('data-theme'),'light');
    assert.equal(await tab.getByRole('textbox',{name:'Pinyin'}).inputValue(),'ài');
    await tab.getByRole('button',{name:'Check answer',exact:true}).click();
    await tab.getByText('Existing mnemonic',{exact:true}).waitFor();
    await tab.getByRole('button',{name:'Settings',exact:true}).click();
    await tab.getByText('Available to download',{exact:true}).waitFor();
    assert.equal(await tab.getByRole('button',{name:'Download resources',exact:true}).isEnabled(),true);
  }finally{await legacy.close();}
  console.log('PASS required setup, interrupted download and resume, verification gate, offline reopening, missing-resource repair entry, and legacy data migration.');
}finally{
  await browser.close();host.close();
}

