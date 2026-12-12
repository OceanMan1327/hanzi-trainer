let registration;
let installPrompt;
let reportProgress;
window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installPrompt=event;});
export async function installApp(){
  if(installPrompt){await installPrompt.prompt();installPrompt=undefined;return null;}
  return /iPad|iPhone|iPod/u.test(navigator.userAgent) ?
    'In Safari, tap Share, then Add to Home Screen.' : 'Open the browser menu and choose Install app or Add to Home screen.';
}
export function requestStorage(){
  return navigator.storage?.persist?.().catch(()=>false)??Promise.resolve(false);
}
export async function startOffline(onProgress) {
  if(!('serviceWorker' in navigator))throw Error('Use HTTPS or localhost in a browser with Service Worker support.');
  if(!reportProgress)navigator.serviceWorker.addEventListener('message',event=>reportProgress(event.data));
  reportProgress=onProgress;
  registration=await navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'});
  function watch(worker){
    worker?.addEventListener('statechange',()=>{
      if(worker.state==='redundant'){
        onProgress(registration.active?{type:'update-failed'}:
          {type:'not-ready',failed:['Offline preparation was interrupted. Retry to continue.']});
      }
      if(worker.state==='installed'&&navigator.serviceWorker.controller)onProgress({type:'update'});
    });
  }
  watch(registration.installing);
  registration.addEventListener('updatefound',()=>watch(registration.installing));
  if(registration.waiting)onProgress({type:'update'});
  if(registration.active)onProgress(await offlineCheck());
}
function ask(command){
  return new Promise((resolve,reject)=>{
    const target=registration?.active??navigator.serviceWorker.controller;
    if(!target){reject(Error('Offline preparation is still running.'));return;}
    const channel=new MessageChannel();
    const timeout=setTimeout(()=>{channel.port1.close();reject(Error('Offline check timed out.'));},120000);
    channel.port1.onmessage=({data})=>{clearTimeout(timeout);channel.port1.close();data.error?reject(Error(data.error)):resolve(data);};
    target.postMessage(command,[channel.port2]);
  });
}
export const offlineCheck=(verify=false)=>ask(verify?'VERIFY':'STATUS');
export async function repair(){
  if(registration?.active)return ask('REPAIR');
  return startOffline(reportProgress);
}
export async function checkUpdate(){
  if(!registration)throw Error('Service Worker registration unavailable.');
  await Promise.race([registration.update(),new Promise((_,reject)=>setTimeout(()=>reject(Error('Update host unavailable.')),8000))]);
  return Boolean(registration.waiting||registration.installing);
}
export function applyUpdate() {
  if(!registration?.waiting)return false;
  navigator.serviceWorker.addEventListener('controllerchange',()=>location.reload(),{once:true});
  registration.waiting.postMessage('ACTIVATE');
  return true;
}
