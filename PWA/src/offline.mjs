let registration;
let checkingRequest;
let installPrompt;
export const updateEvents=new EventTarget();
export let updateState={phase:'idle',message:''};
function update(phase,message=''){
  updateState={phase,message};
  updateEvents.dispatchEvent(new Event('change'));
}
window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installPrompt=event;});
export async function installApp(){
  if(installPrompt){await installPrompt.prompt();installPrompt=undefined;return null;}
  return /iPad|iPhone|iPod/u.test(navigator.userAgent)?
    'In Safari, tap Share, then Add to Home Screen.':'Open the browser menu and choose Install app or Add to Home screen.';
}
export function requestStorage(){
  return navigator.storage?.persist?.().catch(()=>false)??Promise.resolve(false);
}
export async function startOffline(){
  if(!navigator.serviceWorker)return;
  if(registration&&!registration.installing&&registration.active)return offlineCheck();
  const previous=registration;
  registration=await navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'});
  function watch(worker){
    if(!worker||!navigator.serviceWorker.controller)return;
    const sync=()=>{
      if(worker.state==='installed')update('ready');
      else if(worker.state==='redundant'&&updateState.phase!=='applying'){
        if(!registration.waiting||registration.waiting===worker)
          update('idle','The update could not be prepared. Try again.');
      }else if(worker.state==='installing')update('preparing');
    };
    worker.addEventListener('statechange',sync);
    sync();
  }
  watch(registration.installing);
  if(registration!==previous)registration.addEventListener('updatefound',()=>watch(registration.installing));
  if(registration.waiting)update('ready');
  if(registration!==previous)navigator.serviceWorker.addEventListener('controllerchange',()=>{
    if(updateState.phase!=='applying'&&navigator.serviceWorker.controller)update('idle');
  });
  const installing=registration.installing;
  if(!navigator.serviceWorker.controller&&installing){
    await new Promise((resolve,reject)=>{
      function finish(error){
        clearTimeout(timer);
        installing.removeEventListener('statechange',changed);
        if(error)reject(error);else resolve();
      }
      function changed(){
        if(installing.state==='redundant')finish(Error('Could not prepare offline support.'));
        else if(installing.state==='activated')finish();
      }
      const timer=setTimeout(()=>finish(Error('Offline support is still preparing.')),75000);
      installing.addEventListener('statechange',changed);
      changed();
    });
  }
  return offlineCheck();
}
export async function waitForController(){
  const service=navigator.serviceWorker;
  if(!service||service.controller)return;
  await new Promise(resolve=>{
    const finish=()=>{clearTimeout(timer);service.removeEventListener('controllerchange',finish);resolve();};
    const timer=setTimeout(finish,3000);
    service.addEventListener('controllerchange',finish,{once:true});
  });
}
export async function fetchResource(path){
  await waitForController();
  const response=await fetch(path);
  if(!response.ok)throw Error('This resource is unavailable. Try again when the host is reachable.');
  return response;
}
export async function offlineCommand(command){
  await waitForController();
  const target=navigator.serviceWorker?.controller;
  if(!target)throw Error('Offline resources are unavailable in this browser session.');
  return new Promise((resolve,reject)=>{
    const channel=new MessageChannel();
    const timeout=setTimeout(()=>{channel.port1.close();reject(Error('Offline check timed out.'));},120000);
    channel.port1.onmessage=({data})=>{
      clearTimeout(timeout);channel.port1.close();
      if((command==='STATUS'||command==='VERIFY')&&navigator.serviceWorker.controller!==target){
        resolve(offlineCommand(command));return;
      }
      if(data.error)reject(Error(data.error));else resolve(data);
    };
    target.postMessage(command,[channel.port2]);
  });
}
export function reportDecodeError(path,error){
  const url=new URL(path,location.href);
  navigator.serviceWorker?.controller?.postMessage({type:'decode-error',path:url.href,error:error.message});
}
export const offlineCheck=(verify=false)=>offlineCommand(verify?'VERIFY':'STATUS');
window.hanziTrainerDiagnostics=()=>offlineCommand('DIAGNOSTICS');

export async function checkUpdate(){
  if(updateState.phase!=='idle')return;
  if(!registration){update('idle','Updates are unavailable in this browser session.');return;}
  if(registration.waiting){update('ready');return;}
  update('checking');
  let timer;
  try{
    checkingRequest??=registration.update().finally(()=>{checkingRequest=undefined;});
    await Promise.race([checkingRequest,new Promise((_,reject)=>{timer=setTimeout(reject,12000);})]);
    if(updateState.phase!=='checking')return;
    if(registration.waiting)update('ready');
    else if(registration.installing)update('preparing');
    else update('idle','You’re up to date.');
  }catch{
    if(updateState.phase==='checking')update('idle','Could not check for updates. Try again when online.');
  }finally{clearTimeout(timer);}
}
export function applyUpdate(){
  if(updateState.phase!=='ready')return;
  const worker=registration?.waiting;
  if(!worker){update('idle','The update is no longer ready. Check again.');return;}
  update('applying');
  const service=navigator.serviceWorker;
  const current=service.controller;
  function changed(){
    if(!service.controller||service.controller===current)return;
    cleanup();
    location.reload();
  }
  function failed(){
    cleanup();
    update(registration.waiting?'ready':'idle','Could not apply the update. Try again.');
  }
  function workerChanged(){if(worker.state==='redundant')failed();}
  function cleanup(){
    clearTimeout(timer);
    worker.removeEventListener('statechange',workerChanged);
    service.removeEventListener('controllerchange',changed);
  }
  const timer=setTimeout(failed,15000);
  service.addEventListener('controllerchange',changed);
  worker.addEventListener('statechange',workerChanged);
  try{worker.postMessage('ACTIVATE');}catch{failed();}
}

