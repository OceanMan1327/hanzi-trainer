import HanziWriter from './vendor/hanzi-writer.mjs';

export function strokePlayer(target,character,glyph,initialSpeed){
  const total=glyph.strokes.length;
  const data={...glyph,medians:glyph.medians.map(points=>points.filter(([x,y],i)=>
    i===0||x!==points[i-1][0]||y!==points[i-1][1]))};
  let writer,speed,disposed=false,playing=false,progressObserver,removalObserver;
  function mount(value){
    target.replaceChildren();
    speed=value;
    const palette=getComputedStyle(target);
    writer=HanziWriter.create(target,character,{
      width:1024,height:1024,padding:0,showCharacter:true,showOutline:true,
      strokeColor:palette.getPropertyValue('--accent-text').trim(),
      outlineColor:palette.getPropertyValue('--stroke').trim(),
      strokeFadeDuration:0,strokeAnimationSpeed:value,delayBetweenStrokes:0,
      charDataLoader:()=>data,
    });
  }
  function stopObserving(){
    progressObserver?.disconnect();
    removalObserver?.disconnect();
    progressObserver=removalObserver=undefined;
  }
  function dispose(){
    if(disposed)return;
    disposed=true;
    stopObserving();
    if(playing)void writer.hideCharacter({duration:0});
  }
  mount(initialSpeed);
  return {
    dispose,
    async play(value,onProgress){
      if(disposed||playing)return;
      playing=true;
      try{
        if(speed!==value)mount(value);
        await writer.getCharacterData();
        if(disposed||!target.isConnected)return;

        // The SVG renderer mounts outline, main and highlight masks in that order.
        // Observe the completed main masks rather than estimating when a stroke ends.
        const ink=[...target.querySelectorAll('path[clip-path]')].slice(total,2*total);
        let started=false,completed=0,reported=0;
        progressObserver=new MutationObserver(()=>{
          if(disposed)return;
          if(!started){
            started=ink.some(path=>path.style.opacity==='1'&&parseFloat(path.style.strokeDashoffset)>0);
            if(!started)return;
          }
          while(completed<ink.length&&ink[completed].style.opacity==='1'&&
            parseFloat(ink[completed].style.strokeDashoffset)===0)completed++;
          if(completed!==reported){reported=completed;onProgress(completed);}
        });
        progressObserver.observe(target,{subtree:true,attributes:true,attributeFilter:['style']});
        const screen=target.closest('main');
        if(screen){
          removalObserver=new MutationObserver(()=>{if(!target.isConnected)dispose();});
          removalObserver.observe(screen,{childList:true});
        }
        const result=await writer.animateCharacter();
        if(!disposed&&!result?.canceled)onProgress(total);
      }finally{
        playing=false;
        stopObserving();
      }
    },
  };
}

