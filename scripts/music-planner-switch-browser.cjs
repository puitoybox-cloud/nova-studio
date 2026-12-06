'use strict';
const assert=require('node:assert/strict');
const {mkdtemp,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {chromium}=require('playwright');

async function main(){
  const origin=new URL(process.env.NOVA_PLANNER_ORIGIN).origin;
  assert.equal(new URL(origin).hostname,'127.0.0.1');
  const dir=await mkdtemp(join(tmpdir(),'nova-planner-'));
  let context;
  async function open(){
    context=await chromium.launchPersistentContext(dir,{executablePath:process.env.CHROME_EXECUTABLE});
    await context.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
    const page=context.pages()[0];
    await page.goto(origin+'/music-studio.html');
    await page.waitForFunction(()=>MusicStudio.state.loaded);
    return page;
  }
  const status=page=>page.evaluate(async()=> (await (await fetch('/__nova_generation/status')).json()).plannerProfile);
  const restore=process.env.NOVA_PLANNER_RESTORE==='1';
  const initial=restore?'qwen3':'qwen2.5';
  const plan=page=>page.evaluate(()=>MusicStudio.localGenerationRequest('plan',{brief:'変ロ長調、BPM 82。',lyrics:''}));
  const select=(page,request)=>page.evaluate(async request=>{
    try{return await MusicStudio.localGenerationRequest('planner-switch',request);}
    catch(error){return {error:error.message};}
  },request);
  const read=page=>page.evaluate(()=>MusicStudio.indexedDbRepository().get('existing-planner-song'));
  try{
    let page=await open();
    assert.equal(await status(page),initial);
    await page.evaluate(async()=>{
      const app=MusicStudio,repo=app.indexedDbRepository();
      const song=app.makeProject({projectId:'existing-planner-song',projectName:'海辺',bpm:92,key:'Dm',
        midiData:{ppq:480,tempo:92,totalTick:1920,tracks:[{id:'lead',name:'Lead',part:'melody',channel:1,
          notes:[{id:'a',pitch:62,startTick:0,durationTicks:240,velocity:76},
                 {id:'b',pitch:65,startTick:480,durationTicks:240,velocity:76}]}]}});
      const lyrics=app.lyricsAssignmentPreview(song,{trackId:'lead',fromNote:1,toNote:2,text:'海',reading:'う み'});
      await repo.put(app.adoptLyricsAssignment(song,lyrics));
    });
    const project=await read(page),before=await plan(page);
    assert.equal(before.plan.bpm,82);
    assert.equal(before.plan.key,'Bb');
    assert.equal((await select(page,{target:'unknown',expected:initial})).error,'unknown-planner-profile');
    await page.evaluate(()=>MusicStudio.goSettings());
    const panel=page.locator('[data-local-planner]');
    await panel.getByRole('button',{name:'構成を確認'}).click();
    const action=panel.getByRole('button',{name:restore?'Qwen2.5-1.5B-Instructへ戻す':'検証して切り替える'});
    if(!restore)await panel.getByLabel('切り替え候補').selectOption('qwen3');
    const response=page.waitForResponse(reply=>reply.url()===origin+'/__nova_generation/planner-switch'&&
      reply.request().method()==='POST',{timeout:120000});
    await action.click();
    const reply=await response;
    const candidate=await reply.json();
    await page.waitForFunction(()=>document.querySelector('[data-planner-status]')?.textContent.includes('使用中') &&
      document.querySelector('[data-local-planner]')?.dataset.busy!=='true');
    if(restore){
      assert.deepEqual(candidate,{active:'qwen2.5',previous:'qwen3'});
      assert.notEqual((await plan(page)).model,before.model);
    }else if(candidate.error){
      assert.match(candidate.error,/^planner-(settings|lyric)-fixture-failed$/);
      assert.equal(await status(page),'qwen2.5');
      assert.equal((await plan(page)).model,before.model);
    }else{
      assert.equal(candidate.active,'qwen3');
      assert.notEqual((await plan(page)).model,before.model);
    }
    const active=await status(page);
    assert.deepEqual(await read(page),project);
    await context.close();context=null;
    page=await open();
    assert.equal(await status(page),active);
    assert.deepEqual(await read(page),project);
    const latest=await plan(page);
    assert.equal(latest.plan.bpm,82);
    assert.equal(latest.plan.key,'Bb');
    console.log(JSON.stringify({restore,candidate,active,existingProjectUnchanged:true,browserReopened:true,
      beforeModel:before.model,afterModel:latest.model,unknownProfileRejected:true}));
  }finally{
    await context?.close();
    await rm(dir,{recursive:true,force:true});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
