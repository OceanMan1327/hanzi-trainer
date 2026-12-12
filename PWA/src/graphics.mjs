export const hanCharacters=text=>[...text].filter(c=>/\p{Script=Han}/u.test(c));
const read=async path=>{
  const response=await fetch(path);
  if(!response.ok)throw Error('Missing local resource: '+path);
  return response;
};
export async function expandGzip(response){
  return new Response(response.body.pipeThrough(new DecompressionStream('gzip')));
}
let strokeFiles,reference;
const recent=new Map();
export async function strokes(character) {
  if(recent.has(character))return recent.get(character);
  strokeFiles??=Promise.all(['characters.idx','characters.hanzi'].map(async name=>(await read('./data/stroke-order/'+name)).arrayBuffer()))
    .catch(error=>{strokeFiles=undefined;throw error;});
  const [index,content]=await strokeFiles;
  const table=new DataView(index), code=character.codePointAt(0);
  let min=0,max=index.byteLength/12-1;
  while(min<=max){
    const middle=(min+max)>>1, slot=middle*12, value=table.getUint32(slot,true);
    if(value===code){
      const offset=table.getUint32(slot+4,true),size=table.getUint32(slot+8,true);
      const glyph=await (await expandGzip(new Response(content.slice(offset,offset+size)))).json();
      recent.set(character,glyph);if(recent.size>24)recent.delete(recent.keys().next().value);
      return glyph;
    }
    if(value<code)min=middle+1;else max=middle-1;
  }
}
export async function characters() {
  reference??=Promise.all([
    (async()=>new Map((await (await expandGzip(await read('./data/character-breakdown/dictionary.hanzi'))).text())
      .trim().split('\n').map(line=>{const row=JSON.parse(line);return [row.character,row];})))(),
    read('./data/character-breakdown/mnemonics.json').then(r=>r.json()),
    read('./data/character-breakdown/verified-geometry.json').then(r=>r.json()),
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
