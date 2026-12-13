// Classic script so installed versions can update without changing the worker type.
globalThis.transferTrainerResource=async function(resource,url,{signal,background,record,progress,
  responseTimeout=60000,idleTimeout=45000,retryDelay=750}){
  let lastError;
  for(let attempt=1;attempt<=3;attempt++){
    const controller=new AbortController();
    const started=performance.now();
    const details={url,type:resource.stage,expectedBytes:resource.bytes,receivedBytes:0,attempt,
      httpStatus:null,abortReason:null,error:null,integrity:'not checked',stage:'response',cache:'not written'};
    let timer,retryable=false,expiry;
    const cancel=()=>{details.abortReason='cancelled by user';controller.abort();};
    function arm(milliseconds,reason){
      clearTimeout(timer);
      timer=setTimeout(()=>{expiry=reason;controller.abort();},milliseconds);
    }
    signal.addEventListener('abort',cancel,{once:true});
    if(signal.aborted)cancel();
    try{
      arm(responseTimeout,'waiting for response headers');
      const response=await fetch(url,{cache:'no-store',signal:controller.signal,priority:background?'low':'high'});
      details.httpStatus=response.status;
      details.contentType=response.headers.get('Content-Type');
      details.finalUrl=response.url||url;
      if(!response.ok){
        details.stage='http';
        retryable=[408,425,429,500,502,503,504].includes(response.status);
        throw Error('HTTP '+response.status);
      }
      if(new URL(details.finalUrl).origin!==new URL(url).origin||
        new URL(details.finalUrl).pathname!==new URL(url).pathname){
        details.stage='format';
        throw Error('Unexpected resource redirect');
      }
      if(details.contentType?.startsWith('text/html')&&!resource.path.endsWith('.html')){
        details.stage='format';
        throw Error('Expected resource bytes, received HTML');
      }
      details.stage='body';
      const reader=response.body.getReader(), chunks=[];
      try{
        arm(idleTimeout,'no download progress');
        while(true){
          const {value,done}=await reader.read();
          if(done)break;
          if(!value.byteLength)continue;
          details.receivedBytes+=value.byteLength;
          progress(value.byteLength);
          if(details.receivedBytes>resource.bytes){
            details.stage='integrity';details.integrity='wrong size';
            throw Error('Resource exceeds the manifest size');
          }
          chunks.push(value);
          arm(idleTimeout,'no download progress');
        }
      }finally{
        clearTimeout(timer);
        reader.cancel().catch(()=>{});
      }
      details.stage='integrity';
      const at=performance.now();
      if(details.receivedBytes!==resource.bytes){
        details.integrity='wrong size';
        throw Error('Resource size did not match the manifest');
      }
      const body=new Blob(chunks);
      const digest=await crypto.subtle.digest('SHA-256',await body.arrayBuffer());
      const sha=[...new Uint8Array(digest)].map(byte=>byte.toString(16).padStart(2,'0')).join('');
      details.hashMs=performance.now()-at;
      details.integrity=sha===resource.sha?'passed':'checksum mismatch';
      if(sha!==resource.sha)throw Error('Resource checksum did not match the manifest');
      details.durationMs=performance.now()-started;
      return {file:new Response(body,{headers:{'Content-Type':details.contentType??'application/octet-stream'}}),details};
    }catch(error){
      if(expiry)details.abortReason=expiry;
      if(!details.abortReason&&signal.aborted)details.abortReason='cancelled by user';
      if(details.stage==='response'||details.stage==='body'){
        retryable=!signal.aborted;
        details.stage=expiry?'timeout':'network';
      }
      details.error=error.message||String(error);
      details.durationMs=performance.now()-started;
      record(details);
      lastError=Object.assign(new Error(details.abortReason||details.error),{retryable,cancelled:signal.aborted});
      if(!retryable||signal.aborted||attempt===3)throw lastError;
    }finally{
      clearTimeout(timer);
      signal.removeEventListener('abort',cancel);
    }
    await new Promise(resolve=>{
      const finish=()=>{clearTimeout(timer);signal.removeEventListener('abort',finish);resolve();};
      timer=setTimeout(finish,retryDelay*2**(attempt-1));
      signal.addEventListener('abort',finish,{once:true});
      if(signal.aborted)finish();
    });
  }
  throw lastError;
};

