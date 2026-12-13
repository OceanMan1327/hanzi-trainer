import {el,button} from './dom.mjs';
import {offlineCheck,offlineCommand,requestStorage} from './offline.mjs';

const groups=[['application','Application files'],['dictionary','Dictionary resources'],['characters','Character resources']];
const labels={complete:'Complete',active:'In progress',pending:'Pending',failed:'Failed'};
function stageIcon(state){
  const namespace='http://www.w3.org/2000/svg';
  function svg(name,attributes){
    const node=document.createElementNS(namespace,name);
    for(const [key,value] of Object.entries(attributes))node.setAttribute(key,value);
    return node;
  }
  const glyph=svg('svg',{viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',
    'stroke-width':2,'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'});
  const circle={cx:12,cy:12,r:state==='complete'?10:state==='pending'?8:9};
  if(state==='active')circle.opacity='.22';
  if(state==='complete')Object.assign(circle,{fill:'currentColor',stroke:'none'});
  glyph.append(svg('circle',circle));
  if(state==='complete')glyph.append(svg('path',{d:'m7.5 12 3 3 6-6',stroke:'var(--card)','stroke-width':2.3}));
  if(state==='active')glyph.append(svg('path',{d:'M12 3a9 9 0 0 1 9 9'}));
  if(state==='failed')glyph.append(svg('path',{d:'M12 7v6m0 4h.01'}));
  return glyph;
}
const size=bytes=>(bytes/1048576).toFixed(1)+' MB';
const nextFrame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
const sleep=()=>new Promise(resolve=>setTimeout(resolve,300));

export function createInitialSetup(connect,complete){
  const status=el('span',{class:'muted',role:'status'});
  const percent=el('span',{class:'setup-percent'});
  const progress=el('progress',{class:'setup-progress','aria-label':'Resource preparation'});
  const sizeLabel=el('span');
  const speed=el('span');
  const rows=groups.map(([id,label])=>({id,label,element:el('li',{class:'setup-stage'})}));
  const error=el('p',{class:'setup-error',hidden:true,role:'alert'},
    'Could not finish downloading. Saved resources will be reused when you retry.');
  const retry=button('Retry',begin,'primary setup-retry');
  retry.hidden=true;
  const screen=el('div',{class:'setup-content'},
    el('div',{class:'setup-brand'},
      el('img',{src:'./icons/icon-192.png',width:68,height:68,alt:''}),
      el('h1',{},'Hanzi Trainer'),el('p',{class:'muted'},'Chinese language learning')),
    el('section',{class:'setup-card','aria-labelledby':'setup-heading'},
      el('h2',{id:'setup-heading'},'Preparing your app'),
      el('p',{class:'setup-description'},'Download the required resources to use Hanzi Trainer completely offline.'),
      el('div',{class:'setup-row'},status,percent),progress,
      el('div',{class:'setup-row setup-metrics muted'},sizeLabel,speed),
      el('ul',{class:'setup-stages'},rows.map(row=>row.element)),error,retry),
    el('p',{class:'setup-note muted'},'This is a one-time setup. Once completed, you can use the app without an internet connection.'));
  let current,previous,phase='connecting',running=false;

  function show(info=current){
    if(info)current=info;
    const items=info?.items??[];
    const total=info?.total??0;
    const received=Math.min(total,items.reduce((sum,item)=>sum+(item.received??0),0));
    const checking=phase==='verifying'||items.some(item=>item.status==='Verifying')&&received===total;
    const text=phase==='failed'?'Download interrupted':phase==='complete'?'Ready for offline use':
      checking?'Verifying resources...':phase==='connecting'?'Preparing resources...':'Downloading resources...';
    if(status.textContent!==text)status.textContent=text;
    percent.textContent=total?Math.floor(received*100/total)+'%':'';
    if(total){progress.max=total;progress.value=received;}else progress.removeAttribute('value');
    sizeLabel.textContent=total?size(received)+' / '+size(total):'';
    const now=performance.now();
    const rate=previous&&info?.downloaded>previous.bytes&&now>previous.time?(info.downloaded-previous.bytes)*1000/(now-previous.time):0;
    if(info)previous={bytes:info.downloaded,time:now};
    speed.textContent=phase==='downloading'&&rate>=1024?Math.round(rate/1024)+' KB/s':'';
    error.hidden=retry.hidden=phase!=='failed';
    const waitingForVerification=phase==='verifying'&&!items.some(item=>item.status==='Verifying');
    for(const row of rows){
      const files=items.filter(item=>item.group===row.id);
      const active=files.some(item=>['Downloading','Verifying'].includes(item.status))||waitingForVerification&&row.id==='application';
      const failed=files.some(item=>item.status==='Failed');
      const done=files.length>0&&files.every(item=>item.status==='Saved');
      const state=active&&phase!=='failed'?'active':done?'complete':failed||phase==='failed'&&(active||!info&&row.id==='application')?'failed':
        phase==='connecting'&&row.id==='application'?'active':'pending';
      if(row.state===state)continue;
      row.state=state;
      row.element.dataset.state=state;
      row.element.setAttribute('aria-label',row.label+': '+labels[state]);
      row.element.replaceChildren(stageIcon(state),el('span',{},row.label));
    }
  }

  async function begin(){
    if(running)return;
    running=true;phase='connecting';previous=undefined;show();
    try{
      const info=await connect();
      if(!info)return;
      phase='downloading';show(info);
      if(!info.ready){
        requestStorage();
        let snapshot=await offlineCommand('DOWNLOAD');
        show(snapshot);
        while(!snapshot.ready&&snapshot.state==='downloading'){
          await sleep();
          snapshot=await offlineCheck();
          show(snapshot);
        }
        if(!snapshot.ready)throw Error('Resources incomplete');
      }
      phase='verifying';show();
      // Present verification before requesting it, even when the remaining cache checks are fast.
      await nextFrame();
      let verifying=true;
      const verified=offlineCheck(true).finally(()=>{verifying=false;});
      // Keep reading real verification stages without delaying the final result.
      const watch=async()=>{
        while(verifying){
          const snapshot=await offlineCheck().catch(()=>null);
          if(snapshot&&verifying)show(snapshot);
          await sleep();
        }
      };
      void watch();
      const final=await verified;
      show(final);
      if(!final.ready)throw Error('Resources did not pass verification');
      await complete();
      phase='complete';show(final);
    }catch{phase='failed';show();}
    finally{running=false;}
  }
  show();
  return {screen,begin};
}

