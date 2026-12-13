import {el,button,title,muted,panel,download,pickFile,confirmAction} from './dom.mjs';
import {showHanzi,showPinyin} from './word-ui.mjs';
import {installApp,offlineCheck,offlineCommand,checkUpdate,applyUpdate,updateEvents,updateState,requestStorage,fetchResource} from './offline.mjs';
import {icon} from './icons.mjs';
import {writeBackup,readBackup} from './storage.mjs';
export const bytes=size=>new Intl.NumberFormat('en',{maximumFractionDigits:1}).format((size??0)/1048576)+' MB';
const licenses=[
  ['CC-CEDICT','data/lexicon/NOTICES.txt','licenses/CC-BY-SA-4.0.txt'],
  ['Hanzi Writer','data/stroke-order/licenses/HANZI-WRITER-MIT.txt','stroke-order/licenses/HANZI-WRITER-COPYING.md'],
  ['Hanzi Writer Data','data/stroke-order/licenses/ARPHICPL.TXT','stroke-order/licenses/ARPHICPL-zh-CN.txt','stroke-order/licenses/ARPHICPL-zh-TW.txt'],
  ['Make Me a Hanzi','data/character-breakdown/COPYING.txt','character-breakdown/LGPL.txt','character-breakdown/GPL.txt'],
  ['HSK Vocabulary','data/lexicon/NOTICES.txt'],
  ['SUBTLEX-CH','data/lexicon/NOTICES.txt'],
  ['SQLite browser runtime','vendor/LICENSE'],
];
export function licenseList(app){
  return licenses.map(([name],index)=>button(el('div',{class:'row'},el('span',{class:'grow'},name),icon('word_chevron')),
    ()=>app.go('license/'+index),'category card'));
}
export async function licenseDetails(index){
  const [name,...files]=licenses[Number(index)]??[];
  if(!name)return panel(muted('License not found.'));
  const output=[];
  for(const file of files){
    const response=await fetchResource('./'+(file.startsWith('data/')||file.startsWith('vendor/')?file:'data/'+file));
    if(response.ok)output.push(el('pre',{class:'note'},await response.text()));
  }
  return panel(title(name),output);
}
function offlineResources(){
  const label=muted('Checking saved resources…');
  label.setAttribute('role','status');
  const transfer=muted('');
  const progress=el('progress',{value:0,max:1,'aria-label':'Offline download progress'});
  let current,operation,revision=0,error='';
  function show(){
    const downloading=operation==='download'||current?.state==='downloading';
    const checking=operation==='check';
    const ready=current?.ready===true;
    label.textContent=downloading?'Downloading resources…':checking?'Checking offline resources…':
      error||(ready?'Ready for offline use':current?'Available to download':'Checking saved resources…');
    if(current){
      const total=Number.isFinite(current.total)?Math.max(0,current.total):0;
      const loaded=Number.isFinite(current.loaded)?Math.max(0,Math.min(current.loaded,total)):0;
      progress.max=total||1;
      progress.value=loaded;
      const percent=total?Math.floor(100*loaded/total):0;
      transfer.textContent=bytes(loaded)+' / '+bytes(total)+' · '+percent+'%';
    }
    start.disabled=!current||ready||downloading||checking;
    check.disabled=downloading||checking;
  }
  async function act(kind,action){
    if(operation)return;
    ++revision;operation=kind;error='';show();
    try{current=await action();}
    catch{error=kind==='download'?'Could not start the download. Try again.':'Could not check offline resources. Try again.';}
    finally{operation=null;show();}
  }
  const start=button('Download resources',()=>act('download',()=>{
    requestStorage();
    return offlineCommand('DOWNLOAD');
  }),'secondary');
  const check=button('Check offline resources',()=>act('check',()=>offlineCheck(true)),'secondary');
  const card=panel(title('Offline resources'),label,progress,transfer,el('div',{class:'offline-actions'},start,check));
  card.id='offline-resources';
  show();
  const refresh=async()=>{
    if(!card.isConnected)return;
    const token=revision;
    try{
      if(!operation){
        const info=await offlineCheck();
        if(token===revision&&!operation){
          const wasDownloading=current?.state==='downloading';
          current=info;
          if(error==='Offline resources are temporarily unavailable.')error='';
          if(!info.ready&&(info.state==='paused'||wasDownloading&&info.state==='idle'&&info.items.some(item=>item.status==='Failed')))
            error='Download incomplete. Try again to get the remaining resources.';
          else if(info.ready)error='';
          show();
        }
      }
    }catch{
      if(token===revision&&!operation){error='Offline resources are temporarily unavailable.';show();}
    }finally{if(card.isConnected)setTimeout(refresh,650);}
  };
  requestAnimationFrame(refresh);
  return card;
}

