import {el,button,title,muted,panel,download,pickFile,confirmAction} from './dom.mjs';
import {showHanzi,showPinyin} from './word-ui.mjs';
import {installApp,offlineCheck,offlineCommand,checkUpdate,applyUpdate,requestStorage,fetchResource} from './offline.mjs';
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
function offlineResources(app){
  const label=muted('');
  const stage=muted('');
  const transfer=muted('');
  const progress=el('progress',{value:0,max:1,'aria-label':'Offline download progress'});
  const list=el('ul',{class:'resource-list'});
  const files=el('details',{},el('summary',{},'Resource status'),list);
  let sample, busy=false, latest;
  const updateList=()=>{
    if(!files.open||!latest)return;
    list.replaceChildren(...latest.items.map(item=>el('li',{},el('span',{},item.path),el('strong',{},item.status))));
  };
  files.addEventListener('toggle',updateList);
  const control=(name,action)=>button(name,async()=>{
    busy=true;
    try{show(await action());}
    catch(error){label.textContent=error.message;}
    finally{busy=false;}
  },'text');
  const start=control('Download offline resources',()=>{
    requestStorage();
    return offlineCommand('DOWNLOAD');
  });
  const pause=control('Pause',()=>offlineCommand('PAUSE'));
  const resume=control('Resume',()=>offlineCommand('DOWNLOAD'));
  const cancel=control('Cancel',()=>offlineCommand('CANCEL'));
  const retry=control('Retry failed downloads',()=>offlineCommand('DOWNLOAD'));
  const check=control('Check offline resources',()=>offlineCheck(true));
  const diagnostics=button('Copy diagnostics',()=>copyDiagnostics(app),'text');
  const card=panel(title('Offline resources'),label,progress,stage,transfer,
    el('div',{class:'offline-actions'},start,pause,resume,cancel,retry,check,diagnostics),files);
  card.id='offline-resources';
  function show(info){
    latest=info;
    const active=info.state==='downloading', paused=info.state==='paused';
    const failed=info.items.filter(item=>item.status==='Failed').length;
    const stages=[...new Set(info.items.filter(item=>item.status==='Downloading').map(item=>item.stage))];
    const now=performance.now();
    const speed=sample&&now>sample.time?Math.max(0,(info.downloaded-sample.bytes)*1000/(now-sample.time)):0;
    sample={time:now,bytes:info.downloaded};
    label.textContent=info.ready?'Ready for offline use · '+info.version:paused?'Paused':failed?failed+' resources could not be downloaded':'Available to download';
    progress.max=info.total||1;progress.value=info.loaded;
    stage.textContent=stages.join(' · ')||(!info.ready&&active?'Checking local resources':'');
    transfer.textContent=bytes(info.loaded)+' / '+bytes(info.total)+' · '+Math.floor(100*info.loaded/(info.total||1))+'%'+
      (active?' · '+Math.round(speed/1024)+' KiB/s':'');
    start.hidden=active||paused||info.ready;
    pause.hidden=!active;resume.hidden=!paused;cancel.hidden=!active&&!paused;retry.hidden=!failed||active||paused;
    updateList();
  }
  for(const action of [pause,resume,cancel,retry])action.hidden=true;
  const refresh=async()=>{
    if(!card.isConnected)return;
    try{if(!busy){const info=await offlineCheck();if(!busy)show(info);}}
    catch(error){label.textContent=error.message;}
    finally{if(card.isConnected)setTimeout(refresh,850);}
  };
  requestAnimationFrame(refresh);
  return card;
}
async function copyDiagnostics(app){
  let report;
  try{report=await offlineCommand('DIAGNOSTICS');}
  catch(error){report={error:error.message};}
  if(!report?.workerVersion&&!report?.error)report={error:'The active service worker has no diagnostics yet. Apply the prepared update and reopen Settings.'};
  const page=new URL(location.href);
  page.hash='';page.search='';
  const text=JSON.stringify({appVersion:'2.6.2',address:page.href,...report},null,2);
  try{
    await navigator.clipboard.writeText(text);
    app.notify('Diagnostics copied.');
  }catch{
    const field=el('textarea',{readonly:true,rows:12,value:text,'aria-label':'Resource diagnostics'});
    const dialog=el('dialog',{},title('Resource diagnostics'),field,
      button('Close',()=>dialog.close(),'text'));
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    document.body.append(dialog);dialog.showModal();field.select();
  }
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
    offlineResources(app),
    panel(title('Install'),button('Install Hanzi Trainer',busy(async()=>{
      await requestStorage();const instructions=await installApp();if(instructions)app.notify(instructions);
    }))),
    panel(title('Updates'),button('Check for updates',busy(async()=>{
      const found=await checkUpdate();app.notify(found?'Preparing or ready to apply.':'You’re up to date.');
    })),app.updateAvailable?button('Apply prepared update',()=>{
      if(app.state.session||document.querySelector('dialog[open]')){app.notify('Finish the current Study session or close the editor before applying the update.');return;}
      if(!applyUpdate())app.notify('The update is still preparing.');
    },'text'):null),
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
