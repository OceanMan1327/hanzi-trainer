let registration;
let installPrompt;
window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installPrompt=event;});
export async function installApp(){
  if(installPrompt){await installPrompt.prompt();installPrompt=undefined;return null;}
  return /iPad|iPhone|iPod/u.test(navigator.userAgent)?
    'In Safari, tap Share, then Add to Home Screen.':'Open the browser menu and choose Install app or Add to Home screen.';
}
export function requestStorage(){
  return navigator.storage?.persist?.().catch(()=>false)??Promise.resolve(false);
}
export async function startOffline(onProgress){
  if(!('serviceWorker' in navigator))return;
  navigator.serviceWorker.addEventListener('message',event=>onProgress(event.data));
  registration=await navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'});
  function watch(worker){
    worker?.addEventListener('statechange',()=>{
      if(worker.state==='redundant'&&registration.active)onProgress({type:'update-failed'});
      if(worker.state==='installed'&&navigator.serviceWorker.controller)onProgress({type:'update'});
    });
  }
  watch(registration.installing);
  registration.addEventListener('updatefound',()=>watch(registration.installing));
  if(registration.waiting)onProgress({type:'update'});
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
  const target=navigator.serviceWorker?.controller??registration?.active;
  if(!target)throw Error('Offline resources are unavailable in this browser session.');
  return new Promise((resolve,reject)=>{
    const channel=new MessageChannel();
    const timeout=setTimeout(()=>{channel.port1.close();reject(Error('Offline check timed out.'));},120000);
    channel.port1.onmessage=({data})=>{clearTimeout(timeout);channel.port1.close();data.error?reject(Error(data.error)):resolve(data);};
    target.postMessage(command,[channel.port2]);
  });
}
export function reportDecodeError(path,error){
  const url=new URL(path,location.href);
  navigator.serviceWorker?.controller?.postMessage({type:'decode-error',path:url.href,error:error.message});
}
export const offlineCheck=(verify=false)=>offlineCommand(verify?'VERIFY':'STATUS');
export async function checkUpdate(){
  if(!registration)throw Error('Service Worker registration unavailable.');
  await Promise.race([registration.update(),new Promise((_,reject)=>setTimeout(()=>reject(Error('Update host unavailable.')),8000))]);
  return Boolean(registration.waiting||registration.installing);
}
export function applyUpdate(){
  if(!registration?.waiting)return false;
  navigator.serviceWorker.addEventListener('controllerchange',()=>location.reload(),{once:true});
  registration.waiting.postMessage('ACTIVATE');
  return true;
}

