import {hanKey,pinyinKey,retain} from './logic.mjs';
export const defaults = () => ({theme:'dark',tones:'off',keyboard:'custom',strokeSpeed:1,group:'my_group'});
const initial=()=>({version:1,settings:defaults(),words:[],preferred:{},session:null});
const requestResult=request=>new Promise((resolve,reject)=>{
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error);
});
export async function openStore(name='hanzi-trainer') {
  const request=indexedDB.open(name,1);
  request.onupgradeneeded=()=>request.result.createObjectStore('trainer');
  const db=await requestResult(request);
  return {
    async setupState(){
      const store=db.transaction('trainer').objectStore('trainer');
      const [marker,data]=await Promise.all([
        requestResult(store.get('initialSetup')),requestResult(store.get('data')),
      ]);
      if(marker==='pending'||marker==='complete')return marker;
      return data?.version===1&&data.settings&&Array.isArray(data.words)?'legacy':'new';
    },
    setSetup(state){
      return new Promise((resolve,reject)=>{
        const tx=db.transaction('trainer','readwrite');
        const store=tx.objectStore('trainer');
        const previous=store.get('initialSetup');
        previous.onsuccess=()=>{
          if(previous.result!=='complete')store.put(state,'initialSetup');
        };
        tx.oncomplete=resolve;
        tx.onabort=()=>reject(tx.error??Error('Could not save setup progress.'));
      });
    },
    load:async()=>await requestResult(db.transaction('trainer').objectStore('trainer').get('data'))??initial(),
    update:change=>new Promise((resolve,reject)=>{
      const tx=db.transaction('trainer','readwrite'), store=tx.objectStore('trainer');
      const request=store.get('data');
      let state, failure;
      request.onsuccess=()=>{
        try{state=request.result??initial();change(state);store.put(state,'data');}
        catch(error){failure=error;tx.abort();}
      };
      tx.oncomplete=()=>resolve(state);
      tx.onabort=()=>reject(failure??tx.error??Error('Could not save your changes.'));
    }),
  };
}
export function identify(word) { return word.dictionaryKey?'dictionary:'+word.dictionaryKey:'personal:'+word.id; }
const makeWord=(chinese,readings,dictionary)=>({id:crypto.randomUUID(),chinese,key:hanKey(chinese),
  readings,source:'personal',dictionaryKey:dictionary?.key??null,traditional:dictionary?.traditional??[],
  classifiers:dictionary?.classifiers??[],note:'',created:Date.now()});
export function saveWord(state,{id,chinese,readings,dictionary,merge=false}) {
  const key=hanKey(chinese);
  const keys=readings.map(r=>pinyinKey(r.pinyin));
  if(!key||!keys.length||keys.some(k=>!k)||readings.some(r=>!r.definitions.length&&!r.links))throw Error('Enter Chinese, Pinyin and at least one translation.');
  if(new Set(keys).size!==keys.length)throw Error('Each pronunciation must be distinct.');
  const existing=state.words.find(w=>w.key===key), previous=state.words.find(w=>w.id===id);
  if(existing&&existing.id!==id){
    if(previous||!merge)throw Error('This word is already in My Group.');
    for(const reading of readings){
      const current=existing.readings.find(r=>pinyinKey(r.pinyin)===pinyinKey(reading.pinyin));
      if(!current){existing.readings.push(reading);continue;}
      for(const definition of reading.definitions)if(!current.definitions.includes(definition))current.definitions.push(definition);
    }
    return existing;
  }
  if(previous){
    const same=previous.key===key;
    const updated={...previous,chinese,key,readings,dictionaryKey:same?previous.dictionaryKey:dictionary?.key??null};
    const identity=identify(previous), selection=state.preferred[identity];
    if(selection&&same&&previous.readings.some(r=>pinyinKey(r.pinyin)===selection)&&!keys.includes(selection))delete state.preferred[identity];
    if(!same){
      if(!previous.dictionaryKey)delete state.preferred[identity];
      updated.traditional=dictionary?.traditional??[];updated.classifiers=dictionary?.classifiers??[];
    }
    state.words[state.words.indexOf(previous)]=updated;
    return updated;
  }
  const word=makeWord(chinese,readings,dictionary);
  state.words.unshift(word);
  return word;
}
export function copyWord(state,dictionary) {
  return state.words.find(w=>w.key===dictionary.key) ??
    saveWord(state,{chinese:dictionary.chinese,readings:structuredClone(dictionary.readings),dictionary});
}
export function deleteWord(state,id) {
  const word=state.words.find(w=>w.id===id);
  if(word&&!word.dictionaryKey)delete state.preferred[identify(word)];
  state.words=state.words.filter(w=>w.id!==id);
  if(state.session?.group==='my_group'){
    state.session=retain(state.session,new Set(state.words.map(w=>w.id)));
    if(!state.session.queue.length||state.session.position>=state.session.queue.length)state.session=null;
  }
}
export function importRows(state,entries,dictionaries) {
  const byKey=new Map(state.words.map(w=>[w.key,w]));
  const summary={words:0,readings:0,translations:0,duplicates:0};
  for(const entry of entries){
    const key=hanKey(entry.chinese);
    let word=byKey.get(key);
    if(!word){
      word=makeWord(entry.chinese,[],dictionaries.get(key));
      state.words.unshift(word);byKey.set(key,word);summary.words++;
    }
    const identity=pinyinKey(entry.pinyin);
    let reading=word.readings.find(r=>pinyinKey(r.pinyin)===identity);
    if(!reading){reading={pinyin:entry.pinyin,definitions:[]};word.readings.push(reading);summary.readings++;}
    for(const text of entry.definitions){
      if(reading.definitions.includes(text))summary.duplicates++;
      else{reading.definitions.push(text);summary.translations++;}
    }
  }
  return summary;
}
const validSettings = s => s&&['light','dark'].includes(s.theme)&&['off','pinyin','hanzi','both'].includes(s.tones)&&
  ['custom','system'].includes(s.keyboard)&&[.5,1,1.5,2].includes(s.strokeSpeed)&&typeof s.group==='string';
