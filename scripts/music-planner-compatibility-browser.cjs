'use strict';
// Exercise the actual settings UI and IndexedDB with a simulated local generation service.
const {chromium}=require('playwright');
const {readFile}=require('node:fs/promises');
const assert=require('node:assert/strict');
const origin='http://127.0.0.1:8766';
async function main(){
 const browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE});
 try{
  const page=await browser.newPage();
  const calls=[];
  let plannerProfile='qwen2.5',previousPlannerProfile=null;
  await page.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url());
   if(url.origin!==origin)return route.abort();
   if(url.pathname==='/__nova_generation/status')return route.fulfill({json:{plannerProfile,previousPlannerProfile,plannerProfiles:['qwen2.5','qwen3'],token:'local'}});
   if(url.pathname==='/__nova_generation/planner-switch'){
    const data=request.postDataJSON();
    calls.push(data);
    [plannerProfile,previousPlannerProfile]=[data.restore?previousPlannerProfile:data.target,plannerProfile];
    return route.fulfill({json:{active:plannerProfile,previous:previousPlannerProfile}});
   }
   if(!/^\/[\w.-]+\.(js|css|html)$/.test(url.pathname))return route.abort();
   const body=await readFile('.'+url.pathname).catch(()=>null);
   if(!body)return route.abort();
   return route.fulfill({body,contentType:url.pathname.endsWith('js')?'text/javascript':url.pathname.endsWith('css')?'text/css':'text/html'});
  });
  await page.goto(origin+'/music-studio.html');
  await page.waitForFunction(()=>MusicStudio.state.loaded);
  const original=await page.evaluate(async()=>{
   const app=MusicStudio,repo=app.indexedDbRepository();
   const p=app.makeProject({projectId:'song',projectName:'海辺',bpm:92,key:'Dm'});
   await repo.put(p);
   window.store=repo;
   window.__NOVA_GENERATION_HOST__=true;
   app.goSettings();
   return p;
  });
  const panel=page.locator('[data-local-planner]');
  const click=async name=>{
   await panel.getByRole('button',{name}).click();
   await page.waitForFunction(()=>document.querySelector('[data-local-planner]').dataset.busy!=='true');
  };
  await click('構成を確認');
  await page.evaluate(async()=>store.put({...await store.get('song'),format:'unsupported'}));
  await click('検証して切り替える');
  assert.match(await panel.innerText(),/切り替えを中止/);
  assert.deepEqual(calls,[]);
  await page.evaluate(p=>store.put(p),original);
  await click('検証して切り替える');
  assert.equal(plannerProfile,'qwen3');
  await click(/へ戻す/);
  assert.equal(plannerProfile,'qwen2.5');
  assert.deepEqual(calls,[{target:'qwen3',expected:'qwen2.5'},{expected:'qwen3',restore:true}]);
  assert.deepEqual(await page.evaluate(()=>store.get('song')),original);
  console.log('PASS invalid project blocked, switch and rollback preserved existing song (simulated service)');
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1});
