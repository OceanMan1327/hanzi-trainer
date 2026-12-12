import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {readFile,stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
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
  {path:extra,stage:'Application files',bytes:probe.length,sha:createHash('sha256').update(probe).digest('hex')}]};
const replacement='const RELEASE='+JSON.stringify(upgraded)+';\n'+source.slice(split+1);
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css',
  '.json':'application/json','.webmanifest':'application/manifest+json','.wasm':'application/wasm','.png':'image/png'};
let version=1, interrupted=true, missingInitial=true, interruptedRequests=0, reread=0;
const unavailable='icons/maskable-512.png';
const host=createServer(async(req,res)=>{
  const relative=new URL(req.url,'http://127.0.0.1').pathname.slice(base.length)||'index.html';
  if(relative===unavailable&&missingInitial || relative===extra&&interrupted){
    interruptedRequests++;res.writeHead(503);res.end('Temporary outage');return;
  }
  if(relative==='sw.js'){
    res.writeHead(200,{'Content-Type':'text/javascript','Cache-Control':'no-store'});
    res.end(version===1?source:replacement);return;
  }
  if(relative===extra){res.writeHead(200);res.end(probe);return;}
  if(relative==='data/lexicon/index.sqlite')reread++;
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
  await button('Retry failed downloads').waitFor({timeout:180000});
  assert.equal(interruptedRequests,1);
  assert.equal(reread,1);
  await page.waitForFunction(async()=>!(await navigator.serviceWorker.getRegistration())?.installing);
  missingInitial=false;
  await button('Retry failed downloads').click();
  await page.getByRole('heading',{name:'Study',exact:true}).waitFor();
  assert.equal(reread,1,'Retry reused the verified dictionary');
  await button('Settings').click();
  await button('Light').click();
  await button('Back').click();
  await page.getByRole('button',{name:/HSK Vocabulary/}).click();
  await page.getByRole('radio',{name:/HSK 1/}).click();
  await button('Start Study').click();
  const answer=page.getByRole('textbox',{name:'Pinyin'});
  await answer.fill('nǐ');
  await button('Settings').click();
  await page.getByText('Ready for offline use',{exact:false}).waitFor();
  version=2;
  await button('Check for updates').click();
  await page.getByText('The update could not be prepared',{exact:false}).waitFor();
  assert.equal(interruptedRequests,2);
  assert.equal(await button('Apply prepared update').count(),0);
  await page.getByText(oldRelease.version+' ·',{exact:false}).waitFor();
  assert.equal(reread,1);
  interrupted=false;
  await button('Check for updates').click();
  await button('Apply prepared update').waitFor();
  await button('Apply prepared update').click();
  await page.getByText('Finish the current Study session',{exact:false}).waitFor();
  await button('Back').click();
  assert.equal(await answer.inputValue(),'nǐ');
  await button('End').click();
  await button('End session').click();
  await button('Settings').click();
  await button('Apply prepared update').click();
  await page.getByText(upgraded.version+' ·',{exact:false}).waitFor();
  assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
  await page.waitForFunction(async oldVersion=>(await caches.keys()).every(key=>!key.endsWith(oldVersion)),oldRelease.version);
  assert.equal(reread,1);
  console.log('PASS: interrupted initial install reused verified files, failed update kept old version, retry staged the new version, active Study prevented reload, activation preserved settings and retired the old cache.');
}finally{
  await browser.close();
  host.close();
}
