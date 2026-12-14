import {el,button,title,muted,panel,confirmAction} from './dom.mjs';
import {current,result,grade,next,makeSession,typedPinyin,tones,MY_GROUP} from './logic.mjs';
import {showHanzi,readingPanel,breakdownPanels,personalMnemonic} from './word-ui.mjs';
import {icon} from './icons.mjs';
const categoryIcons={hsk:'study_cap',topics:'study_grid',essentials:'license_book',frequency:'study_ordered'};
export function groupList(app,{study=false,onSelect}) {
  const block=el('div',{role:study?'radiogroup':undefined,'aria-label':study?'Study group':undefined});
  let expanded=study?app.studyExpanded:app.wordsExpanded;
  const selected=app.state.settings.group;
  function pick(id){if(study){app.studyExpanded=null;}onSelect(id);}
  if(study)block.append(el('p',{class:'caption'},'SELECT GROUP'));
  block.append(
    el('div',{class:'card '+(study&&selected===MY_GROUP?'active':'')},choice('My Group',app.state.words.length,MY_GROUP)));
  if(study)block.append(el('p',{class:'caption'},'PRESET GROUPS'));
  for(const category of app.groups.categories){
    const groups=app.groups.groups.filter(group=>group.category===category.id);
    const chosen=study?groups.find(g=>g.id===selected):null;
    const open=study?expanded===category.id:expanded.has(category.id);
    const header=button(el('div',{class:'row'},icon(categoryIcons[category.id],22,'accent'),
      el('span',{class:'grow'},category.name,chosen&&!open?muted(chosen.name):null),icon('word_chevron',20,open?'chevron-open':'')),()=>{
      if(study)app.studyExpanded=open?null:category.id;
      else if(open)expanded.delete(category.id);else expanded.add(category.id);
      app.render(true);
    },'category',{'aria-expanded':String(open)});
    block.append(el('div',{class:'card '+(chosen?'group-current':'')},header,open?groups.map(g=>choice(g.name,g.count,g.id)):null));
  }
  return block;
  function choice(name,count,id){
    return button(el('div',{class:'row'},id===MY_GROUP?icon('bookmark_add',22,'accent'):null,el('span',{class:'grow'},name,muted(count+' characters')),
      study?el('span',{class:'selection-dot','data-selected':String(selected===id),'aria-hidden':'true'}):icon('word_chevron',20)),()=>pick(id),
    'choice '+(study&&selected===id?'active':''),study?{role:'radio','aria-checked':String(selected===id)}:{});
  }
}
export async function renderStudy(app,{autofocus=false}={}) {
  const session=app.state.session??app.completed;
  if(!session){
    const chosen=app.groups.groups.find(g=>g.id===app.state.settings.group);
    const count=chosen?.count??app.state.words.length;
    return [
      groupList(app,{study:true,onSelect:id=>app.update(s=>{s.settings.group=id;})}),
      panel(muted('Selected group'),el('div',{class:'row'},el('h3',{class:'grow accent'},chosen?.name??'My Group'),el('span',{class:'accent'},'✓')),
        muted(count+' characters')),
      button('Start Study',()=>start(app),'primary',{disabled:!count}),
    ];
  }
  const done=Object.values(session.outcomes),progress=done.length,total=session.queue.length;
  const end=async()=>{
    if(await confirmAction('End this study session?','Ending the session clears its progress and returns to group selection.','End session')){
      app.completed=null;app.showKeyboard=false;
      await app.update(state=>{state.session=null;});
    }
  };
  const top=el('div',{class:'panel progress'},el('div',{class:'row'},
    el('div',{class:'grow'},muted('Total progress'),el('strong',{},progress+' / '+total),'  ',el('span',{class:'muted'},'characters')),
    button('End',end,'secondary compact')),el('progress',{value:progress,max:total||1,'aria-label':'Total progress'}),
    el('div',{class:'row stats'},el('span',{class:'correct'},'Correct '+done.filter(x=>x==='correct').length),
      el('span',{class:'incorrect'},'Incorrect '+done.filter(x=>x==='incorrect').length),
      muted('Skipped '+done.filter(x=>x==='skipped').length)),
    el('div',{class:'row stats'},el('span',{class:'grow muted'},(total-progress)+' characters remaining'),
      muted(Math.round((total?progress/total:0)*100)+'%')));
  if(current(session)===undefined)return [top,panel(title(total?'All characters completed!':'No characters remaining'),
    muted(total?'You’ve practiced all '+total+' characters.':'Choose a group to study again.'),
    el('div',{class:'study-actions'},total?button('Start Again',()=>start(app),'primary'):null,
      button('Choose group',()=>{app.completed=null;app.render();},'secondary choose-group')))];
  const word=session.group===MY_GROUP?app.state.words.find(w=>w.id===current(session)):await app.rpc('entry',current(session),session.group);
  if(!word)return [top,panel(muted('This word is unavailable.'),button('End session',end))];
  const revealed=result(session),hanzi=el('div',{class:'hanzi',lang:'zh'},showHanzi(app,word,{reveal:Boolean(revealed)}));
  const card=el('div',{class:'panel flashcard'},muted('CHINESE → PINYIN'),hanzi,!revealed?muted('Enter the Pinyin'):null);
  if(!revealed){
    const custom=app.state.settings.keyboard==='custom';
    const input=el('input',{value:session.draft,placeholder:'Enter the Pinyin','aria-label':'Pinyin',class:'answer',
      autocapitalize:'none',autocomplete:'off',spellcheck:'false',inputmode:custom?'none':undefined});
    const saveDraft=()=>{
      const value=input.value;
      app.update(s=>{
        if(s.session?.id===session.id&&current(s.session)===word.id&&!result(s.session))s.session.draft=value;
      },false);
      check.disabled=!value.trim();
    };
    const normalize=()=>{
      const {text,selection}=typedPinyin(input.value,input.selectionStart);
      if(text!==input.value){input.value=text;input.setSelectionRange(selection,selection);}
      saveDraft();
    };
    const submit=async skip=>{
      await app.update(state=>{
        if(state.session?.id!==session.id||current(state.session)!==word.id)return;
        state.session=grade({...state.session,draft:input.value},word,skip);
      },false);
      input.blur();app.showKeyboard=false;app.render(false,{feedback:true});
    };
    const check=button('Check answer',()=>submit(false),'primary',{disabled:!input.value.trim()});
    const skip=button('Skip',()=>submit(true));
    input.addEventListener('input',event=>{if(!event.isComposing)normalize();});
    input.addEventListener('compositionend',normalize);
    input.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing&&input.value.trim()){e.preventDefault();submit(false);}});
    if(custom){
      input.addEventListener('focus',()=>{app.showKeyboard=true;app.keyboardInput=input;app.renderFooter();});
      input.addEventListener('click',()=>{app.showKeyboard=true;app.keyboardInput=input;app.renderFooter();});
      app.keyboardInput=input;
    }
    if(autofocus&&custom)app.afterRender=()=>input.focus({preventScroll:true});
    return [top,card,el('label',{class:'field'},'Pinyin',input),el('div',{class:'row'},check,skip)];
  }
  const label={correct:'✓ Correct!',incorrect:'✕ Incorrect',skipped:'Skipped'}[revealed];
  const outcome=el('div',{class:'panel '+revealed,id:'study-feedback'},el('h3',{},label),
    revealed==='skipped'?muted('No answer submitted'):[muted('Your answer'),el('div',{class:'row answer-value'},
      el('span',{class:'grow'},session.answer),el('span',{'aria-hidden':'true'},revealed==='correct'?'✓':'✕'))]);
  return [top,card,outcome,readingPanel(app,word,()=>hanzi.replaceChildren(showHanzi(app,word))),
    el('div',{class:'study-reveal'},breakdownPanels(app,word,true),el('div',{class:'study-actions'},
      personalMnemonic(app,word),button('Continue',async()=>{
      await app.update(state=>{
        if(state.session?.id!==session.id||current(state.session)!==word.id)return;
        const advanced=next(state.session);
        if(current(advanced)===undefined){app.completed=advanced;state.session=null;}
        else state.session=advanced;
      },false);
      app.render(false,{autofocus:true});
    },'primary')))];
}
async function start(app){
  if(app.starting)return;
  app.starting=true;
  try{
    const group=app.state.settings.group,
      ids=group===MY_GROUP?app.state.words.map(w=>w.id):await app.rpc('queue',group);
    if(!ids.length)return;
    app.completed=null;
    await app.update(s=>{s.session=makeSession(group,ids);},false);
    app.render(false,{autofocus:true});
  }catch(error){app.notify(error.message+' Select Start Study to retry.');}
  finally{app.starting=false;}
}
export function keyboard(app,input){
  const block=el('div',{class:'keyboard','aria-label':'Custom Pinyin Keyboard'});
  let popup=null;
  function type(text,back=false){
    const start=input.selectionStart,end=input.selectionEnd;
    let left=start;
    if(back&&left===end&&left>0){
      const parts=[...new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(input.value.slice(0,left))];
      left=parts.at(-1)?.index??0;
    }
    input.setRangeText(text,left,end,'end');
    input.dispatchEvent(new Event('input',{bubbles:true}));
  }
  function showPopup(key,node){
    popup?.remove();
    const box=node.getBoundingClientRect();
    const left=Math.max(2,Math.min(innerWidth-178,box.x+box.width/2-88));
    popup=el('div',{class:'tone-popup',style:'left:'+left+'px;top:'+Math.max(4,box.y-50)+'px'},
      [...tones[key]].map((tone,i)=>button(tone,()=>{type(tone);popup?.remove();popup=null;},'',{'aria-label':key+', tone '+(i+1)})));
    document.body.append(popup);
  }
  function key(label,value=label,{back=false,action,style=''}={}){
    const node=button(back?icon('keyboard_backspace',22):label==='Hide keyboard'?icon('keyboard_hide',22):label,()=>{},style,{'aria-label':back?'Backspace':label});
    let held=false,selected=-1,timer,repeat,active=false;
    const clear=()=>{clearTimeout(timer);clearInterval(repeat);active=false;};
    node.addEventListener('pointerdown',event=>{
      if(!event.isPrimary)return;
      event.preventDefault();
      popup?.remove();popup=null;
      active=true;held=false;selected=-1;
      node.setPointerCapture(event.pointerId);
      if(tones[value])timer=setTimeout(()=>{if(active){held=true;showPopup(value,node);}},350);
      if(back)timer=setTimeout(()=>{held=true;type('',true);repeat=setInterval(()=>type('',true),65);},350);
    });
    function choice(event){
      if(!popup)return -1;
      return [...popup.children].findIndex(x=>{
        const r=x.getBoundingClientRect();
        return event.clientX>=r.left&&event.clientX<=r.right&&event.clientY>=r.top&&event.clientY<=r.bottom;
      });
    }
    node.addEventListener('pointermove',event=>{
      if(!active||!held||!popup)return;
      selected=choice(event);
      [...popup.children].forEach((item,i)=>item.classList.toggle('active',i===selected));
    });
    node.addEventListener('pointerup',event=>{
      if(!active)return;
      const box=node.getBoundingClientRect(),inside=event.clientX>=box.left&&event.clientX<=box.right&&event.clientY>=box.top&&event.clientY<=box.bottom;
      if(popup&&choice(event)>=0)type(tones[value][choice(event)]);
      else if(inside&&(!held||tones[value])){if(action)action();else type(back?'':value,back);}
      clear();popup?.remove();popup=null;
    });
    node.addEventListener('pointercancel',()=>{clear();popup?.remove();popup=null;});
    node.addEventListener('click',event=>{if(event.detail===0){if(action)action();else type(back?'':value,back);}});
    if(tones[value])node.addEventListener('contextmenu',event=>event.preventDefault());
    return node;
  }
  for(const row of ['qwertyuiop','asdfghjkl','üzxcvbnm'])block.append(el('div',{class:'keys'},[...row].map(c=>key(c)),
    row[0]==='ü'?key('⌫','',{back:true}):null));
  block.append(el('div',{class:'keys'},key('Hide keyboard','',{action:()=>{
    app.showKeyboard=false;app.renderFooter();
  }}),key('Space',' ',{style:'space'}),key("'")));
  return block;
}
