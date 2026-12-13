import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import '../src/resource-transfer.js';

const url='https://example.test/hanzi-trainer/data/test.gz';
const payload=new TextEncoder().encode('abc');
const resource={path:'data/test.gz',stage:'Dictionary',bytes:3,sha:createHash('sha256').update(payload).digest('hex')};
function transfer(t,fetch,options={}){
  t.mock.method(globalThis,'fetch',fetch);
  const records=[],controller=new AbortController();
  const task=()=>transferTrainerResource(resource,url,{record:item=>records.push(item),progress:()=>{},
    signal:controller.signal,responseTimeout:100,idleTimeout:100,retryDelay:1,...options});
  return {task,records,controller};
}
test('retries timed-out response headers, then reports a complete verified response',async t=>{
  let count=0;
  const {task,records}=transfer(t,(_url,{signal})=>{
    if(++count===2)return new Response(payload);
    return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true}));
  },{responseTimeout:20});
  const result=await task();
  assert.equal(await result.file.text(),'abc');
  assert.equal(records[0].abortReason,'waiting for response headers');
  assert.equal(result.details.attempt,2);
});
test('retries an interrupted body and bounds retries on service unavailability',async t=>{
  let count=0;
  const {task,records}=transfer(t,()=>{
    if(++count===1)return new Response(new ReadableStream({start(stream){stream.error(Error('connection interrupted'));}}));
    return new Response('',{status:503});
  });
  await assert.rejects(task(),/HTTP 503/);
  assert.equal(records[0].stage,'network');
  assert.deepEqual(records.slice(1).map(x=>x.httpStatus),[503,503]);
  assert.equal(count,3);
});
test('no progress expires separately from response headers',async t=>{
  const {task,records}=transfer(t,(_url,{signal})=>new Response(new ReadableStream({
    start(stream){
      stream.enqueue(payload.slice(0,1));
      signal.addEventListener('abort',()=>stream.error(Error('aborted')),{once:true});
    },
  })),{idleTimeout:15});
  await assert.rejects(task(),/no download progress/);
  assert.equal(records.length,3);
  assert.equal(records[0].receivedBytes,1);
});
test('404, HTML error pages and bad checksums fail once with distinct diagnostics',async t=>{
  const probes=[
    [new Response('',{status:404}),'http',/HTTP 404/],
    [new Response('<html>',{headers:{'Content-Type':'text/html'}}),'format',/HTML/],
    [new Response('bad'),'integrity',/checksum/],
  ];
  for(const [response,stage,error] of probes){
    const scope=t.mock.method(globalThis,'fetch',()=>response);
    const records=[];
    await assert.rejects(transferTrainerResource(resource,url,{signal:new AbortController().signal,
      record:item=>records.push(item),progress:()=>{}}),error);
    assert.equal(scope.mock.callCount(),1);
    assert.equal(records[0].stage,stage);
    scope.mock.restore();
  }
});
test('manual cancellation aborts the active request without a retry',async t=>{
  const {task,records,controller}=transfer(t,(_url,{signal})=>new Promise((_,reject)=>{
    signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true});
  }));
  const pending=task();
  controller.abort();
  await assert.rejects(pending,/cancelled by user/);
  assert.equal(records.length,1);
  assert.equal(records[0].abortReason,'cancelled by user');
});

