import {el,button,panel,title,muted,dialog,confirmAction,formatSpans} from './dom.mjs';
import {hanKey,pinyinKey,numberedPinyin,typedPinyin,meanings,hanziSpans,pinyinSpans,tones} from './logic.mjs';
import {icon} from './icons.mjs';
import {identify,saveWord,copyWord,deleteWord} from './storage.mjs';
import {hanCharacters,characters,partsFor,strokes} from './graphics.mjs';
const joinReadings=word=>word.readings.map(r=>r.pinyin).join(' / ');
const first=text=>text?.split(';')[0]??'';
const short=text=>{const chars=[...text];return chars.length>4?chars.slice(0,4).join('')+'…':text;};
const dictionaryId=word=>word.source==='dictionary'?'dictionary:'+word.key:identify(word);
const svg=(name,attrs={})=>{
  const node=document.createElementNS('http://www.w3.org/2000/svg',name);
  for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v);
  return node;
};
export function showHanzi(app,word,{size=word.chinese,reveal=true}={}){
  const settings=app.state.settings;
  const preferred=app.state.preferred[dictionaryId(word)];
  const pinyin=word.pinyin??joinReadings(word);
  return reveal&&['hanzi','both'].includes(settings.tones)?
    formatSpans(size,hanziSpans(word.chinese,pinyin,preferred).filter(span=>span.end<=(size.endsWith('…')?size.length-1:size.length))):[size];
}
export const showPinyin=(app,text)=>['pinyin','both'].includes(app.state.settings.tones)
  ?formatSpans(text,pinyinSpans(text)):[text];
