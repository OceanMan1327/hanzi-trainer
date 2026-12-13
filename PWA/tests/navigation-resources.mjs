import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE??'playwright');
const root=resolve(fileURLToPath(new URL('../dist',import.meta.url)));
const base='/hanzi-trainer/';
const index='data/lexicon/index.sqlite.gz';
const partial='data/lexicon/groups/essential_chinese.sqlite.gz';
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css',
  '.json':'application/json','.webmanifest':'application/manifest+json','.wasm':'application/wasm','.png':'image/png'};
const hits=new Map();
let available=true, mode='slow', transferTime=0;
const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://127.0.0.1').pathname.slice(base.length)||'index.html';
  const file=resolve(root,path);
  const hit=(hits.get(path)??0)+1;
  hits.set(path,hit);
  if(!available){res.writeHead(503);res.end();return;}
  if(path===partial&&hit===1){res.writeHead(503);res.end();return;}
  if(path==='data/lexicon/groups/hsk_1.sqlite.gz'){res.writeHead(404);res.end();return;}
  if(path==='data/lexicon/groups/food_drinks.sqlite.gz'){res.writeHead(200,{'Content-Type':'text/html'});res.end('<html>error</html>');return;}
  const bytes=file.startsWith(root+sep)?await readFile(file).catch(()=>null):null;
  if(!bytes){res.writeHead(404);res.end();return;}
  res.writeHead(200,{'Cache-Control':'no-cache','Content-Type':types[extname(file)]??'application/octet-stream',
    'Content-Length':bytes.length});
  if(path===index&&mode==='slow'){
    const start=performance.now();
    const chunk=Math.ceil(bytes.length/18);
    for(let i=0;i<bytes.length;i+=chunk){
      if(res.destroyed)return;
      res.write(bytes.subarray(i,i+chunk));
      if(i+chunk<bytes.length)await delay(940);
    }
    res.end();transferTime=performance.now()-start;
  }else res.end(bytes);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port+base;
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN});
const context=await browser.newContext({viewport:{width:393,height:852},isMobile:true,hasTouch:true,permissions:['clipboard-read','clipboard-write']});
try{
  const page=await context.newPage();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const button=(name,area=page)=>area.getByRole('button',{name,exact:true});
  const heading=name=>page.getByRole('heading',{name,exact:true});
  const back=()=>page.getByRole('button',{name:'Back',exact:true}).filter({visible:true});
  async function checkBack(area=page){
    const control=button('Back',area);
    assert.ok(await control.isVisible());
    const arrow=await control.locator('svg path').evaluate(path=>({
      stroke:getComputedStyle(path).stroke,path:path.getAttribute('d'),width:path.ownerSVGElement.getBoundingClientRect().width
    }));
    assert.equal(arrow.path,'M19,12H5M12,5l-7,7l7,7');
    assert.ok(arrow.width>=24);
    assert.doesNotMatch(arrow.stroke,/transparent|rgba\(.*,\s*0\)/);
    return arrow.stroke;
  }
  await page.goto(url);
  await heading('Study').waitFor();
  await button('Dismiss').click();
  await button('My Words').click();
  await page.getByRole('button',{name:/Topic Vocabulary/}).click();
  await page.getByRole('button',{name:/^Essential Chinese/}).click();
  await page.locator('.word-row').first().waitFor();
  assert.equal(hits.get(partial),2);
  const dark=await checkBack();
  await back().click();
  await heading('My Words').waitFor();
  await button('Settings').click();
  await checkBack();
  await button('Light').click();
  await page.waitForFunction(()=>document.documentElement.dataset.theme==='light');
  const light=await checkBack();
  assert.notEqual(dark,light);
  await button('Licenses & Attribution').click();
  await checkBack();
  await button('CC-CEDICT').click();
  await checkBack();
  await back().click();
  await back().click();
  await back().click();
  await button('Dictionary').click();
  await page.getByRole('searchbox').fill('school');
  await page.locator('.word-row').first().waitFor({timeout:60000});
  assert.ok(transferTime>15000,'the initial Dictionary transfer must exceed the previous deadline');
  assert.equal(hits.get(index),1);
  await page.locator('main').evaluate(el=>{el.scrollTop=720;});
  await page.waitForTimeout(200);
  const scrollTop=await page.locator('main').evaluate(el=>el.scrollTop);
  assert.ok(scrollTop>500);
  await page.locator('.word-row').nth(10).click();
  await page.locator('.headword .hanzi').waitFor();
  await checkBack();
  await back().click();
  await page.waitForFunction(previous=>Math.abs(document.querySelector('main').scrollTop-previous)<1,scrollTop);
  assert.equal(await page.getByRole('searchbox').inputValue(),'school');

  await page.getByRole('searchbox').fill('你好');
  await page.locator('.word-row .hanzi').getByText('你好',{exact:true}).first().click();
  await page.getByRole('img',{name:'Stroke diagram for 你'}).waitFor();
  assert.equal(await button('Previous stroke').count(),0);
  assert.equal(await button('Next stroke').count(),0);
  assert.equal(await button('Replay').count(),0);
  assert.equal(await page.getByRole('slider').count(),0);
  await page.getByRole('combobox',{name:'Stroke speed'}).selectOption('2');
  const play=button('Play');
  assert.ok(await play.isVisible());
  await play.click();
  await page.getByText('Stroke 1 / 7',{exact:true}).waitFor();
  await page.getByText('Stroke 7 / 7',{exact:true}).waitFor();
  await page.waitForFunction(()=>document.querySelector('.stroke-play').getAttribute('aria-disabled')==='false');
  await play.click();
  await page.getByText('Stroke 1 / 7',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Select 好, character 2 of 2'}).click();
  await page.getByRole('img',{name:'Stroke diagram for 好'}).waitFor();
  await play.click();
  await page.getByText('Stroke 1 / 6',{exact:true}).waitFor();
  await button('Add to My Group').click();
  await button('My Words').click();
  await page.getByRole('button',{name:/^My Group/}).first().click();
  await page.locator('.word-row').first().click();
  await button('Edit word').click();
  const editor=page.getByRole('dialog');
  await checkBack(editor);
  await button('Back',editor).click();
  assert.equal(await editor.count(),0);

  await page.goto(url+'#group/hsk_1');
  await button('Retry').waitFor();
  assert.equal(hits.get('data/lexicon/groups/hsk_1.sqlite.gz'),1);
  await page.goto(url+'#group/food_drinks');
  await button('Retry').waitFor();
  assert.equal(hits.get('data/lexicon/groups/food_drinks.sqlite.gz'),1);
  mode='fast';
  const direct=await page.evaluate(async path=>{
    const response=await fetch(path+'?direct-resource=1');
    return [response.status,(await response.arrayBuffer()).byteLength];
  },index);
  assert.deepEqual(direct,[200,11979400]);
  assert.equal(hits.get(index),2);
  await page.goto(url+'#settings');
  await button('Copy diagnostics').click();
  await page.getByText('Diagnostics copied.',{exact:true}).waitFor();
  const diagnostics=JSON.parse(await page.evaluate(()=>navigator.clipboard.readText()));
  assert.ok(diagnostics.workerVersion);
  assert.ok(diagnostics.attempts.some(r=>r.url.endsWith(index)&&r.durationMs>15000&&r.integrity==='passed'));
  assert.ok(diagnostics.attempts.some(r=>r.stage==='http'&&r.httpStatus===404));
  assert.ok(diagnostics.attempts.some(r=>r.stage==='format'&&r.httpStatus===200));
  assert.ok(diagnostics.attempts.some(r=>r.url.endsWith(partial)&&r.attempt===2));
  assert.ok(!JSON.stringify(diagnostics).includes('你好'));
  available=false;
  await page.goto(url+'#dictionary');
  await page.getByRole('searchbox').fill('你好');
  await page.locator('.word-row .hanzi').getByText('你好',{exact:true}).first().waitFor();
  assert.equal(hits.get(index),2);
  assert.deepEqual(errors,[]);
  console.log('PASS Back, list restoration, Stroke Order, direct bypass and diagnostics on mobile Chromium. Continuous transfer: '+Math.round(transferTime)+' ms.');
}finally{
  await browser.close();server.close();
}

