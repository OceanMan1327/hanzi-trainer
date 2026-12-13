import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gunzipSync} from 'node:zlib';
import {DatabaseSync} from 'node:sqlite';
import {seedLegacy} from './legacy-fixture.mjs';

const cwd=resolve(fileURLToPath(new URL('../',import.meta.url)));
const base='/hanzi-trainer/';
const codes='谢必永我你好星期一小';
const words=[...codes,'谢谢','你好','星期'];
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css',
  '.json':'application/json','.webmanifest':'application/manifest+json','.wasm':'application/wasm','.png':'image/png'};
const index=await readFile(resolve(cwd,'data/stroke-order/characters.idx'));
const archive=await readFile(resolve(cwd,'data/stroke-order/characters.hanzi'));
const dictionary=new DatabaseSync(resolve(cwd,'data/lexicon/index.sqlite'),{readOnly:true});
const ids=new Map(words.map(word=>[word,dictionary.prepare('SELECT id FROM word WHERE key=?').get(word).id]));
dictionary.close();
const data={};
for(let i=0;i<index.length;i+=12){
  const char=String.fromCodePoint(index.readUInt32LE(i));
  if(!codes.includes(char))continue;
  const from=index.readUInt32LE(i+4),length=index.readUInt32LE(i+8);
  data[char]=JSON.parse(gunzipSync(archive.subarray(from,from+length)));
}
async function serve(root){
  let blocked=false;
  const requests=[];
  const server=createServer(async(req,res)=>{
    const pathname=new URL(req.url,'http://127.0.0.1').pathname;
    const relative=pathname.slice(base.length)||'index.html';
    const file=resolve(root,relative);
    requests.push(relative);
    if(blocked){res.writeHead(503);res.end('Host unavailable');return;}
    const bytes=pathname.startsWith(base)&&file.startsWith(root+sep)?await readFile(file).catch(()=>null):null;
    if(!bytes){res.writeHead(404);res.end();return;}
    res.writeHead(200,{'Content-Type':types[extname(file)]??'application/octet-stream','Cache-Control':'no-cache'});
    res.end(bytes);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  return {url:'http://127.0.0.1:'+server.address().port+base,requests,block:()=>{blocked=true;},close:()=>server.close()};
}
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE??'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN});
const context=()=>browser.newContext({viewport:{width:393,height:852},isMobile:true,hasTouch:true});
const heading=(page,name)=>page.getByRole('heading',{name,exact:true});
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const length=points=>points.slice(1).reduce((sum,p,i)=>sum+Math.hypot(p[0]-points[i][0],p[1]-points[i][1]),0);
const urlFor=(host,word)=>host.url+'#word/dictionary/'+ids.get(word);

async function baseline(root){
  const host=await serve(root);
  const tab=await context();
  try{
    const page=await tab.newPage();
    await seedLegacy(page,host.url);
    await page.goto(urlFor(host,'谢'));
    await page.getByRole('img',{name:'Stroke diagram for 谢'}).waitFor();
    const evidence=await page.evaluate(async()=>{
      const stroke=document.querySelectorAll('svg.glyph polyline')[5];
      const result=new Promise(resolve=>{
        const watcher=new MutationObserver(()=>{
          if(stroke.getAttribute('visibility')!=='visible')return;
          watcher.disconnect();
          resolve({start:stroke.getAttribute('points').split(' ')[0],
            dash:stroke.getAttribute('stroke-dasharray'),offset:+stroke.getAttribute('stroke-dashoffset'),
            join:stroke.getAttribute('stroke-linejoin')});
        });
        watcher.observe(stroke,{attributes:true});
      });
      document.querySelector('.stroke-play').click();
      return result;
    });
    assert.equal(evidence.start,data['谢'].medians[5][0].join(','));
    assert.equal(evidence.join,'round');
    assert.equal(evidence.dash,'1 1');
    assert.ok(evidence.offset<1);
    console.log('Baseline 谢 stroke 6 first visible SVG frame:',JSON.stringify(evidence));
  }finally{await tab.close();host.close();}
}

async function compareReference(){
  const source=await readFile(resolve(cwd,'../References/Hanzi GIF Maker v1.4.html'),'utf8');
  const library=source.split(/\r?\n/u).find(line=>line.startsWith('var HanziWriter='));
  const partial=source.split(/\r?\n/u).find(line=>line.startsWith('function nativePartial('));
  assert.ok(library&&partial);
  const page=await browser.newPage();
  try{
    await page.setContent('<main></main>');
    await page.addScriptTag({content:library+'\n'+partial+'\nwindow.reference={HanziWriter,nativePartial};'});
    const evidence=await page.evaluate(async data=>{
      const canvas=document.createElement('canvas');
      canvas.width=canvas.height=256;
      const ctx=canvas.getContext('2d',{willReadFrequently:true});
      function measure(draw){
        ctx.resetTransform();ctx.clearRect(0,0,256,256);
        ctx.save();ctx.translate(0,225);ctx.scale(.25,-.25);draw();ctx.restore();
        const pixels=ctx.getImageData(0,0,256,256).data;
        let area=0;
        for(let i=3;i<pixels.length;i+=4)area+=pixels[i]/255;
        return area;
      }
      const output=[];
      for(const [char,glyph] of Object.entries(data)){
        const target=document.createElement('div');
        document.querySelector('main').append(target);
        const writer=window.reference.HanziWriter.create(target,char,{
          width:1024,height:1024,padding:0,showOutline:true,strokeAnimationSpeed:1,
          delayBetweenStrokes:100,charDataLoader:()=>glyph,
        });
        const character=await writer.getCharacterData();
        const total=character.strokes.length;
        const shortest=character.strokes.reduce((a,b)=>a.getLength()<b.getLength()?a:b);
        const i=shortest.strokeNum,len=shortest.getLength();
        const median=glyph.medians[i],outline=new Path2D(glyph.strokes[i]);
        const path=target.querySelectorAll('path[clip-path]')[total+i];
        const native=new Path2D(path.getAttribute('d'));
        const nativeDash=path.getAttribute('stroke-dasharray').split(',').map(Number);
        assertInPage(nativeDash[0]>len&&Math.abs(nativeDash[0]-len-100)<.01);
        const full=measure(()=>ctx.fill(outline));
        function raster(mask,dash,offset,join){
          return measure(()=>{
            ctx.clip(outline);ctx.lineCap='round';ctx.lineJoin=join;ctx.lineWidth=200;
            ctx.setLineDash(dash);ctx.lineDashOffset=offset;ctx.stroke(mask);
          });
        }
        const originalMedian=new Path2D('M'+median.map(point=>point.join(',')).join(' L'));
        const checkpoints=[.02,.08,.2,.4,.6,.8,1].map(t=>{
          const f=(1-Math.cos(Math.PI*t))/2;
          const previous=raster(originalMedian,[len,len],len*(1-t),'round')/full;
          const replay=raster(native,nativeDash,.999*nativeDash[0]*(1-f),'miter')/full;
          const gif=measure(()=>window.reference.nativePartial(ctx,{path:outline,m:median,len},f))/full;
          return {t,previous,replay,gif};
        });
        output.push({char,stroke:i+1,length:len,checkpoints});
      }
      function assertInPage(condition){if(!condition)throw Error('Unexpected reference geometry');}
      return output;
    },data);
    for(const entry of evidence){
      for(const point of entry.checkpoints)assert.ok(Math.abs(point.replay-point.gif)<.08,JSON.stringify(entry));
      assert.ok(entry.checkpoints.at(-1).replay>.95,JSON.stringify(entry));
    }
    const short=evidence.find(row=>row.char==='谢');
    assert.ok(short.checkpoints[0].previous-short.checkpoints[0].replay>.15,JSON.stringify(short));
    console.log('Replay and Native GIF geometry agree at sampled progress for 10 characters.');
    console.log('谢 shortest stroke coverage:',JSON.stringify(short));
  }finally{await page.close();}
}

async function playback(){
  const host=await serve(resolve(cwd,'dist'));
  const tab=await context();
  try{
    const page=await tab.newPage();
    const errors=[];
    const external=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('request',req=>{if(new URL(req.url()).origin!==new URL(host.url).origin)external.push(req.url());});
    await page.goto(host.url);
    await heading(page,'Study').waitFor({timeout:180000});
    host.block();
    await tab.setOffline(true);

    const speeds=[.5,1,1.5,2];
    let timing;
    for(const char of codes){
      await page.goto(urlFor(host,char));
      await page.getByRole('img',{name:'Stroke diagram for '+char}).locator('path[clip-path]').first().waitFor();
      const total=data[char].strokes.length;
      const durations=data[char].medians.map(median=>(length(median)+600)/3);
      for(const speed of speeds){
        await page.getByRole('combobox',{name:'Stroke speed'}).selectOption(String(speed));
        const elapsed=Math.ceil(durations.reduce((a,b)=>a+b)/speed);
        const play=button(page,'Play');
        const samples=page.getByText(new RegExp('^Stroke [0-9]+ / '+total+'$'));
        const observation=await page.evaluate(({total,elapsed})=>new Promise((resolve,reject)=>{
          const control=document.querySelector('.stroke-play');
          const line=[...control.parentElement.parentElement.children].find(node=>node.textContent==='Stroke '+total+' / '+total);
          const diagram=document.querySelector('svg[aria-label^="Stroke diagram"]');
          const strokes=Array.from({length:total},()=>({start:null,end:null,frames:[]}));
          const counts=[];
          let running=false;
          function finish(){
            clearTimeout(timeout);
            observer.disconnect();
            resolve({strokes,counts});
          }
          const observer=new MutationObserver(()=>{
            const paths=[...diagram.querySelectorAll('path[clip-path]')].slice(total,total*2);
            const now=performance.now();
            paths.forEach((path,index)=>{
              if(path.style.opacity!=='1')return;
              const offset=parseFloat(path.style.strokeDashoffset);
              const dash=+path.getAttribute('stroke-dasharray').split(',')[0];
              const sample=strokes[index];
              if(offset>0){
                if(sample.start===null)sample.start=now;
                const ratio=offset/dash;
                if(sample.frames.at(-1)?.ratio!==ratio)sample.frames.push({at:now,ratio});
              }else if(offset===0&&sample.start!==null&&sample.end===null)sample.end=now;
            });
            const count=+line.textContent.match(/Stroke (\d+)/)[1];
            if(counts.at(-1)!==count)counts.push(count);
            if(control.getAttribute('aria-disabled')==='true')running=true;
            else if(running)finish();
          });
          observer.observe(diagram,{subtree:true,attributes:true,attributeFilter:['style'],childList:true});
          observer.observe(line,{childList:true});
          observer.observe(control,{attributes:true,attributeFilter:['aria-disabled']});
          const timeout=setTimeout(()=>{observer.disconnect();reject(Error('Stroke playback timed out'));},elapsed+5000);
          control.click();
        }),{total,elapsed});
        assert.equal(await samples.textContent(),'Stroke '+total+' / '+total);
        assert.equal(await play.getAttribute('aria-disabled'),'false');
        assert.deepEqual(observation.counts,Array.from({length:total+1},(_,i)=>i),char+' at '+speed+'x');
        for(const [i,sample] of observation.strokes.entries()){
          const expected=durations[i]/speed,actual=sample.end-sample.start;
          assert.ok(sample.frames.length>=3&&sample.frames[0].ratio>.85&&sample.frames.at(-1).ratio<.15,
            JSON.stringify({char,speed,stroke:i+1,sample}));
          assert.ok(actual>=expected-50&&actual<=expected+90,JSON.stringify({char,speed,stroke:i+1,expected,actual}));
        }
        if(char==='谢'&&speed===1)timing=observation.strokes.map(stroke=>stroke.end-stroke.start);
      }
    }
    for(const word of ['谢谢','你好','星期']){
      await page.goto(urlFor(host,word));
      const [first,second]=[...word];
      const buttons=page.locator('.stroke-selector button');
      await page.getByRole('img',{name:'Stroke diagram for '+first}).waitFor();
      const play=button(page,'Play');
      await play.click();
      await play.evaluate(node=>node.click());
      assert.equal(await play.getAttribute('aria-disabled'),'true');
      await buttons.nth(1).click();
      await page.getByRole('img',{name:'Stroke diagram for '+second}).locator('path[clip-path]').first().waitFor();
      await page.waitForTimeout(100);
      assert.equal(await play.getAttribute('aria-disabled'),'false');
      await play.click();
      await page.waitForFunction(()=>document.querySelector('.stroke-play').getAttribute('aria-disabled')==='false');
      assert.equal(await play.getAttribute('aria-disabled'),'false');
      await play.click();
      await heading(page,'Word details').waitFor();
      await button(page,'Dictionary').click();
      await page.getByRole('heading',{name:'Dictionary',exact:true}).waitFor();
      assert.equal(await page.locator('svg.glyph[aria-label^="Stroke diagram"]').count(),0);
    }
    assert.deepEqual(errors,[]);
    assert.deepEqual(external,[]);
    console.log('PASS production offline: 10 characters x 4 speeds, interval/easing, completed-stroke counts, replay, speed changes, switching and leaving.');
    console.log('谢 observed native durations (ms at 1x): '+timing.map(Math.round).join(', '));
  }finally{await tab.close();host.close();}
}

try{
  if(process.env.PWA_STROKE_BASELINE)await baseline(resolve(process.env.PWA_STROKE_BASELINE));
  await compareReference();
  await playback();
}finally{await browser.close();}

