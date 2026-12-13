import {el,button,panel,title,muted,confirmAction,pickFile,download} from './dom.mjs';
import {openStore,copyWord,importRows} from './storage.mjs';
import {hanKey,pinyinKey,stripTones,typedPinyin,parseCSV,exportCSV} from './logic.mjs';
import {wordRow,wordDetails,wordEditor,breakdownPanels} from './word-ui.mjs';
import {groupList,renderStudy,keyboard} from './study-ui.mjs';
import {renderSettings,licenseList,licenseDetails} from './settings-ui.mjs';
import {startOffline,waitForController,reportDecodeError} from './offline.mjs';
import {createInitialSetup} from './initial-setup.mjs';
import groups from '../data/lexicon/groups.json';
import {icon} from './icons.mjs';
const main=document.querySelector('main'), header=document.querySelector('header'), bottom=document.querySelector('footer');
const toast=document.querySelector('#toast');
const tabs=[['study','学','Study'],['my-words','词','My Words'],['dictionary','典','Dictionary']];
const route=()=>(location.hash.slice(1)||'study').split('/').map(decodeURIComponent);
let database,worker,loaded=false,refreshing=false,generation=0,request=0,toastTimer,studyStart=0;
const waiting=new Map(), queries=new Map(), scroll=new Map();
let renderedRoute,stopSetupTheme;
history.scrollRestoration='manual';
const app={
  state:null, groups, knownKeys:new Map(), completed:null, studyExpanded:null, wordsExpanded:new Set(),
  showKeyboard:false, keyboardInput:null, afterRender:null,
  go(path){
    if(location.hash==='#'+path){this.render();return;}
    this.showKeyboard=false;
    history.pushState({trainer:true,back:true},'', '#'+path);
    onRouteChange();
  },
  back(){
    if(history.state?.back){history.back();return;}
    const [page,kind,,group]=route();
    const parent=page==='group'?'my-words':page==='word'?
      (group?'group/'+encodeURIComponent(group):kind==='personal'?'group/my_group':'dictionary'):
      page==='license'?'licenses':['licenses','settings'].includes(page)&&kind?'settings':page==='licenses'?'settings':'study';
    this.go(parent);
  },
  personal(word){return this.state.words.find(w=>w.key===word.key);},
  openWord(kind,id,group){this.go('word/'+kind+'/'+encodeURIComponent(id)+(group?'/'+encodeURIComponent(group):''));},
  openComponent(ch){if(!this.componentPath?.has(ch))this.go('component/'+encodeURIComponent(ch));},
  async rpc(method,...args){
    await waitForController();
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
    bottom.replaceChildren(...(keeb?[nav,keeb]:[nav]));
  },
  async render(keepScroll=false,options={}){
    if(!loaded)return;
    const token=++generation, oldScroll=main.scrollTop;
    if(renderedRoute&&renderedRoute!==location.hash){scroll.set(renderedRoute,oldScroll);renderedRoute=null;}
    const restoreTop=keepScroll?oldScroll:scroll.get(location.hash)??0;
    const [page,kind,wordId,wordGroup]=route();
    this.afterRender=null;
    this.keyboardInput=null;
    let heading=tabs.find(([name])=>name===page)?.[2]??'Study',back=false,action,nodes;
    const setHeader=()=>{
      const gear=button(icon('settings',19),()=>this.go('settings'),'icon gear',{'aria-label':'Settings'});
      header.replaceChildren(...[
        back?button(icon('word_back'),()=>this.back(),'icon back',{'aria-label':'Back'}):null,
        el('h1',{},heading),action??(!back?gear:null),
      ].filter(Boolean));
    };
    this.renderFooter();
    try{
      if(page==='dictionary'){heading='Dictionary';nodes=browseList(this,null,restoreTop);}
      else if(page==='my-words'){
        heading='My Words';
        nodes=groupList(this,{onSelect:id=>this.go('group/'+id)});
      }else if(page==='group'){
        back=true;
        const group=this.groups.groups.find(g=>g.id===kind);
        if(kind==='my_group'){
          heading='My Group';
          action=button(icon('more'),()=>myGroupActions(this),'icon',{'aria-label':'My Group actions'});
          nodes=personalList(this);
        }else{heading=group?.name??'Word group';nodes=browseList(this,group,restoreTop);}
      }else if(page==='word'){
        back=true;heading='Word details';setHeader();
        const word=kind==='personal'?this.state.words.find(w=>w.id===wordId):
          await this.rpc('entry',Number.isSafeInteger(Number(wordId))?Number(wordId):wordId,wordGroup);
        if(!word)nodes=panel(muted('Couldn’t open this dictionary entry.'));
        else{
          action=kind==='personal'?button(icon('word_edit'),()=>wordEditor(this,word),'icon',{'aria-label':'Edit word'}):
            button(icon(this.personal(word)?'bookmark_added':'bookmark_add'),async()=>{await this.update(s=>copyWord(s,word),false);this.render(true);},
              'icon',{'aria-label':this.personal(word)?'Added to My Group':'Add to My Group'});
          this.componentPath=new Set([...word.chinese]);
          nodes=wordDetails(this,word);
        }
      }else if(page==='component'){
        back=true;heading=kind;
        this.componentPath??=new Set();this.componentPath.add(kind);
        nodes=breakdownPanels(this,{chinese:kind},false);
      }else if(page==='settings'){
        heading='Settings';back=true;nodes=renderSettings(this);
        if(kind==='offline')this.afterRender=()=>document.getElementById('offline-resources')?.scrollIntoView();
      }
      else if(page==='licenses'){heading='Licenses & Attribution';back=true;nodes=licenseList(this);}
      else if(page==='license'){heading='Licenses & Attribution';back=true;setHeader();nodes=await licenseDetails(kind);}
      else{heading='Study';setHeader();nodes=await renderStudy(this,options);}
      if(token!==generation)return;
      setHeader();
      main.onscroll=null; main.replaceChildren(...[nodes].flat().filter(Boolean));
      main.scrollTop=restoreTop;
      renderedRoute=location.hash;
      this.renderFooter();
      this.afterRender?.();
      if(options.feedback)document.getElementById('study-feedback')?.scrollIntoView({block:'nearest'});
    }catch(error){if(token===generation){setHeader();main.replaceChildren(panel(title('Couldn’t open this screen'),muted(error.message),button('Retry',()=>this.render())));}}
  },
};
function resetWorker(){worker=undefined;}
function makeWorker(){
  const worker=new Worker('./lexicon-worker.js');
  worker.onmessage=({data:{request,value,error,decodeFailure}})=>{
    if(decodeFailure){reportDecodeError(decodeFailure.path,{message:decodeFailure.error});return;}
    const task=waiting.get(request);
    if(!task)return;
    waiting.delete(request);
    if(error){task.reject(Error(error));return;}
    if(value?.source==='dictionary')app.knownKeys.set(value.key,value);
    task.resolve(value);
  };
  worker.onerror=({message})=>{
    worker.terminate();
    resetWorker();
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
  document.documentElement.classList.toggle('system-keyboard',Boolean(h&&innerHeight-h>100));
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
  const clear=button(icon('clear_search'),()=>{input.value='';search();input.focus();},'icon clear',{'aria-label':'Clear search'});
  return {input,counter,element:el('div',{class:'search-wrap'},el('div',{class:'search-field'},icon('search',21,'search-icon'),input,clear),counter)};
}
function browseList(app,group,restoreTop){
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
      windowList.replaceChildren(before,...rows.map(word=>wordRow(app,{...word,source:'dictionary'},()=>app.openWord('dictionary',word.id,group?.id))),after);
      if(!totalRows)windowList.replaceChildren(el('div',{class:'empty'},title('No results found')));
    }).catch(error=>{windowList.replaceChildren(muted(error.message),button('Retry',()=>query(search.input.value,search.counter)));});
  };
  function query(text,counter,top=0){
    clearTimeout(timer);
    const sequence=++epoch;
    timer=setTimeout(async()=>{
      try{
        const match=await app.rpc('search',group?.id??null,typedPinyin(text,text.length).text);
        if(sequence!==epoch||!windowList.isConnected)return;
        active=match.handle;totalRows=match.total;last=-1;
        counter.textContent=totalRows+' of '+total+' characters';
        windowList.replaceChildren(el('div',{style:'height:'+(totalRows*rowHeight)+'px'}));
        main.scrollTop=top;
        viewportRows();
      }catch(error){if(sequence===epoch)windowList.replaceChildren(muted(error.message),button('Retry',()=>query(search.input.value,search.counter)));}
    },text?100:0);
  }
  const search=searchable(id,total,query);
  requestAnimationFrame(()=>{
    if(!windowList.isConnected)return;
    query(search.input.value,search.counter,restoreTop);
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
          const found=await app.rpc('keys',batch).catch(()=>[]);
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
    document.documentElement.dataset.theme=app.state.settings.theme;
    const previous=await database.setupState();
    if(previous==='complete'||previous==='legacy'){
      if(previous==='legacy')await database.setSetup('complete');
      await openApp();
      void startOffline().catch(()=>{});
      return;
    }
    const setup=createInitialSetup(async()=>{
      const status=await startOffline();
      if(!status)throw Error('Offline support is unavailable');
      const marker=await database.setupState();
      if(marker==='complete'||marker==='new'&&(status.ready||status.previousReady)){
        await database.setSetup('complete');
        await openApp();
        return;
      }
      await database.setSetup('pending');
      return status;
    },async()=>{
      await database.setSetup('complete');
      await openApp();
    });
    document.body.dataset.initialSetup='';
    const preferredTheme=matchMedia('(prefers-color-scheme: light)');
    const syncSetupTheme=()=>{document.documentElement.dataset.theme=preferredTheme.matches?'light':'dark';};
    syncSetupTheme();
    preferredTheme.addEventListener('change',syncSetupTheme);
    stopSetupTheme=()=>preferredTheme.removeEventListener('change',syncSetupTheme);
    main.replaceChildren(setup.screen);
    void setup.begin();
  }catch(error){main.replaceChildren(panel(title('Couldn’t open Hanzi Trainer'),muted(error.message),button('Retry',run)));}
  finally{refreshing=false;}
}
async function openApp(){
    app.state=await database.load();
    stopSetupTheme?.();
    stopSetupTheme=undefined;
    delete document.body.dataset.initialSetup;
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
}
void run();
