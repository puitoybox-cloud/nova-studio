'use strict';
const assert=require('node:assert/strict');
const {mkdtemp,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {chromium}=require('playwright');
const fixtures=require('../verification/music-material-semantic-fixtures.json');

async function main(){
  const origin=new URL(process.env.NOVA_SEMANTIC_ORIGIN).origin;
  assert.equal(new URL(origin).hostname,'127.0.0.1');
  const dir=await mkdtemp(join(tmpdir(),'nova-material-search-'));
  let context;
  async function open(profile){
    context=await chromium.launchPersistentContext(join(dir,profile),{
      headless:true,executablePath:process.env.CHROME_EXECUTABLE});
    await context.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
    const page=context.pages()[0];
    await page.goto(origin+'/music-studio.html');
    await page.waitForFunction(()=>MusicStudio.state.loaded);
    return page;
  }
  async function mount(page,id){
    await page.evaluate(id=>{
      const project=MusicStudio.state.projects.find(p=>p.projectId===id);
      document.getElementById('semantic-verification')?.remove();
      const section=document.createElement('section');
      section.id='semantic-verification';
      section.innerHTML=MusicStudio.productionToolsView(project);
      section.querySelector('details').open=true;
      document.body.prepend(section);
    },id);
  }
  async function search(page,query){
    const root=page.locator('#semantic-verification');
    await root.locator('[name=query]').fill(query);
    const response=page.waitForResponse(response=>response.url().endsWith('/material-search'));
    await root.getByRole('button',{name:'端末内AIで意味検索'}).click();
    assert.equal((await response).status(),200);
    await root.locator('#music-material-results form').first().waitFor();
    return root.locator('#music-material-results form > p:first-child').allTextContents();
  }
  try{
    let page=await open('source');
    await page.evaluate(async texts=>{
      const app=MusicStudio,repo=app.indexedDbRepository();
      app.setRepository(repo);
      const p=app.makeProject({projectId:'search-fixture',projectName:'検索評価',bpm:100,
        midiData:{ppq:480,tempo:100,totalTick:1920,tracks:[{id:'lead',part:'melody',notes:[
          {id:'m1',pitch:60,startTick:0,durationTicks:480,velocity:80},
          {id:'m2',pitch:64,startTick:960,durationTicks:480,velocity:80}
        ]}]}});
      await repo.put(p);
      await app.refresh();
      for(const [index,description] of texts.entries()){
        const result=await app.materialCapture(p.projectId,{name:'素材0'+(index+1),description,
          ...(index%2?{startTick:960,endTick:1920}:{})});
        if(!result.ok)throw Error(result.error);
      }
    },fixtures.materials);
    await mount(page,'search-fixture');
    const ranks=[];
    for(const [query,expected] of fixtures.cases){
      const results=await search(page,query);
      assert.equal(results.length,fixtures.materials.length);
      ranks.push(results.findIndex(row=>row.startsWith('素材0'+(expected+1)+' ·'))+1);
    }
    await page.evaluate(async()=>{
      const app=MusicStudio,repo=app.indexedDbRepository(),id='search-fixture';
      const source=app.pcmImport(await repo.get(id),{sampleRate:8000,channels:[Array.from({length:200},(_,i)=>.1*Math.sin(i))]},'original.wav');
      await repo.put(source);await app.refresh();
      for(const [name,range] of [['wav-whole',{}],['wav-part',{startFrame:40,endFrame:100}]]){
        const result=await app.materialCaptureAudio(id,{assetId:source.pcmMix.assets[0].id,name,
          description:'宇宙船の無線が途切れる場面。電子音による通信障害。',...range});
        if(!result.ok)throw Error(result.error);
      }
    });
    await mount(page,'search-fixture');
    const audio=(await search(page,'宇宙探査機が通信を失う場面')).filter(row=>row.startsWith('wav-'));
    assert.equal(audio.length,2);
    assert.equal(await page.getByRole('button',{name:'WAVをダウンロード'}).count(),2);
    const archive=await page.evaluate(async()=>Array.from(new Uint8Array(await (await MusicStudio.createLongWavArchive()).arrayBuffer())));
    await context.close();context=null;
    page=await open('source');
    await mount(page,'search-fixture');
    assert.match((await search(page,fixtures.cases[0][0]))[0],/^素材01 /);
    await page.evaluate(async()=>{
      const app=MusicStudio,repo=app.indexedDbRepository(),p=await repo.get('search-fixture');
      p.materialLibrary=p.materialLibrary.filter(item=>item.name!=='素材01');
      p.materialLibrary.find(item=>item.name==='素材02').description='変更後の説明。雨音を聴く夜。';
      await repo.put(p);await app.refresh();
      const added=await app.materialCapture(p.projectId,{name:'素材09',description:'追加した雨の場面'});
      if(!added.ok)throw Error(added.error);
    });
    await mount(page,'search-fixture');
    const updated=await search(page,fixtures.cases[0][0]);
    assert.equal(updated.some(row=>row.startsWith('素材01 ')),false);
    assert.ok(updated.some(row=>row.includes('変更後の説明')));
    assert.ok(updated.some(row=>row.includes('追加した雨の場面')));
    await context.close();context=null;
    page=await open('restored');
    const copy=await page.evaluate(async bytes=>{
      const restored=await MusicStudio.restoreLongWavArchive(new Blob([Uint8Array.from(bytes)]),{settings:false});
      if(!restored.ok)throw Error(restored.error);
      return restored.projects[0].projectId;
    },archive);
    await mount(page,copy);
    assert.match((await search(page,fixtures.cases[0][0]))[0],/^素材01 /);
    assert.equal((await search(page,'宇宙探査機が通信を失う場面')).filter(row=>row.startsWith('wav-')).length,2);
    const download=page.waitForEvent('download');
    await page.getByRole('button',{name:'WAVをダウンロード'}).first().click();
    const downloaded=await download;
    assert.match(downloaded.suggestedFilename(),/^wav-(?:whole|part)\.wav$/);
    assert.equal(await downloaded.failure(),null);
    const top1=ranks.filter(rank=>rank===1).length,top3=ranks.filter(rank=>rank>0&&rank<=3).length;
    assert.ok(top1>=fixtures.top1Minimum&&top3>=fixtures.top3Minimum,'Japanese material semantic retrieval threshold');
    console.log(JSON.stringify({wavWholeAndPart:true,restoredWavDownloaded:true,ranks,top1,top3,
      restarted:true,added:true,updated:true,deleted:true,archiveRestored:true}));
  }finally{
    await context?.close();
    await rm(dir,{recursive:true,force:true});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
