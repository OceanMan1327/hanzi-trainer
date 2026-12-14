import {el,button,panel,title,muted,dialog,confirmAction,formatSpans} from './dom.mjs';
import {hanKey,pinyinKey,numberedPinyin,typedPinyin,meanings,hanziSpans,pinyinSpans,tones} from './logic.mjs';
import {icon} from './icons.mjs';
import {strokePlayer} from './stroke-player.mjs';
import {identify,saveWord,copyWord,deleteWord} from './storage.mjs';
import {hanCharacters,characters,partsFor,strokes} from './graphics.mjs';
const joinReadings=word=>word.readings.map(r=>r.pinyin).join(' / ');
const first=text=>text?.split(';')[0]??'';
const short=text=>{const chars=[...text];return chars.length>4?chars.slice(0,4).join('')+'…':text;};
export const sectionHeading=(label,name)=>el('h2',{class:'information-heading'},icon(name,22),label);
const information=(label,name,...content)=>el('section',{class:'information'},sectionHeading(label,name),content);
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
    formatSpans(size,hanziSpans(word.chinese,pinyin,preferred).filter(span=>span.end<=(size.endsWith('…')?size.length-1:size.length))):
    document.createTextNode(size);
}
export const showPinyin=(app,text)=>['pinyin','both'].includes(app.state.settings.tones)
  ?formatSpans(text,pinyinSpans(text)):document.createTextNode(text);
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
  const block=panel();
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
  return information('Pronunciations & meanings','license_book',block);
}
export function wordDetails(app,word){
  const glyph=el('div',{class:'hanzi',lang:'zh'});
  const traditional=word.traditional?.length?el('p',{class:'muted traditional'}):null;
  const redraw=()=>{
    glyph.replaceChildren(showHanzi(app,word));
    traditional?.replaceChildren('Traditional  ',...word.traditional.flatMap((form,index)=>[
      ...(index?[' / ']:[]),el('span',{lang:'zh'},showHanzi(app,{...word,chinese:form})),
    ]));
  };
  redraw();
  const sections=[el('div',{class:'panel headword'},glyph,
    el('div',{class:'pinyin'},showPinyin(app,joinReadings(word))),
    traditional),
  readingPanel(app,word,redraw)];
  if(word.classifiers?.length)sections.push(information('Measure words','layers',panel(word.classifiers.map(link=>
    linkedDefinition(app,link.pinyin,[link])))));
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
export function contextualReadings(word,size){
  const variants=(word.readings??[]).map(r=>{
    const text=typedPinyin(r.pinyin,r.pinyin.length).text;
    const spans=pinyinSpans(text);
    let at=0;
    for(const span of spans){
      if(!/^[\s'’]*$/u.test(text.slice(at,span.start)))return [];
      at=span.end;
    }
    return spans.length===size&&/^[\s'’]*$/u.test(text.slice(at))?
      spans.map(span=>text.slice(span.start,span.end)): [];
  });
  return Array.from({length:size},(_,i)=>{
    const readings=new Set(variants.map(v=>v[i]));
    return readings.size===1?[...readings][0]:undefined;
  });
}
export function orderedComponents(components,entry,roleOrder){
  return components.map((part,index)=>{
    const role=entry?.roles[part.symbol]??'Unknown';
    return {...part,index,role,priority:roleOrder.indexOf(role)};
  }).sort((a,b)=>a.priority-b.priority);
}
export function breakdownPanels(app,word,compact){
  const container=el('div',{class:'breakdown-sections'});
  characters().then(async([data,mnemonics,verified,etymology])=>{
    const chars=hanCharacters(word.chinese);
    const readings=contextualReadings(word,chars.length);
    const cards=await Promise.all(chars.map(async(ch,index)=>{
      const entry=data.get(ch);
      const note=etymology.entries[ch];
      const {components}=partsFor(entry);
      const glyph=await strokes(ch);
      const colors=verified[ch]===glyph?.strokes.length?entry?.matches?.map(path=>{
        const i=path?components.findIndex(c=>c.path===path.join(',')):-1;
        return i<0?undefined:i;
      })??[]:[];
      const picture=el('div',{class:'breakdown-glyph'},glyph?glyphSvg(glyph,colors):el('span',{class:'hanzi',lang:'zh'},ch));
      const pinyin=readings[index]??(!word.readings?.length?(entry?.pinyin?.length===1?entry.pinyin[0]:note?.pinyin):undefined);
      const info=el('div',{class:'breakdown-info'},el('div',{class:'breakdown-title'},
        el('strong',{lang:'zh'},ch),pinyin?el('b',{},showPinyin(app,pinyin)):null,
        note?.meaning||entry?.definition?el('span',{class:'muted'},note?.meaning??first(entry.definition)):null));
      if(components.length)info.append(el('hr'),...orderedComponents(components,note,etymology.roleOrder).map(part=>{
        const ref=data.get(part.symbol), details=note?.parts?.[part.symbol];
        const reading=part.role==='Sound'?(details?.pinyin??(ref?.pinyin?.length===1?ref.pinyin[0]:null)):null;
        const text=[part.symbol,reading,details?.meaning??first(ref?.definition)].filter(Boolean).join(' · ');
        const style=colors.includes(part.index)?'color:var(--part-'+part.index%4+')':undefined;
        const content=!compact&&ref&&part.symbol!==ch?button(text,()=>app.openComponent(part.symbol),'text breakdown-link',{style}):
          el('span',{style},text);
        return el('div',{class:'breakdown-component'},content,el('span',{class:'muted'},part.role));
      }));
      return el('article',{class:'panel breakdown-card'},el('div',{class:'breakdown-row'},picture,info),
        note?.text?[el('hr'),el('p',{class:'breakdown-etymology muted',title:note.source},el('b',{},'Etymology: '),note.text)]:null);
    }));
    const wordHint=mnemonics.words[word.chinese];
    const hints=wordHint?[el('p',{class:'note'},wordHint)]:[...new Set(chars)].flatMap(ch=>
      mnemonics.characters[ch]?[el('p',{class:'note'},ch+' · '+mnemonics.characters[ch])]:[]);
    if(cards.length)container.append(information('Character Breakdown','layers',cards));
    if(hints.length)container.append(information('Mnemonic','mnemonic',panel(hints)));
  }).catch(error=>{container.replaceChildren(muted(error.message),button('Retry',()=>container.replaceWith(breakdownPanels(app,word,compact))));});
  return container;
}
export function strokePanel(app,text){
  const chars=hanCharacters(text);
  if(!chars.length)return el('div');
  const selector=el('div',{class:'row stroke-selector'}),area=el('div',{class:'glyph-area'});
  const block=panel(selector,area);
  let generation=0,player;
  async function show(index){
    const run=++generation;
    player?.dispose();
    player=undefined;
    for(const [i,button] of [...selector.children].entries())button.setAttribute('aria-pressed',String(i===index));
    area.replaceChildren(muted('Opening stroke order…'));
    let glyph;
    try{glyph=await strokes(chars[index]);}catch(error){if(run===generation)area.replaceChildren(muted(error.message),button('Retry',()=>show(index)));return;}
    if(run!==generation||!block.isConnected)return;
    if(!glyph){area.replaceChildren(muted('Stroke order unavailable'));return;}
    const drawing=svg('svg',{viewBox:'0 0 1024 1024',class:'glyph',role:'img','aria-label':'Stroke diagram for '+chars[index]});
    drawing.append(svg('rect',{x:1,y:1,width:1022,height:1022,rx:22,fill:'var(--elevated)',stroke:'var(--stroke-border)','stroke-width':5}),
      svg('path',{d:'M512 0 V1024 M0 512 H1024 M0 0 L1024 1024 M1024 0 L0 1024',stroke:'var(--grid)','stroke-width':3,
        'stroke-dasharray':'14 11'}));
    const target=svg('g');
    drawing.append(target);
    const total=glyph.strokes.length;
    const position=el('span',{class:'muted'},'Stroke '+total+' / '+total);
    const speed=el('select',{'aria-label':'Stroke speed',onChange:()=>app.update(s=>{s.settings.strokeSpeed=Number(speed.value);},false)},
      [.5,1,1.5,2].map(value=>el('option',{value,selected:value===app.state.settings.strokeSpeed},value.toFixed(1)+'x')));
    let playing=false;
    const play=button([icon('stroke_play',20),'Play'],async()=>{
      if(playing)return;
      playing=true;
      play.setAttribute('aria-disabled','true');
      position.textContent='Stroke 0 / '+total;
      try{
        await current.play(Number(speed.value),count=>{position.textContent='Stroke '+count+' / '+total;});
      }catch{
        if(run===generation&&block.isConnected)app.notify('Could not play Stroke Order. Try again.');
      }finally{
        playing=false;
        play.setAttribute('aria-disabled','false');
      }
    },'primary stroke-play',{'aria-disabled':'false'});
    area.replaceChildren(drawing,position,el('div',{class:'row stroke-controls'},play,speed));
    const current=strokePlayer(target,chars[index],glyph,Number(speed.value));
    player=current;
  }
  for(const [index,ch] of chars.entries())selector.append(button(ch,()=>show(index),'text',{lang:'zh','aria-label':'Select '+ch+', character '+(index+1)+' of '+chars.length}));
  show(0);
  return information('Stroke Order','word_edit',block);
}
export function personalMnemonic(app,word){
  const existing=app.personal(word);
  const block=el('div');
  if(existing?.note)block.append(el('section',{class:'information'},el('div',{class:'row personal-heading'},sectionHeading('Personal Mnemonic','notebook'),
    button(icon('word_edit',20),edit,'icon',{'aria-label':'Edit mnemonic'})),panel(el('p',{class:'note'},existing.note))));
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
    const accents=el('div',{class:'row editor-tone-keys',hidden:true,'aria-label':'Pinyin tone marks'});
    const vowels=el('div',{class:'row editor-tone-keys','aria-label':'Pinyin vowels'},Object.keys(tones).map(vowel=>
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
  ],button(icon('word_back'),()=>modal.close(),'icon back',{'aria-label':'Back'}));
  chinese.focus();
}