let updateView;
updateEvents.addEventListener('change',()=>updateView?.());
function updatesPanel(app){
  const labels={idle:'Check for updates',checking:'Checking for updates...',preparing:'Preparing update...',
    ready:'Apply update',applying:'Applying update...'};
  const action=button('',()=>{
    if(updateState.phase==='idle'){checkUpdate();return;}
    if(app.state.session||document.querySelector('dialog[open]')){
      app.notify('Finish the current Study session or close the editor before applying the update.');
      return;
    }
    applyUpdate();
  });
  const progress=el('progress',{hidden:true,'aria-label':'Update preparation'});
  const message=muted('');
  message.setAttribute('role','status');
  updateView=()=>{
    const {phase,message:notice}=updateState;
    action.textContent=labels[phase];
    action.disabled=phase!=='idle'&&phase!=='ready';
    action.className=phase==='ready'?'primary':'secondary';
    progress.hidden=phase!=='preparing';
    message.textContent=notice;
  };
  updateView();
  return panel(title('Updates'),action,progress,message);
}

export function renderSettings(app){
  const settings=app.state.settings;
  const set=(key,value)=>app.update(state=>{state.settings[key]=value;},true,true);
  const busy=(action)=>async event=>{
    const button=event.currentTarget;
    button.disabled=true;
    try{await action();}
    catch(error){app.notify(error.message);}
    finally{button.disabled=false;}
  };
  const sample={chinese:'中国',readings:[{pinyin:'zhōng guó'}]};
  const option=(name,key,value)=>el('label',{class:'option'},el('input',{type:'radio',name:key,value,
    checked:settings[key]===value,onChange:()=>set(key,value)}),name);
  return [
    el('p',{class:'caption'},'Appearance'),
    panel(el('h2',{class:'row'},icon('appearance',20),'Theme'),el('div',{class:'segment'},['light','dark'].map(theme=>
      button(theme==='light'?'Light':'Dark',()=>set('theme',theme),'',{'aria-pressed':String(settings.theme===theme)})))),
    panel(title('Tone colors'),[['Off','off'],['Pinyin only','pinyin'],['Hanzi only','hanzi'],['Hanzi & Pinyin','both']]
      .map(([name,value])=>option(name,'tones',value)),el('div',{class:'panel headword'},
        el('div',{class:'hanzi',lang:'zh'},showHanzi(app,sample)),el('div',{class:'pinyin'},showPinyin(app,'zhōng guó')),muted('Preview'))),
    el('p',{class:'caption'},'Keyboard'),
    panel(title('Keyboard type'),option('Custom Pinyin Keyboard','keyboard','custom'),option('System Keyboard','keyboard','system')),
    el('p',{class:'caption'},'Information'),
    panel(el('h2',{class:'row'},icon('dictionary_info',20),'About'),muted('Hanzi Trainer'),muted('Version 2.6.2 · Web')),
    button(el('span',{class:'row'},icon('license_book',20),el('span',{class:'grow'},'Licenses & Attribution'),icon('word_chevron',18)),()=>app.go('licenses'),'secondary'),
    el('p',{class:'caption'},'Offline and installation'),
    offlineResources(),
    panel(title('Install'),button('Install Hanzi Trainer',busy(async()=>{
      await requestStorage();const instructions=await installApp();if(instructions)app.notify(instructions);
    }))),
    updatesPanel(app),
    panel(title('Backup & Restore'),button('Export backup',()=>download('hanzi-trainer-backup.json',writeBackup(app.state),'application/json')),
      button('Restore backup',()=>pickFile('.json,application/json',async file=>{
        try{
          const restored=readBackup(await file.text());
          if(restored.settings.group!=='my_group'&&!app.groups.groups.some(g=>g.id===restored.settings.group))restored.settings.group='my_group';
          if(restored.session?.group!=='my_group'&&restored.session){
            const available=new Set(await app.rpc('queue',restored.session.group));
            if(restored.session.queue.some(id=>!available.has(id)))throw Error('The saved Study group no longer contains a word in this backup.');
          }
          if(!await confirmAction('Restore backup?','This replaces local words, settings and progress with the selected backup.','Restore'))return;
          app.completed=null;
          await app.update(state=>{
            const offlineTipShown=state.settings.offlineTipShown;
            Object.assign(state,restored);
            state.settings.offlineTipShown=offlineTipShown;
          },false);
          app.go('study');
          app.notify('Backup restored.');
        }catch(error){app.notify(error.message);}
      }),'text')),
  ];
}
