// Start feature regressions as an existing installation with an empty personal vocabulary.
export async function seedLegacy(page,url,data={}){
  const origin=new URL(url).origin;
  const seed=origin+'/hanzi-test-seed';
  await page.route(seed,route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>Test fixture</title>'}));
  await page.goto(seed);
  await page.evaluate(data=>new Promise((resolve,reject)=>{
    const request=indexedDB.open('hanzi-trainer',1);
    request.onerror=()=>reject(request.error);
    request.onupgradeneeded=()=>request.result.createObjectStore('trainer');
    request.onsuccess=()=>{
      const db=request.result, tx=db.transaction('trainer','readwrite');
      tx.objectStore('trainer').put({
        version:1,settings:{theme:'dark',tones:'off',keyboard:'custom',strokeSpeed:1,group:'my_group',offlineTipShown:true},
        words:[],preferred:{},session:null,...data,
      },'data');
      tx.oncomplete=()=>{db.close();resolve();};
      tx.onabort=()=>reject(tx.error);
    };
  }),data);
  await page.unroute(seed);
}

