'use strict';
// Driven by the local HTTP integration test. The generation service and
// browser storage are real, the two inference endpoints are test doubles.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
async function main(){
  const [origin,profile,action,expected]=process.argv.slice(2);
  assert.equal(new URL(origin).hostname,'127.0.0.1');
  const context=await chromium.launchPersistentContext(profile,{executablePath:process.env.CHROME_EXECUTABLE});
  try{
    await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
    const page=context.pages()[0];
    await page.goto(origin+'/music-studio.html');
    await page.waitForFunction(()=>MusicStudio.state.loaded);
    const read=()=>page.evaluate(async()=>{
      const data=await MusicStudio.indexedDbRepository().get('old-song');
      if(!data)throw Error('missing saved project');
      return data;
    });
    if(action==='create'){
      await page.evaluate(async()=>{
        const app=MusicStudio;
        const song=app.makeProject({projectId:'old-song',projectName:'海辺',bpm:92,key:'Dm',
          midiData:{ppq:480,tempo:92,totalTick:1920,tracks:[{id:'lead',name:'Lead',part:'melody',channel:1,
            notes:[{id:'a',pitch:62,startTick:0,durationTicks:240,velocity:76},
                   {id:'b',pitch:65,startTick:480,durationTicks:240,velocity:76}]}]}});
        const draft=app.lyricsAssignmentPreview(song,{trackId:'lead',fromNote:1,toNote:2,text:'海',reading:'う み'});
        await app.indexedDbRepository().put(app.adoptLyricsAssignment(song,draft));
      });
    }
    const before=await read();
    await page.evaluate(()=>MusicStudio.goSettings());
    const panel=page.locator('[data-local-planner]');
    await panel.getByRole('button',{name:'構成を確認'}).click();
    await page.waitForFunction(()=>document.querySelector('[data-local-planner]').dataset.active);
    const initial=await panel.getAttribute('data-active');
    let result={};
    if(action!=='create'&&action!=='reopen'){
      const reply=page.waitForResponse(r=>r.url()===origin+'/__nova_generation/planner-switch');
      await panel.getByRole('button',{name:action==='restore'?/へ戻す/:'検証して切り替える'}).click();
      result=await (await reply).json();
      await page.waitForFunction(()=>!document.querySelector('[data-local-planner]').dataset.busy);
      if(action==='reject')assert.match(result.error,/^planner-(settings|lyric)-fixture-failed$/);
      else assert.equal(result.active,expected);
    }
    assert.equal(await panel.getAttribute('data-active'),expected);
    if(expected==='qwen2.5')assert.equal(await panel.getByRole('button',{name:/へ戻す/}).count(),0);
    if(expected==='qwen3')assert.equal(await panel.getByRole('button',{name:/へ戻す/}).count(),1);
    assert.deepEqual(await read(),before);
    const live=await page.evaluate(()=>MusicStudio.localGenerationRequest('plan',{brief:'ニ短調、BPM 92',lyrics:'海'}));
    assert.equal(live.model,expected);
    assert.equal(live.plan.key,'Dm');
    assert.equal(live.plan.bpm,92);
    assert.deepEqual(await read(),before);
    console.log(JSON.stringify({action,initial,result,active:live.model,
      songSha256:createHash('sha256').update(JSON.stringify(before)).digest('hex')}));
  }finally{await context.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1});
