import assert from 'node:assert/strict';
import {seedLegacy} from './legacy-fixture.mjs';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer as createVite} from 'vite';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE??'playwright');
const root=resolve(fileURLToPath(new URL('../',import.meta.url)));
const dist=resolve(root,'dist');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css',
  '.json':'application/json','.webmanifest':'application/manifest+json','.wasm':'application/wasm','.png':'image/png'};
const fixtures=[
  ['爱','愛','ài',['tone-4']],
  ['学习','學習','xué xí',['tone-2','tone-2']],
  ['汉语','漢語','hàn yǔ',['tone-4','tone-3']],
  ['谢谢','謝謝','xiè xie',['tone-4','tone-5']],
  ['好',null,'hǎo / hào',[]],
  ['行',null,'háng / héng / xíng',['tone-2']],
];
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN});
const technical=/\[object [^\]]+\]|^\s*(?:null|undefined|NaN)\s*$/mu;
async function serve(development){
  const vite=development?await createVite({configFile:resolve(root,'vite.config.mjs'),
    server:{middlewareMode:true,hmr:false}}):null;
  const base=development?'/':'/hanzi-trainer/';
  const server=createServer(async(req,res)=>{
    const pathname=new URL(req.url,'http://127.0.0.1').pathname;
    const relative=pathname.slice(base.length)||'index.html';
    if(development&&relative.startsWith('__legacy__/')){res.writeHead(404);res.end();return;}
    const asset=/^(?:data\/|vendor\/|icons\/|lexicon-worker\.js$|manifest\.webmanifest$)/u.test(relative);
    if(vite&&(!asset||relative==='vendor/hanzi-writer.mjs')){
      vite.middlewares(req,res,()=>{res.writeHead(404);res.end();});
      return;
    }
    const file=resolve(dist,relative);
    const bytes=pathname.startsWith(base)&&file.startsWith(dist+sep)?await readFile(file).catch(()=>null):null;
    if(!bytes){res.writeHead(404);res.end();return;}
    res.writeHead(200,{'Content-Type':types[extname(file)]??'application/octet-stream','Cache-Control':'no-cache'});
    res.end(bytes);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  return {url:'http://127.0.0.1:'+server.address().port+base,close:async()=>{server.close();await vite?.close();}};
}
async function run(development){
  const host=await serve(development);
  const context=await browser.newContext({viewport:{width:320,height:740},isMobile:true,hasTouch:true,
    serviceWorkers:development?'block':'allow'});
  try{
    if(development)await context.addInitScript(()=>Object.defineProperty(navigator,'serviceWorker',{value:undefined}));
    const page=await context.newPage();
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    const button=(name,area=page)=>area.getByRole('button',{name,exact:true});
    const heading=name=>page.getByRole('heading',{name,exact:true});
    const toneClasses=loc=>loc.locator('span[class^="tone-"]').evaluateAll(nodes=>nodes.map(node=>node.className));
    const clean=async()=>{
      assert.doesNotMatch(await page.locator('body').innerText(),technical);
      assert.ok(await page.locator('main').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Main has horizontal overflow');
    };
    const open=async word=>{
      await button('Dictionary').click();
      await page.getByRole('searchbox').fill(word);
      const result=page.locator('.word-row .hanzi').getByText(word,{exact:true}).first();
      try{await result.waitFor({timeout:8000});}
      catch(error){throw new Error('Search for '+word+' at '+page.url()+' failed: '+await page.locator('main').innerText(),{cause:error});}
      assert.equal(await result.textContent(),word);
      await result.click();
      await heading('Word details').waitFor();
      await page.locator('.headword .hanzi').waitFor();
    };
    async function checkFixture([word,traditional,pinyin,tones]){
      await open(word);
      const glyph=page.locator('.headword .hanzi');
      assert.equal(await glyph.textContent(),word);
      assert.deepEqual(await toneClasses(glyph),tones);
      const original=page.locator('.headword .traditional');
      if(traditional){
        assert.equal(await original.locator('[lang=zh]').textContent(),traditional);
        assert.deepEqual(await toneClasses(original),tones);
      }else assert.equal(await original.count(),0);
      assert.equal((await page.locator('.headword .pinyin').textContent()).toLowerCase(),pinyin);
      const expectedPinyin=word==='好'?['tone-3','tone-4']:word==='行'?['tone-2','tone-2','tone-2']:tones;
      assert.deepEqual(await toneClasses(page.locator('.headword .pinyin')),expectedPinyin);
      await clean();
    }
    await seedLegacy(page,host.url);
    await page.goto(host.url);
    await heading('Study').waitFor();
    await button('Settings').click();
    await page.getByRole('radio',{name:'Hanzi & Pinyin',exact:true}).check();
    await page.locator('.headword .hanzi .tone-1').waitFor();
    await clean();
    await button('Back').click();
    for(const fixture of fixtures)await checkFixture(fixture);

    const glyph=page.locator('.headword .hanzi');
    await open('好');
    const preferred=page.getByRole('radio',{name:'Select hǎo for Hanzi tone color'});
    await preferred.click();
    await glyph.locator('.tone-3').waitFor();
    assert.equal(await glyph.textContent(),'好');
    await page.reload();
    await glyph.locator('.tone-3').waitFor();
    await preferred.click();
    await page.waitForFunction(()=>!document.querySelector('.headword .hanzi [class^="tone-"]'));
    assert.equal(await glyph.textContent(),'好');
    await button('Add to My Group').click();
    await button('Added to My Group').waitFor();
    await button('Study').click();
    await button('Start Study').click();
    const prompt=page.locator('.flashcard .hanzi');
    await prompt.waitFor();
    assert.equal(await prompt.textContent(),'好');
    assert.deepEqual(await toneClasses(prompt),[]);
    await button('Skip').click();
    const alternate=page.getByRole('radio',{name:'Select hào for Hanzi tone color'});
    await alternate.click();
    await prompt.locator('.tone-4').waitFor();
    assert.equal(await prompt.textContent(),'好');
    await alternate.click();
    await page.waitForFunction(()=>!document.querySelector('.flashcard .hanzi [class^="tone-"]'));
    await clean();
    await button('End').click();
    await button('End session').click();

    await button('My Words').click();
    await page.getByRole('button',{name:/Topic Vocabulary/}).click();
    await page.getByRole('button',{name:/^Essential Chinese/}).click();
    await page.locator('.word-row .hanzi').first().waitFor();
    await clean();
    await button('Back').click();
    await page.getByRole('button',{name:/^My Group/}).first().click();
    assert.equal(await page.locator('.word-row .hanzi').first().textContent(),'好');

    const longWord='爱'.repeat(14);
    const longTranslation='unbroken'.repeat(40);
    const longNote='<em>'+'mnemonic'.repeat(32)+'</em>';
    await button('My Group actions').click();
    await button('Add Word').click();
    const editor=page.getByRole('dialog',{exact:true});
    await editor.getByRole('textbox',{name:'Chinese'}).fill(longWord);
    await editor.getByRole('textbox',{name:'Pinyin'}).fill('ài '.repeat(14).trim());
    await editor.getByRole('textbox',{name:'English'}).fill(longTranslation);
    assert.ok(await editor.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await button('Add',editor).click();
    await page.locator('.word-row .hanzi').getByText('爱爱爱爱…',{exact:true}).first().click();
    await glyph.waitFor();
    assert.equal(await glyph.textContent(),longWord);
    assert.equal((await toneClasses(glyph)).length,14);
    await page.getByText(longTranslation,{exact:true}).waitFor();
    await button('+ Add mnemonic').click();
    await page.getByRole('textbox',{name:'Mnemonic'}).fill(longNote);
    await button('Save',page.locator('dialog[open]')).click();
    await page.getByText(longNote,{exact:true}).waitFor();
    assert.equal(await page.locator('main em').count(),0);
    await heading('Character Breakdown').waitFor();
    await clean();
    await button('Edit word').click();
    assert.equal(await editor.getByRole('textbox',{name:'Chinese'}).inputValue(),longWord);
    await button('Back',editor).click();

    await button('Study').click();
    await button('Settings').click();
    await button('Light').click();
    await page.waitForFunction(()=>document.documentElement.dataset.theme==='light');
    await button('Back').click();
    if(!development){
      await context.setOffline(true);
      await page.reload();
      await heading('Study').waitFor();
    }
    for(const fixture of fixtures)await checkFixture(fixture);
    assert.deepEqual(errors,[]);
    console.log('PASS '+(development?'Vite development modules online':'production subpath online and offline')+
      ': six Dictionary fixtures, neutral tone, pronunciation reset, Study, groups, editor, literal text and 320 px layout');
  }finally{await context.close();await host.close();}
}
try{
  await run(true);
  await run(false);
}finally{await browser.close();}

