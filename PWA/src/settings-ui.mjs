import {el,button,title,muted,panel,download,pickFile,confirmAction} from './dom.mjs';
import {showHanzi,showPinyin} from './word-ui.mjs';
import {installApp,offlineCheck,repair,checkUpdate,applyUpdate,requestStorage} from './offline.mjs';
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
  return licenses.map(([name],index)=>button(el('div',{class:'row'},el('span',{class:'grow'},name),'›'),
    ()=>app.go('license/'+index),'category card'));
}
export async function licenseDetails(index){
  const [name,...files]=licenses[Number(index)]??[];
  if(!name)return panel(muted('License not found.'));
  const output=[];
  for(const file of files){
    const response=await fetch('./'+(file.startsWith('data/')||file.startsWith('vendor/')?file:'data/'+file));
    if(response.ok)output.push(el('pre',{class:'note'},await response.text()));
  }
  return panel(title(name),output);
}
export function renderSettings(app){
  const settings=app.state.settings;
  const set=(key,value)=>app.update(state=>{state.settings[key]=value;},true,true);
  const label=el('p',{class:'muted'});
  const showStatus=info=>{
    if(info.ready)label.textContent='Ready for offline use · '+info.version+' · '+bytes(info.loaded);
    else label.textContent=(info.failed?.length??0)+' missing or damaged resources · '+bytes(info.loaded);
  };
  offlineCheck().then(showStatus).catch(error=>{label.textContent=error.message;});
  const busy=(action)=>async event=>{
    const button=event.currentTarget;
    button.disabled=true;
    try{await action();}
    catch(error){app.notify(error.message);}
    finally{button.disabled=false;}
  };
  const actions=[
    button('Download missing resources',busy(async()=>{
      label.textContent='Checking and preparing offline resources…';
      await repair();showStatus(await offlineCheck());
    }),'text'),
    button('Check offline resources',busy(async()=>{
      label.textContent='Verifying local files…';
      const info=await offlineCheck(true);showStatus(info);
      if(info.failed.length)app.notify(info.failed.slice(0,4).join(', ')+(info.failed.length>4?'…':''));
    }),'text'),
    button('Retry failed downloads',busy(async()=>{await repair();showStatus(await offlineCheck());}),'text'),
  ];
  const sample={chinese:'中国',readings:[{pinyin:'zhōng guó'}]};
  const option=(name,key,value)=>el('label',{class:'option'},el('input',{type:'radio',name:key,value,
    checked:settings[key]===value,onChange:()=>set(key,value)}),name);
  return [
    el('p',{class:'caption'},'Appearance'),
    panel(title('Theme'),el('div',{class:'segment'},['light','dark'].map(theme=>
      button(theme==='light'?'Light':'Dark',()=>set('theme',theme),'',{'aria-pressed':String(settings.theme===theme)})))),
    panel(title('Tone colors'),[['Off','off'],['Pinyin only','pinyin'],['Hanzi only','hanzi'],['Hanzi & Pinyin','both']]
      .map(([name,value])=>option(name,'tones',value)),el('div',{class:'panel headword'},
        el('div',{class:'hanzi',lang:'zh'},showHanzi(app,sample)),el('div',{class:'pinyin'},showPinyin(app,'zhōng guó')),muted('Preview'))),
    el('p',{class:'caption'},'Keyboard'),
    panel(title('Keyboard type'),option('Custom Pinyin Keyboard','keyboard','custom'),option('System Keyboard','keyboard','system')),
    el('p',{class:'caption'},'Information'),
    panel(title('About'),muted('Hanzi Trainer'),muted('Version 2.6.2 · Web')),
    button('Licenses & Attribution  ›',()=>app.go('licenses'),'secondary'),
    el('p',{class:'caption'},'Offline and installation'),
    panel(title('Offline resources'),label,actions),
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
          await app.update(state=>Object.assign(state,restored),false);
          app.go('study');
          app.notify('Backup restored.');
        }catch(error){app.notify(error.message);}
      }),'text')),
  ];
}
