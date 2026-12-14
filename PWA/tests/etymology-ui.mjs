import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
import {seedLegacy} from './legacy-fixture.mjs';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE??'playwright');
const dist=resolve('dist');
const mime={'.html':'text/html; charset=utf-8','.css':'text/css','.mjs':'text/javascript','.js':'text/javascript',
  '.json':'application/json','.webmanifest':'application/manifest+json','.wasm':'application/wasm','.png':'image/png'};
const server=createServer(async(req,res)=>{
  const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname).replace(/^\/hanzi-trainer\//u,'/');
  const file=resolve(dist,'.'+(path==='/'?'/index.html':path));
  const body=file.startsWith(dist+sep)?await readFile(file).catch(()=>null):null;
  if(!body){res.writeHead(404);res.end();return;}
  res.writeHead(200,{'Content-Type':mime[extname(file)]??'application/octet-stream'});res.end(body);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN});
const screenshotDir=process.env.HANZI_REVIEW_DIR;
if(screenshotDir)await mkdir(screenshotDir,{recursive:true});
try{
  for(const [base,width,theme] of [['/hanzi-trainer/',320,'dark'],['/',420,'light']]){
    const context=await browser.newContext({viewport:{width,height:915},hasTouch:true,isMobile:true});
    const page=await context.newPage();
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    const url='http://127.0.0.1:'+server.address().port+base;
    await seedLegacy(page,url,{settings:{theme,keyboard:'system',offlineTipShown:true,group:'my_group'}});
    await page.goto(url);
    const button=(name,root=page)=>root.getByRole('button',{name,exact:true});
    const heading=name=>page.getByRole('heading',{name,exact:true});
    const noOverflow=async()=>assert.ok(await page.locator('main').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Main has horizontal overflow');
    try{await heading('Study').waitFor({timeout:15000});}catch(error){
      console.error(await page.locator('body').innerText(),errors);throw error;
    }
    const select=async(text)=>{
      await button('Dictionary').click();
      await page.getByRole('searchbox').fill(text);
      const escaped=text.length>4?text.slice(0,4)+'…':text;
      await page.locator('.word-row .hanzi').getByText(escaped,{exact:true}).first().click();
      await heading('Character Breakdown').waitFor();
      const cards=page.locator('.breakdown-card');
      assert.deepEqual(await cards.locator('.breakdown-title strong').allTextContents(),[...text]);
      assert.equal(await cards.locator('summary').count(),0);
      await noOverflow();
      return cards;
    };
    for(const text of ['妈','好','清','情','请','晴','休','明','谢','语','想','学','国','星期','学习','电脑','图书馆','计算机','实事求是']){
      const cards=await select(text);
      if(text==='妈'){
        const rows=cards.locator('.breakdown-component');
        assert.equal(await rows.first().locator('.muted').textContent(),'Sound');
        assert.match(await rows.first().textContent(),/马.*mǎ.*horse/iu);
        assert.equal(await rows.last().locator('.muted').textContent(),'Meaning');
      }
      if(text==='星期'){
        assert.deepEqual(await cards.locator('.breakdown-title b').allTextContents(),['xīng','qī']);
        for(const [card,component] of [[cards.first(),'生'],[cards.last(),'其']]){
          const row=card.locator('.breakdown-component').first();
          assert.match(await row.textContent(),new RegExp('^'+component));
          const color=await row.locator(':scope > :first-child').evaluate(el=>getComputedStyle(el).color);
          assert.ok(await card.locator('svg path').evaluateAll((nodes,value)=>nodes.some(node=>getComputedStyle(node).fill===value),color));
        }
      }
      await button('Back').click();
    }
    await select('星期');
    if(screenshotDir){
      await heading('Character Breakdown').evaluate(el=>el.scrollIntoView({block:'start'}));
      await page.screenshot({path:screenshotDir+'/PWA-word-details-'+theme+'.png'});
    }
    await button('+ Add mnemonic').click();
    await page.getByRole('textbox',{name:'Mnemonic'}).fill('My personal story about the week');
    await button('Save',page.locator('dialog[open]')).click();
    await heading('Personal Mnemonic').waitFor();
    await heading('Mnemonic').waitFor();
    await button('Edit mnemonic').click();
    await page.getByRole('textbox',{name:'Mnemonic'}).fill('My edited story about the week');
    await button('Save',page.locator('dialog[open]')).click();
    await page.getByText('My edited story about the week',{exact:true}).waitFor();
    await button('Study').click();
    await button('Start Study').click();
    for(const outcome of ['Skipped','✓ Correct!','✕ Incorrect']){
      if(outcome==='Skipped')await button('Skip').click();
      else{
        await page.getByRole('textbox',{name:'Pinyin'}).fill(outcome.includes('Correct')?'xīng qī':'hǎo');
        await button('Check answer').click();
      }
      await heading(outcome).waitFor();
      await heading('Character Breakdown').waitFor();
      await heading('Personal Mnemonic').waitFor();
      await noOverflow();
      if(screenshotDir&&outcome==='Skipped'){
        await heading('Character Breakdown').evaluate(el=>el.scrollIntoView({block:'start'}));
        await page.screenshot({path:screenshotDir+'/PWA-study-'+theme+'.png'});
      }
      await button('Continue').click();
      const again=button('Start Again'),choose=button('Choose group');
      await again.waitFor();
      const one=await again.boundingBox(),two=await choose.boundingBox();
      assert.equal(one.width,two.width);
      assert.equal(one.height,two.height);
      if(outcome!=='✕ Incorrect')await again.click();
      else await choose.click();
    }
    await select('星期');
    await button('Edit mnemonic').click();
    await button('Delete',page.locator('dialog[open]').first()).click();
    await button('Delete',page.locator('dialog[open]').last()).click();
    await button('+ Add mnemonic').waitFor();
    await heading('Mnemonic').waitFor();
    assert.deepEqual(errors,[]);
    await context.close();
    console.log(base,theme,width,'word cards, color assignment, personal mnemonic and Study results passed');
  }
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}

