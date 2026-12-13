import {cp,readdir,readFile,writeFile} from 'node:fs/promises';
import {build} from 'vite';
import {packData} from './pack-data.mjs';
import {createHash} from 'node:crypto';
import {join,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url)),dist=join(root,'dist');
await build({configFile:join(root,'vite.config.mjs')});
for(const file of ['lexicon-worker.js','logic.mjs','resource-transfer.js','sw.js'])await cp(join(root,'src',file),join(dist,file));
for(const dir of ['data','icons','vendor'])await cp(join(root,dir),join(dist,dir),{recursive:true});
await packData(dist);
await writeFile(join(dist,'.nojekyll'),'');
async function walk(dir){
  const entries=await readdir(dir,{withFileTypes:true});
  return (await Promise.all(entries.map(e=>e.isDirectory()?walk(join(dir,e.name)):[join(dir,e.name)]))).flat();
}
const resources=[];
for(const file of (await walk(dist)).sort()){
  const path=relative(dist,file).replaceAll('\\','/');
  if(path==='sw.js'||path==='.nojekyll')continue;
  const body=await readFile(file);
  const stage=path.startsWith('data/lexicon')?'Chinese Dictionary':path.startsWith('data/stroke-order')?'Stroke Order data':
    path.includes('mnemonics')?'Mnemonics database':path.startsWith('data/character-breakdown')?'Character Breakdown data':
    path.startsWith('icons/')?'Icons':'Application files';
  const shell=path==='index.html'||path==='manifest.webmanifest'||path.startsWith('assets/')||path.startsWith('icons/')||
    ['lexicon-worker.js','logic.mjs','resource-transfer.js'].includes(path);
  resources.push({path,stage,shell,bytes:body.length,sha:createHash('sha256').update(body).digest('hex')});
}
const worker=await readFile(join(dist,'sw.js'),'utf8');
const version=createHash('sha256').update(worker+JSON.stringify(resources)).digest('hex').slice(0,16);
await writeFile(join(dist,'sw.js'),"const RELEASE="+JSON.stringify({version,resources})+";\n"+worker);
await writeFile(join(dist,'resource-manifest.json'),JSON.stringify({version,resources},null,2));
console.log(version,resources.length,'resources',resources.reduce((n,r)=>n+r.bytes,0),'bytes');