export function readBackup(text){
  const outer=JSON.parse(text);
  if(outer?.format!=='hanzi-trainer-backup'||outer.version!==1)throw Error('Unsupported Hanzi Trainer backup.');
  const s=outer.data;
  if(s?.version!==1||!validSettings(s.settings)||!Array.isArray(s.words)||!s.preferred||Array.isArray(s.preferred)||
    typeof s.preferred!=='object')throw Error('Invalid settings or vocabulary in backup.');
  const ids=new Set(), keys=new Set();
  const strings=array=>Array.isArray(array)&&array.every(item=>typeof item==='string');
  const links=array=>Array.isArray(array)&&array.every(link=>link&&typeof link.chinese==='string'&&typeof link.key==='string'&&typeof link.pinyin==='string');
  for(const word of s.words){
    if(!word||typeof word.id!=='string'||!word.id||typeof word.chinese!=='string'||!hanKey(word.chinese)||word.key!==hanKey(word.chinese)||
      ids.has(word.id)||keys.has(word.key)||typeof word.note!=='string'||word.source!=='personal'||
      !(word.dictionaryKey===null||typeof word.dictionaryKey==='string')||!strings(word.traditional)||!links(word.classifiers)||
      !Array.isArray(word.readings)||!word.readings.length||word.readings.some(r=>!r||typeof r.pinyin!=='string'||!pinyinKey(r.pinyin)||
      !strings(r.definitions)||r.links!==undefined&&(!Array.isArray(r.links)||r.links.some(d=>!d||!links(d.links??[])))))throw Error('Invalid or duplicate word in backup.');
    ids.add(word.id);keys.add(word.key);
  }
  if(Object.entries(s.preferred).some(([key,value])=>!(/^(dictionary|personal):.+$/u.test(key))||typeof value!=='string'))throw Error('Invalid preferred pronunciation.');
  if(s.session!==null){
    const a=s.session;
    if(typeof a.id!=='string'||typeof a.group!=='string'||!Array.isArray(a.queue)||!a.queue.length||
      !Array.isArray(a.originalQueue)||new Set(a.queue).size!==a.queue.length||!Number.isInteger(a.position)||
      a.position<0||a.position>=a.queue.length||typeof a.answer!=='string'||typeof a.draft!=='string'||
      !a.outcomes||typeof a.outcomes!=='object'||Array.isArray(a.outcomes)||
      a.queue.some(id=>a.group==='my_group'?!ids.has(id):!Number.isSafeInteger(id)||id<1)||
      Object.entries(a.outcomes).some(([id,v])=>!a.queue.slice(0,a.position+1).some(x=>String(x)===id)||!['correct','incorrect','skipped'].includes(v))||
      a.queue.slice(0,a.position).some(id=>!a.outcomes[id]))throw Error('Invalid Study progress in backup.');
  }
  return s;
}
export const writeBackup=data=>JSON.stringify({format:'hanzi-trainer-backup',version:1,exportedAt:new Date().toISOString(),data},null,2);