export function wordRow(app,word,onOpen){
  const pinyin=word.pinyin??joinReadings(word);
  const english=word.english??word.readings.flatMap(r=>r.definitions).join('; ');
  return button([
    el('div',{class:'hanzi',lang:'zh'},showHanzi(app,word,{size:short(word.chinese)})),
    el('div',{class:'short'},el('div',{class:'pinyin'},showPinyin(app,pinyin)),
      el('div',{},english.length>60?english.slice(0,59).replace(/[ ;,]+$/u,'')+'…':english)),
    icon('word_chevron',20,'chevron'),
  ],onOpen,'word-row');
}
function linkedDefinition(app,text,links=[]){
  const row=el('span',{},text);
  for(const link of links){
    row.append(' ',button(link.chinese,()=>app.openWord('dictionary',link.key),'text',{title:link.pinyin}));
  }
  return row;
}
export function readingPanel(app,word,changed){
  const preferred=app.state.preferred[dictionaryId(word)];
  const select=['hanzi','both'].includes(app.state.settings.tones)&&new Set(word.readings.map(r=>pinyinKey(r.pinyin))).size>1;
  const block=panel(title('Pronunciations & meanings'));
  let preferredButtons=[];
  for(const reading of word.readings){
    const row=el('div',{class:'reading-row'});
    const code=pinyinKey(reading.pinyin);
    if(select){
      const option=button('',async()=>{
        await app.update(state=>{
          const key=dictionaryId(word);
          if(state.preferred[key]===code)delete state.preferred[key];
          else state.preferred[key]=code;
        },false);
        for(const [option,value] of preferredButtons)option.setAttribute('aria-checked',String(app.state.preferred[dictionaryId(word)]===value));
        changed?.();
      },'radio-hit',{role:'radio','aria-checked':String(preferred===code),'aria-label':'Select '+reading.pinyin+' for Hanzi tone color'});
      row.append(option);preferredButtons.push([option,code]);
    }
    const pinyin=el('div',{class:'pinyin'},showPinyin(app,reading.pinyin));
    // The marker and the radio ring share the text run's first-line baseline.
    if(select){
      const anchor=el('span',{class:'pinyin-baseline','aria-hidden':'true'});
      pinyin.prepend(anchor);
      const option=row.firstElementChild;
      new ResizeObserver(()=>{
        if(option.isConnected){
          const marker=anchor.getBoundingClientRect();
          option.style.setProperty('--radio-center',(marker.top-option.getBoundingClientRect().top)+'px');
        }
      }).observe(pinyin);
    }
    row.append(pinyin,el('ol',{},reading.definitions.map((text,i)=>el('li',{},linkedDefinition(app,text,reading.links?.[i]?.links)))));
    block.append(row);
  }
  return block;
}
export function wordDetails(app,word){
  const glyph=el('div',{class:'hanzi',lang:'zh'},showHanzi(app,word));
  const traditional=word.traditional?.length?el('p',{class:'muted'}):null;
  const redraw=()=>{
    glyph.replaceChildren(...showHanzi(app,word));
    traditional?.replaceChildren('Traditional  ',...word.traditional.flatMap((form,index)=>[
      ...(index?[' / ']:[]),...showHanzi(app,{...word,chinese:form}),
    ]));
  };
  if(traditional)redraw();
  const sections=[el('div',{class:'panel headword'},glyph,
    el('div',{class:'pinyin'},showPinyin(app,joinReadings(word))),
    traditional),
  readingPanel(app,word,redraw)];
  if(word.classifiers?.length)sections.push(panel(title('Measure words'),word.classifiers.map(link=>
    linkedDefinition(app,link.pinyin,[link]))));
  sections.push(strokePanel(app,word.chinese),breakdownPanels(app,word,false),personalMnemonic(app,word));
  return sections;
}
function glyphSvg(glyph,colors=[]){
  const diagram=svg('svg',{viewBox:'0 0 1024 1024',class:'glyph','aria-hidden':'true'});
  const outlines=svg('g',{transform:'translate(0 900) scale(1 -1)'});
  glyph.strokes.forEach((value,i)=>{
    const fill=colors[i]===undefined?'currentColor':'var(--part-'+colors[i]%4+')';
    outlines.append(svg('path',{d:value,fill}));
  });
  diagram.append(outlines);
  return diagram;
}
export function breakdownPanels(app,word,compact){
  const container=el('div');
  characters().then(async([data,mnemonics,verified])=>{
    const chars=hanCharacters(word.chinese).filter(ch=>data.has(ch));
    const cards=[];
    for(const [index,ch] of chars.entries()){
      const entry=data.get(ch),{label,components}=partsFor(entry);
      const glyph=verified[ch]&&components.length?await strokes(ch):null;
      const colors=entry.matches?.map(path=>{
        const i=path?components.findIndex(c=>c.path===path.join(',')):-1;
        return i<0?undefined:i;
      })??[];
      const picture=el('div',{class:'glyph-area'},glyph?glyphSvg(glyph,colors):el('span',{class:'hanzi',lang:'zh'},ch));
      const info=el('div',{},label?muted(label):null,entry.radical&&!compact?el('p',{},'Radical · '+entry.radical):null,
        components.map((part,i)=>{
          const component=data.get(part.symbol);
          const content=part.symbol+(component?.definition?' · '+first(component.definition):'');
          return !compact&&component?button(content,()=>app.openComponent(part.symbol),'text',{style:'color:var(--part-'+i%4+')'}):
            el('p',{style:'color:var(--part-'+i%4+')'},content);
        }));
      if(!compact&&entry.etymology){
        const {hint,semantic,phonetic}=entry.etymology;
        if(hint||semantic||phonetic)info.append(el('h3',{class:'row'},icon('license_book',18),'Etymology'),muted([hint,semantic&&'Meaning component · '+semantic,
          phonetic&&'Sound component · '+phonetic].filter(Boolean).join(' · ')));
      }
      const note=compact&&mnemonics.characters[ch]?muted(mnemonics.characters[ch]):null;
      cards.push(compact?panel(picture,info,note):el('details',{open:index===0,class:'panel'},
        el('summary',{},el('strong',{lang:'zh'},ch),entry.pinyin?.[0]??'',muted(first(entry.definition)),
          entry.matches?.length?muted(entry.matches.length+' strokes'):null,icon('word_chevron',18,'summary-chevron')),picture,info,note));
    }
    const hints=compact?[]:[...new Set(chars)].flatMap(ch=>mnemonics.characters[ch]?[muted(ch+' · '+mnemonics.characters[ch])]:[]);
    if(mnemonics.words[word.chinese])hints.unshift(muted(mnemonics.words[word.chinese]));
    if(cards.length)container.append(el('h2',{class:'row'},icon(compact?'mnemonic':'layers',20,'accent'),compact?'Mnemonic':'Character Breakdown'),el('div',{class:compact?'breakdown-grid':''},cards));
    if(hints.length)container.append(panel(el('h2',{class:'row'},icon('mnemonic',20,'accent'),'Mnemonic'),hints));
  }).catch(error=>{container.replaceChildren(muted(error.message),button('Retry',()=>container.replaceWith(breakdownPanels(app,word,compact))));});
  return container;
}
export function strokePanel(app,text){
  const chars=hanCharacters(text);
  if(!chars.length)return el('div');
  const selector=el('div',{class:'row stroke-selector'}),area=el('div',{class:'glyph-area'});
  const block=panel(title('Stroke Order'),selector,area);
  let generation=0,frame=0;
  async function show(index){
    const run=++generation;
    cancelAnimationFrame(frame);
    for(const [i,button] of [...selector.children].entries())button.setAttribute('aria-pressed',String(i===index));
    area.replaceChildren(muted('Opening stroke order…'));
    let glyph;
    try{glyph=await strokes(chars[index]);}catch(error){if(run===generation)area.replaceChildren(muted(error.message),button('Retry',()=>show(index)));return;}
    if(run!==generation)return;
    if(!glyph){area.replaceChildren(muted('Stroke order unavailable'));return;}
    const drawing=svg('svg',{viewBox:'0 0 1024 1024',class:'glyph',role:'img','aria-label':'Stroke diagram for '+chars[index]});
    drawing.append(svg('rect',{x:1,y:1,width:1022,height:1022,rx:22,fill:'var(--elevated)',stroke:'var(--stroke-border)','stroke-width':5}),
      svg('path',{d:'M512 0 V1024 M0 512 H1024 M0 0 L1024 1024 M1024 0 L0 1024',stroke:'var(--grid)','stroke-width':3,
        'stroke-dasharray':'14 11'}));
    const group=svg('g',{transform:'translate(0 900) scale(1 -1)'});
    const definitions=svg('defs');
    const ink=glyph.strokes.map((d,i)=>{
      const clipId='stroke-'+crypto.randomUUID();
      const clip=svg('clipPath',{id:clipId});clip.append(svg('path',{d}));definitions.append(clip);
      const contour=svg('path',{d}),trace=svg('polyline',{points:glyph.medians[i].map(p=>p.join(',')).join(' '),
        'clip-path':'url(#'+clipId+')',fill:'none',stroke:'var(--accent)','stroke-width':200,'stroke-linecap':'round',
        'stroke-linejoin':'round',pathLength:1,'stroke-dasharray':'1 1'});
      group.append(contour,trace);return {contour,trace};
    });
    drawing.append(definitions,group);
    const total=glyph.strokes.length;
    const position=el('span',{class:'muted'});
    const slider=el('input',{type:'range',min:0,max:total,value:total,'aria-label':'Stroke position'});
    const speed=el('select',{'aria-label':'Stroke speed',onChange:()=>app.update(s=>{s.settings.strokeSpeed=Number(speed.value);},false)},
      [.5,1,1.5,2].map(value=>el('option',{value,selected:value===app.state.settings.strokeSpeed},value.toFixed(1)+'x')));
    let count=total,fraction=0,playing=false,manual=false,previous=0;
    function draw(){
      ink.forEach(({contour,trace},i)=>{
        contour.setAttribute('fill',manual&&i===count-1?'var(--accent)':i<count?'var(--accent-text)':'var(--stroke)');
        trace.setAttribute('visibility',i===count&&fraction>0?'visible':'hidden');
        trace.setAttribute('stroke-dashoffset',1-fraction);
      });
      const step=count+(fraction>0?1:0);
      position.textContent='Stroke '+step+' / '+total;slider.value=step;
      play.setAttribute('aria-label',playing?'Pause':'Play');
      play.replaceChildren(icon(playing?'stroke_pause':'stroke_play'));
    }
    function seek(n){playing=false;manual=true;count=Math.max(0,Math.min(n,total));fraction=0;cancelAnimationFrame(frame);draw();}
    function tick(time){
      if(!playing||!block.isConnected||run!==generation||document.hidden){playing=false;draw();return;}
      const path=glyph.medians[count];
      const length=path.slice(1).reduce((sum,p,i)=>sum+Math.hypot(p[0]-path[i][0],p[1]-path[i][1]),0);
      if(previous)fraction+=(time-previous)*app.state.settings.strokeSpeed/Math.max(260,Math.min(850,length*.42));
      previous=time;
      if(fraction>=1){count++;fraction=0;}
      if(count>=total)playing=false;
      draw();
      if(playing)frame=requestAnimationFrame(tick);
    }
    function start(replay=false){
      if(replay||count===total){count=0;fraction=0;}
      playing=true;manual=false;previous=0;cancelAnimationFrame(frame);frame=requestAnimationFrame(tick);draw();
    }
    const play=button(icon('stroke_play'),()=>{if(playing){playing=false;cancelAnimationFrame(frame);draw();}else start();},'icon',{'aria-label':'Play'});
    slider.addEventListener('input',()=>seek(Number(slider.value)));
    area.replaceChildren(drawing,position,slider,el('div',{class:'row'},
      button(icon('stroke_previous'),()=>seek(count-1),'icon',{'aria-label':'Previous stroke'}),play,
      button(icon('stroke_next'),()=>seek(count+1),'icon',{'aria-label':'Next stroke'}),button(icon('stroke_replay'),()=>start(true),'icon',{'aria-label':'Replay'}),speed));
    draw();
  }
  for(const [index,ch] of chars.entries())selector.append(button(ch,()=>show(index),'text',{lang:'zh','aria-label':'Select '+ch+', character '+(index+1)+' of '+chars.length}));
  show(0);
  return block;
}
export function personalMnemonic(app,word){
  const existing=app.personal(word);
  const block=el('div');
  if(existing?.note)block.append(panel(el('div',{class:'row'},el('h2',{class:'row grow'},icon('notebook',20,'accent'),'Personal mnemonic'),
    button(icon('word_edit',20),edit,'icon',{'aria-label':'Edit mnemonic'})),el('p',{class:'note'},existing.note)));
  else block.append(button('+ Add mnemonic',edit));
  function edit(){
    const textarea=el('textarea',{rows:4,placeholder:'Write your own mnemonic…',value:existing?.note??''});
    const error=muted('');
    const save=button('Save',async()=>{
      try{
        await app.update(state=>{
          const current=state.words.find(w=>w.key===word.key)??copyWord(state,word);
          current.note=textarea.value.trim();
        },false);modal.close();block.replaceWith(personalMnemonic(app,word));
      }catch(e){error.textContent=e.message;}
    },'primary',{disabled:!textarea.value.trim()});
    const actions=[button('Cancel',()=>modal.close(),'text'),save];
    if(existing?.note)actions.unshift(button('Delete',async()=>{
      if(await confirmAction('Delete personal mnemonic?','Your note will be removed.')){
        await app.update(s=>{s.words.find(w=>w.id===existing.id).note='';},false);
        modal.close();block.replaceWith(personalMnemonic(app,word));
      }
    },'text'));
    const modal=dialog(existing?.note?'Edit mnemonic':'Add mnemonic',
      [muted(word.chinese),!existing?muted('Saving also adds this word to My Group.'):null,
        el('label',{class:'field'},'Mnemonic',textarea),error],actions);
    textarea.addEventListener('input',()=>{save.disabled=!textarea.value.trim();});
    textarea.focus();
  }
  return block;
}
function pinyinField(value){
  const field=el('input',{value,autocapitalize:'none',autocomplete:'off',spellcheck:'false'});
  const normalize=()=>{const {text,selection}=typedPinyin(field.value,field.selectionStart);
    if(text!==field.value){field.value=text;field.setSelectionRange(selection,selection);}
  };
  field.addEventListener('input',e=>{if(!e.isComposing)normalize();});
  field.addEventListener('compositionend',normalize);
  return field;
}
export function wordEditor(app,word){
  const chinese=el('input',{lang:'zh',value:word?.chinese??''}),list=el('div'),fields=[];
  const message=muted('');
  function add(reading={}){
    const pinyin=pinyinField(reading.pinyin??''),english=el('textarea',{rows:2,value:reading.definitions?.join('; ')??''});
    const accents=el('div',{class:'row',hidden:true,'aria-label':'Pinyin tone marks'});
    const vowels=el('div',{class:'row','aria-label':'Pinyin vowels'},Object.keys(tones).map(vowel=>
      button(vowel,()=>{
        accents.hidden=false;
        accents.replaceChildren(...[...tones[vowel]].map((mark,index)=>button(mark,()=>{
          pinyin.setRangeText(mark,pinyin.selectionStart,pinyin.selectionEnd,'end');
          pinyin.focus();
          accents.hidden=true;
        },'text',{'aria-label':'Insert '+vowel+' tone '+(index+1)})));
      },'text')));
    const row=el('div',{class:'panel'},el('label',{class:'field'},'Pinyin',pinyin),
      muted('Pinyin tones'),vowels,accents,el('label',{class:'field'},'English',english));
    const record={pinyin,english};
    fields.push(record);
    row.append(button('Remove pronunciation',()=>{if(fields.length>1){fields.splice(fields.indexOf(record),1);row.remove();}},'text'));
    list.append(row);
  }
  (word?.readings??[{}]).forEach(add);
  const modal=dialog(word?'Edit Word':'Add Word',[el('label',{class:'field'},'Chinese',chinese),list,
    button('+ Add pronunciation',()=>add(),'text'),message],[
    word?button('Delete',async()=>{
      if(await confirmAction('Delete this word?','This removes the word from My Group.')){
        await app.update(s=>deleteWord(s,word.id),false);modal.close();app.back();
      }
    },'text'):null,button('Cancel',()=>modal.close(),'text'),
    button(word?'Save':'Add',async()=>{
      try{
        const key=hanKey(chinese.value);
        const dictionary=app.knownKeys.get(key)??(word?.key===key&&word.dictionaryKey?word:undefined);
        const values={id:word?.id,chinese:chinese.value.trim(),dictionary,readings:fields.map(({pinyin,english})=>({
          pinyin:numberedPinyin(pinyin.value),definitions:meanings(english.value)}))};
        const duplicate=app.state.words.find(entry=>entry.key===hanKey(values.chinese)&&entry.id!==values.id);
        if(duplicate&&!word){
          if(!await confirmAction('Word already in My Group','Add the new pronunciations and translations to the existing word?','Merge'))return;
          values.merge=true;
        }
        await app.update(s=>saveWord(s,values),false);modal.close();app.render();
      }catch(error){message.textContent=error.message;}
    },'primary'),
  ]);
  chinese.focus();
}
