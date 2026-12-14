import {fetchResource,reportDecodeError} from './offline.mjs';
export const hanCharacters=text=>[...text].filter(c=>/\p{Script=Han}/u.test(c));
const read=fetchResource;
async function decodeGzip(response,path,consume){
  try{return await consume(new Response(response.body.pipeThrough(new DecompressionStream('gzip'))));}
  catch(error){
    reportDecodeError(path,error);
    throw Error('Couldn’t decode this resource. Check offline resources, then retry.');
  }
}
let strokeIndex,reference,legacyArchive;
const packs=new Map();
const recent=new Map();
export async function strokes(character) {
  if(recent.has(character))return recent.get(character);
  strokeIndex??=read('./data/stroke-order/characters.idx').then(response=>response.arrayBuffer())
    .catch(error=>{strokeIndex=undefined;throw error;});
  const index=await strokeIndex;
  const table=new DataView(index), code=character.codePointAt(0);
  let min=0,max=index.byteLength/12-1;
  while(min<=max){
    const middle=(min+max)>>1, slot=middle*12, value=table.getUint32(slot,true);
    if(value===code){
      const offset=table.getUint32(slot+4,true),size=table.getUint32(slot+8,true);
      const group=middle>>8;
      if(!packs.has(group)){
        const load=async()=>{
          legacyArchive??=fetch('./__legacy__/data/stroke-order/characters.hanzi')
            .then(response=>response.ok?response.arrayBuffer():null).catch(()=>null);
          const legacy=await legacyArchive;
          if(legacy)return {content:legacy,legacy:true};
          const file=await read('./data/stroke-order/packs/'+group+'.hanzi');
          return {content:await file.arrayBuffer(),legacy:false};
        };
        packs.set(group,load().catch(error=>{packs.delete(group);throw error;}));
        if(packs.size>6)packs.delete(packs.keys().next().value);
      }
      const {content,legacy}=await packs.get(group);
      const start=legacy?offset:new DataView(content).getUint32((middle%256)*4,true);
      const path=legacy?'./data/stroke-order/characters.hanzi':'./data/stroke-order/packs/'+group+'.hanzi';
      const glyph=await decodeGzip(new Response(content.slice(start,start+size)),path,file=>file.json());
      recent.set(character,glyph);if(recent.size>24)recent.delete(recent.keys().next().value);
      return glyph;
    }
    if(value<code)min=middle+1;else max=middle-1;
  }
}
export async function characters() {
  reference??=Promise.all([
    (async()=>{
      const path='./data/character-breakdown/dictionary.hanzi';
      return decodeGzip(await read(path),path,async response=>new Map((await response.text())
        .trim().split('\n').map(line=>{const row=JSON.parse(line);return [row.character,row];})));
    })(),
    read('./data/character-breakdown/mnemonics.json').then(r=>r.json()),
    read('./data/character-breakdown/verified-geometry.json').then(r=>r.json()),
    (async()=>{const path='./data/character-breakdown/etymology.json.gz';
      return decodeGzip(await read(path),path,r=>r.json());})(),
  ]).catch(error=>{reference=undefined;throw error;});
  return reference;
}
const structures=['Left–right','Top–bottom','Left–middle–right','Top–middle–bottom','Enclosure',
  'Surround from above','Surround from below','Surround from left','Surround from upper left','Surround from upper right',
  'Surround from lower left','Overlay'];
export function partsFor(entry){
  const source=[...(entry?.decomposition??'')];
  let at=0;
  const components=[];
  function dive(path){
    const c=source[at++];if(!c)return;
    const i=c.codePointAt(0)-0x2ff0;
    if(i>=0&&i<structures.length){
      for(let p=0;p<(i===2||i===3?3:2);p++)dive([...path,p]);
    }else if(c!=='？'&&c!=='?')components.push({symbol:c,path:path.join(',')});
  }
  dive([]);
  const label=source[0]&&structures[source[0].codePointAt(0)-0x2ff0];
  return {label,components:label?components:[]};
}
