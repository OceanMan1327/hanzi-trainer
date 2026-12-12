import {el,button,panel,title,muted,confirmAction,pickFile,download} from './dom.mjs';
import {openStore,copyWord,importRows} from './storage.mjs';
import {hanKey,pinyinKey,stripTones,typedPinyin,parseCSV,exportCSV} from './logic.mjs';
import {wordRow,wordDetails,wordEditor,breakdownPanels} from './word-ui.mjs';
import {groupList,renderStudy,keyboard} from './study-ui.mjs';
import {renderSettings,licenseList,licenseDetails,bytes} from './settings-ui.mjs';
import {startOffline,repair,requestStorage} from './offline.mjs';
const main=document.querySelector('main'), header=document.querySelector('header'), bottom=document.querySelector('footer');
const toast=document.querySelector('#toast');
const tabs=[['study','学','Study'],['my-words','词','My Words'],['dictionary','典','Dictionary']];
const route=()=>(location.hash.slice(1)||'study').split('/').map(decodeURIComponent);
let database,worker,loaded=false,refreshing=false,generation=0,request=0,toastTimer,studyStart=0;
const waiting=new Map(), queries=new Map(), scroll=new Map();
const app={
  state:null, groups:null, completed:null, studyExpanded:null, wordsExpanded:new Set(),
  showKeyboard:false, keyboardInput:null, afterRender:null, updateAvailable:false,
  go(path){
    if(location.hash==='#'+path){this.render();return;}
    this.showKeyboard=false;
    scroll.set(location.hash,main.scrollTop);
    history.pushState({trainer:true,back:true},'', '#'+path);
    onRouteChange();
  },
  back(){
    if(history.state?.back)history.back();else this.go('study');
  },
  personal(word){return this.state.words.find(w=>w.key===word.key);},
  openWord(kind,id){this.go('word/'+kind+'/'+encodeURIComponent(id));},
  openComponent(ch){if(!this.componentPath?.has(ch))this.go('component/'+encodeURIComponent(ch));},
  rpc(method,...args){
    worker??=makeWorker();
    return new Promise((resolve,reject)=>{
      const id=++request;
      waiting.set(id,{resolve,reject});
      worker.postMessage({request:id,method,args});
    });
  },
  async update(change,render=true,keepScroll=false){
    try{
      this.state=await database.update(change);
      if(render)this.render(keepScroll);
      return this.state;
    }catch(error){this.notify(error.message);throw error;}
  },
  notify(text){
    clearTimeout(toastTimer);
    toast.textContent=text;
    toastTimer=setTimeout(()=>{toast.textContent='';},4400);
  },
  renderFooter(){
    const [page]=route();
    if(['settings','licenses','license'].includes(page)){bottom.replaceChildren();return;}
    const current=page==='word'?this.wordTab??'dictionary':page==='group'?'my-words':page;
    const nav=el('nav',{'aria-label':'Main sections'},tabs.map(([id,glyph,label])=>
      button([el('strong',{'aria-hidden':'true'},glyph),label],()=>this.go(id),'',{'aria-current':current===id?'page':undefined})));
    const keeb=page==='study'&&this.showKeyboard&&this.keyboardInput?.isConnected?
      keyboard(this,this.keyboardInput):null;
    bottom.replaceChildren(nav,keeb);
  },
  async render(keepScroll=false,options={}){
    if(!loaded)return;
    const token=++generation, oldScroll=main.scrollTop;
    const [page,kind,wordId]=route();
    this.afterRender=null;
    this.keyboardInput=null;
    let heading=tabs.find(([name])=>name===page)?.[2]??'Study',back=false,action,nodes;
    try{
      if(page==='dictionary'){heading='Dictionary';nodes=browseList(this,null);}
      else if(page==='my-words'){
        heading='My Words';
        nodes=groupList(this,{onSelect:id=>this.go('group/'+id)});
      }else if(page==='group'){
        back=true;
        const group=this.groups.groups.find(g=>g.id===kind);
        if(kind==='my_group'){
          heading='My Group';
          action=button('⋮',()=>myGroupActions(this),'icon',{'aria-label':'My Group actions'});
          nodes=personalList(this);
        }else{heading=group?.name??'Word group';nodes=browseList(this,group);}
      }else if(page==='word'){
        back=true;heading='Word details';
        const word=kind==='personal'?this.state.words.find(w=>w.id===wordId):
          await this.rpc('entry',Number.isSafeInteger(Number(wordId))?Number(wordId):wordId);
        if(!word)nodes=panel(muted('Couldn’t open this dictionary entry.'));
        else{
          action=kind==='personal'?button('✎',()=>wordEditor(this,word),'icon',{'aria-label':'Edit word'}):
            button(this.personal(word)?'✓':'♡',async()=>{await this.update(s=>copyWord(s,word),false);this.render(true);},
              'icon',{'aria-label':this.personal(word)?'Added to My Group':'Add to My Group'});
          this.componentPath=new Set([...word.chinese]);
          nodes=wordDetails(this,word);
        }
      }else if(page==='component'){
        back=true;heading=kind;
        this.componentPath??=new Set();this.componentPath.add(kind);
        nodes=breakdownPanels(this,{chinese:kind},false);
      }else if(page==='settings'){heading='Settings';back=true;nodes=renderSettings(this);}
      else if(page==='licenses'){heading='Licenses & Attribution';back=true;nodes=licenseList(this);}
      else if(page==='license'){heading='Licenses & Attribution';back=true;nodes=await licenseDetails(kind);}
      else{heading='Study';nodes=await renderStudy(this,options);}
      if(token!==generation)return;
      action??=!back?button('⚙',()=>this.go('settings'),'icon gear',{'aria-label':'Settings'}):null;
      header.replaceChildren(...[
        back?button('‹',()=>this.back(),'icon back',{'aria-label':'Back'}):null,
        el('h1',{},heading),action,
      ].filter(Boolean));
      main.onscroll=null; main.replaceChildren(...[nodes].flat().filter(Boolean));
      main.scrollTop=keepScroll?oldScroll:scroll.get(location.hash)??0;
      this.renderFooter();
      this.afterRender?.();
      if(options.feedback)document.getElementById('study-feedback')?.scrollIntoView({block:'nearest'});
    }catch(error){if(token===generation)main.replaceChildren(panel(title('Couldn’t open this screen'),muted(error.message)));}
  },
};
function makeWorker(){
  const worker=new Worker('./lexicon-worker.js');
  worker.onmessage=({data:{request,value,error}})=>{
    const task=waiting.get(request);
    if(!task)return;
    waiting.delete(request);error?task.reject(Error(error)):task.resolve(value);
  };
  worker.onerror=({message})=>{
    waiting.forEach(task=>task.reject(Error(message||'Dictionary worker unavailable.')));
    waiting.clear();
  };
  return worker;
}
let lastPage=route()[0];
function onRouteChange(){
  if(route()[0]==='word'&&lastPage!=='word')app.wordTab=lastPage==='group'?'my-words':lastPage;
  lastPage=route()[0];
  if(!history.state?.trainer)history.replaceState({trainer:true},'');
  app.showKeyboard=false;
  app.render();
}
window.addEventListener('hashchange',onRouteChange);
if(!location.hash)history.replaceState({trainer:true},'',location.pathname+location.search+'#study');
else history.replaceState({trainer:true,back:history.state?.back??false},'');
const viewport=()=>{
  const h=window.visualViewport?.height;
  if(h)document.documentElement.style.setProperty('--viewport',h+'px');
};
window.visualViewport?.addEventListener('resize',viewport);viewport();
function searchable(queryKey,initialTotal,onInput){
  const input=el('input',{type:'search',class:'search',placeholder:'Chinese, Pinyin or English',
    'aria-label':'Dictionary search',value:queries.get(queryKey)??'',autocapitalize:'none',spellcheck:'false'});
  const counter=muted(initialTotal+' characters');
  function search(){
    queries.set(queryKey,input.value);
    main.scrollTop=0;onInput(input.value,counter);
  }
  input.addEventListener('input',event=>{if(!event.isComposing)search();});
  input.addEventListener('compositionend',search);
  const clear=button('×',()=>{input.value='';search();input.focus();},'icon clear',{'aria-label':'Clear search'});
  return {input,counter,element:el('div',{class:'search-wrap'},input,clear,counter)};
}
function browseList(app,group){
  const id=group?.id??'all',total=group?.count??121792;
  const windowList=el('div',{class:'virtual-list'});
  let active,totalRows=0,last=-1,epoch=0,timer;
  const pageSize=36,rowHeight=80;
  const viewportRows=()=>{
    if(!windowList.isConnected){main.removeEventListener('scroll',viewportRows);return;}
    if(active===undefined)return;
    const first=Math.max(0,Math.floor((main.scrollTop-80)/rowHeight)-7);
    if(first===last)return;
    last=first;
    const handle=active;
    app.rpc('page',handle,first,pageSize).then(rows=>{
      if(!windowList.isConnected||active!==handle||first!==last)return;
      const before=el('div',{style:'height:'+(first*rowHeight)+'px'});
      const after=el('div',{style:'height:'+Math.max(0,(totalRows-first-rows.length)*rowHeight)+'px'});
      windowList.replaceChildren(before,...rows.map(word=>wordRow(app,{...word,source:'dictionary'},()=>app.openWord('dictionary',word.id))),after);
      if(!totalRows)windowList.replaceChildren(el('div',{class:'empty'},title('No results found')));
    }).catch(error=>{windowList.replaceChildren(muted(error.message));});
  };
  function query(text,counter){
    clearTimeout(timer);
    const sequence=++epoch;
    timer=setTimeout(async()=>{
      try{
        const match=await app.rpc('search',group?.id??null,typedPinyin(text,text.length).text);
        if(sequence!==epoch||!windowList.isConnected)return;
        active=match.handle;totalRows=match.total;last=-1;
        counter.textContent=totalRows+' of '+total+' characters';
        viewportRows();
      }catch(error){if(sequence===epoch)windowList.replaceChildren(muted(error.message));}
    },text?100:0);
  }
  const search=searchable(id,total,query);
  windowList.append(muted('Opening dictionary…'));
  requestAnimationFrame(()=>{
    if(!windowList.isConnected)return;
    query(search.input.value,search.counter);
    main.onscroll=viewportRows;
  });
  return [search.element,windowList];
}
function personalList(app){
  const list=el('div');
  function display(value,counter){
    const query=typedPinyin(value,value.length).text; const text=hanKey(query),hasTone=stripTones(text)!==text;
    const rank=w=>{
      const terms=[hanKey(w.chinese),...w.readings.flatMap(r=>[hasTone?pinyinKey(r.pinyin):stripTones(pinyinKey(r.pinyin)),
        ...r.definitions.map(d=>d.toLowerCase().trim())])];
      const pinyin=hasTone?pinyinKey(query):stripTones(pinyinKey(query));
      const match=(part,needle)=>!needle?0:part===needle?3:part.startsWith(needle)?2:part.includes(needle)?1:0;
      return Math.max(...terms.map(part=>Math.max(match(part,text),match(part,pinyin))));
    };
    const words=text?app.state.words.map(w=>[rank(w),w]).filter(([r])=>r).sort((a,b)=>b[0]-a[0]).map(([,w])=>w):app.state.words;
    counter.textContent=words.length+' of '+app.state.words.length+' characters';
    list.replaceChildren(...(words.length?words.map(w=>wordRow(app,w,()=>app.openWord('personal',w.id))):
      [el('div',{class:'empty'},title(text?'No results found':'No words yet'))]));
  }
  const search=searchable('personal',app.state.words.length,display);
  display(search.input.value,search.counter);
  return [search.element,list];
}
function myGroupActions(app){
  const menu=el('dialog',{},title('My Group'),button('Add Word',()=>{menu.close();wordEditor(app);},'text'),
    button('Import CSV',()=>{menu.close();pickFile('.csv,text/csv',async file=>{
      try{
        const {entries,invalid}=parseCSV(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()));
        const dictionaries=new Map();
        const keys=[...new Set(entries.map(entry=>hanKey(entry.chinese)))];
        for(let i=0;i<keys.length;i+=64){
          const batch=keys.slice(i,i+64);
          const found=await app.rpc('keys',batch);
          for(const [key] of found)dictionaries.set(key,{key});
        }
        let summary;
        await app.update(state=>{summary=importRows(state,entries,dictionaries);});
        app.notify('CSV import complete · '+summary.words+' new words · '+summary.readings+' new pronunciations · '+
          summary.translations+' new translations · '+summary.duplicates+' duplicates · '+invalid+' invalid rows');
      }catch(error){app.notify(error.message);}
    });},'text'),
    button('Export CSV',()=>{menu.close();download('hanzi-trainer.csv',exportCSV(app.state.words),'text/csv;charset=utf-8');},'text'),
    button('Clear My Group',async()=>{
      menu.close();
      if(await confirmAction('Clear My Group?','Remove all '+app.state.words.length+' words, including words outside the current search?','Clear group')){
        await app.update(state=>{
          state.words=[];
          for(const key of Object.keys(state.preferred))if(key.startsWith('personal:'))delete state.preferred[key];
          if(state.session?.group==='my_group')state.session=null;
        });
      }
    },'text',{disabled:!app.state.words.length}),
    button('Cancel',()=>menu.close(),'text'));
  menu.addEventListener('close',()=>menu.remove(),{once:true});
  document.body.append(menu);menu.showModal();
}
async function run(){
  if(loaded||refreshing)return;
  refreshing=true;
  try{
    database=await openStore();
    app.state=await database.load();
    const response=await fetch('./data/lexicon/groups.json');
    if(!response.ok)throw Error('Preset groups are unavailable.');
    app.groups=await response.json();
    if(app.state.settings.group!=='my_group'&&!app.groups.groups.some(g=>g.id===app.state.settings.group))
      app.state=await database.update(s=>{s.settings.group='my_group';});
    document.documentElement.dataset.theme=app.state.settings.theme;
    const render=app.render.bind(app);
    app.render=(...args)=>{
      document.documentElement.dataset.theme=app.state.settings.theme;
      document.querySelector('meta[name=theme-color]').content=app.state.settings.theme==='dark'?'#141414':'#f7f7f7';
      return render(...args);
    };
    loaded=true;app.render();
  }catch(error){main.replaceChildren(panel(title('Couldn’t open Hanzi Trainer'),muted(error.message),button('Retry',run)));}
  finally{refreshing=false;}
}
function offlineScreen(status={}){
  const loaded=Number(status.loaded??0),total=Number(status.total??0);
  const percent=total?Math.round(100*loaded/total):0;
  header.replaceChildren(el('h1',{},'Hanzi Trainer'));
  main.replaceChildren(panel(title('Prepare for offline use'),
    muted('Download the complete dictionary, strokes and reference data once.'),
    el('p',{class:'offline-progress'},status.stage??'Application files'),
    el('progress',{value:loaded,max:total||1,'aria-label':'Offline download progress'}),
    muted(bytes(loaded)+' / '+bytes(total)+' · '+percent+'%'),
    status.failed?.length?el('p',{class:'danger'},status.failed.slice(0,4).join(', ')):null,
    status.type==='not-ready'?button('Retry failed downloads',async()=>{
      requestStorage();
      try{await repair();}catch(error){app.notify(error.message);}
    }):null));
}
offlineScreen();
startOffline(data=>{
  if(data.type==='update'){app.updateAvailable=true;if(loaded&&route()[0]==='settings')app.render(true);return;}
  if(data.type==='update-failed'){
    app.updateAvailable=false;
    if(loaded)app.notify('The update could not be prepared. You can keep using this version.');
    return;
  }
  if(data.type==='ready'||data.ready){
    navigator.serviceWorker.ready.then(async()=>{await run();});
    return;
  }
  if(!loaded)offlineScreen(data);
}).catch(error=>offlineScreen({type:'not-ready',failed:[error.message]}));

