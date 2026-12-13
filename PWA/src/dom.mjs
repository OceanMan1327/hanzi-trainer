export function el(tag,props={},...children) {
  const node=document.createElement(tag);
  for(const [key,value] of Object.entries(props)){
    if(value===undefined||value===null||value===false)continue;
    if(key.startsWith('on'))node.addEventListener(key.slice(2).toLowerCase(),value);
    else if(key==='class')node.className=value;
    else if(key==='value'||key==='checked'||key==='disabled'||key==='selected')node[key]=value;
    else node.setAttribute(key,value===true?'':value);
  }
  for(const child of children.flat(Infinity))if(child!==null&&child!==undefined&&child!==false)node.append(child);
  return node;
}
export const button=(label,action,style='secondary',extras={})=>el('button',{class:style,type:'button',onClick:action,...extras},label);
export const panel=(...children)=>el('section',{class:'panel'},children);
export const title=text=>el('h2',{},text);
export const muted=text=>el('p',{class:'muted'},text);
export function formatSpans(text,spans) {
  const fragment=document.createDocumentFragment();
  let offset=0;
  for(const {start,end,tone} of spans){
    if(offset<start)fragment.append(text.slice(offset,start));
    fragment.append(el('span',{class:'tone-'+tone},text.slice(start,end)));
    offset=end;
  }
  if(offset<text.length)fragment.append(text.slice(offset));
  return fragment;
}
export function dialog(title,content,actions,leading){
  const heading=el('h2',{},title);
  const node=el('dialog',{},leading?el('div',{class:'row dialog-heading'},leading,heading):heading,content,el('div',{class:'row dialog-actions'},actions));
  node.addEventListener('close',()=>node.remove(),{once:true});
  document.body.append(node);
  node.showModal();
  return node;
}
export async function confirmAction(title,text,label='Delete') {
  return new Promise(resolve=>{
    let yes=false;
    const node=dialog(title,muted(text),[
      button('Cancel',()=>node.close(),'text'),
      button(label,()=>{yes=true;node.close();},'primary'),
    ]);
    node.addEventListener('close',()=>resolve(yes),{once:true});
  });
}
export function download(name,text,type){
  const url=URL.createObjectURL(new Blob([text],{type}));
  const link=el('a',{href:url,download:name});
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
}
export function pickFile(accept,onFile){
  const picker=el('input',{type:'file',accept,hidden:true});
  picker.addEventListener('change',()=>{if(picker.files[0])onFile(picker.files[0]);picker.remove();},{once:true});
  picker.addEventListener('cancel',()=>picker.remove(),{once:true});
  document.body.append(picker);picker.click();
}
