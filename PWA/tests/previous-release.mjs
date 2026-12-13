// Optional migration regression against the currently published, pre-patch Pages shell.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
const previous=new URL(process.env.PWA_PREVIOUS_URL);
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE??'playwright');
const root=resolve(fileURLToPath(new URL('../dist',import.meta.url)));
const base='/hanzi-trainer/';
const source=await fetch(new URL('sw.js',previous)).then(response=>response.text());
assert.ok(source.startsWith('const RELEASE='),'Expected a published Hanzi Trainer worker');
const release=JSON.parse(source.split('\n')[0].slice('const RELEASE='.length,-1));
const oldFiles=new Map([['sw.js',Buffer.from(source)]]);
for(const {path} of release.resources.filter(resource=>resource.shell||resource.path.endsWith('essential_chinese.sqlite.gz'))){
  const response=await fetch(new URL(path,previous));
  assert.ok(response.ok,path);
  oldFiles.set(path,Buffer.from(await response.arrayBuffer()));
}
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css',
  '.json':'application/json','.webmanifest':'application/manifest+json','.wasm':'application/wasm','.png':'image/png'};
let updated=false, hits=0;
const detailHits=new Map();
const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://127.0.0.1').pathname.slice(base.length)||'index.html';
  const file=resolve(root,path);
  const bytes=(updated?undefined:oldFiles.get(path))??(file.startsWith(root+sep)?await readFile(file).catch(()=>null):null);
  if(!bytes){res.writeHead(404);res.end();return;}
  if(path.endsWith('essential_chinese.sqlite.gz'))hits++;
  if(path.startsWith('data/lexicon/details/'))detailHits.set(path,(detailHits.get(path)??0)+1);
  res.writeHead(200,{'Content-Type':types[extname(file)]??'application/octet-stream','Cache-Control':'no-cache'});
  res.end(bytes);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port+base;
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN});
try{
  const page=await browser.newPage({viewport:{width:393,height:852},isMobile:true,hasTouch:true});
  const button=name=>page.getByRole('button',{name,exact:true});
  const openPreset=async()=>{
    await button('My Words').click();
    const category=page.getByRole('button',{name:/Topic Vocabulary/});
    if(await category.getAttribute('aria-expanded')!=='true')await category.click();
    await page.getByRole('button',{name:/^Essential Chinese/}).click();
    await page.locator('.word-row').first().waitFor();
  };
  await page.goto(url);
  await page.getByRole('heading',{name:'Study',exact:true}).waitFor();
  const dismiss=button('Dismiss');
  if(await dismiss.isVisible())await dismiss.click();
  await openPreset();
  assert.equal(hits,1);
  await page.locator('.word-row').first().click();
  await button('Add to My Group').click();
  await button('Added to My Group').waitFor();
  const entryFiles=[...detailHits.keys()];
  assert.ok(entryFiles.length);
  await button('Study').click();
  await button('Settings').click();
  updated=true;
  await button('Check for updates').click();
  await page.getByRole('button',{name:/^Apply (?:prepared )?update$/}).click();
  await button('Download resources').waitFor();
  assert.equal(await page.getByRole('heading',{name:'Preparing your app',exact:true}).count(),0);
  await button('Back').click();
  await openPreset();
  await page.locator('.word-row').first().click();
  await button('Added to My Group').waitFor();
  for(const path of entryFiles)assert.equal(detailHits.get(path),1,'Unchecked repeat network request for '+path);
  await button('My Words').click();
  await page.getByRole('button',{name:/^My Group/}).first().click();
  await page.getByText('1 of 1 characters',{exact:true}).waitFor();
  assert.equal(await button('Dismiss').count(),0);
  console.log('PASS upgraded the actual published '+release.version+' shell under the same scope and preserved the old cache and personal word.');
}finally{
  await browser.close();server.close();
}

