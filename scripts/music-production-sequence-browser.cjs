'use strict';
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdtemp,readFile,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {extname,join,resolve,sep}=require('node:path');
const {chromium}=require('playwright');

const root=resolve(__dirname,'..');
const routes={
  '歌詞を割り付ける':'lyrics-notes','歌唱を録音・編集する':'vocal',
  'Mixを調整する':'mixing-workspace','Masteringで仕上げる':'mixing-master',
  '完成WAVを書き出す':'mixing-export'
};
const cases=[
  ['歌詞を割り付ける','Mixを調整する','Masteringで仕上げる'],
  ['Mixを調整する','歌詞を割り付ける','完成WAVを書き出す'],
  ['歌唱を録音・編集する','Mixを調整する','Masteringで仕上げる'],
  ['Masteringで仕上げる','完成WAVを書き出す','歌詞を割り付ける'],
  ['歌詞を割り付ける','歌唱を録音・編集する','完成WAVを書き出す'],
  ['Mixを調整する','Masteringで仕上げる','完成WAVを書き出す']
];
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css'};

async function main(){
  const server=createServer(async(req,res)=>{
    const path=resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
    if(!path.startsWith(root+sep)){res.writeHead(404).end();return;}
    try{const body=await readFile(path);res.writeHead(200,{'Content-Type':types[extname(path)]||'application/octet-stream'}).end(body);}
    catch{res.writeHead(404).end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const profile=await mkdtemp(join(tmpdir(),'nova-guide-'));
  let browser;
  async function launch(){
    browser=await chromium.launchPersistentContext(profile,{headless:true,executablePath:process.env.CHROME_EXECUTABLE});
    await browser.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
    const page=browser.pages()[0];
    page.setDefaultTimeout(9000);
    await page.goto(origin+'/music-studio.html');
    await page.waitForFunction(()=>MusicStudio?.state.loaded);
    return page;
  }
  const open=async(page,id)=>{
    assert.equal(await page.evaluate(id=>MusicStudio.openMidiEditor(id),id),true,'could not open '+id);
    await page.waitForFunction(id=>MusicStudio.state.midiEditor?.projectId===id,id);
    await page.locator('.music-ai-focus').evaluate(node=>{node.open=true;});
  };
  const preview=async(page,text)=>{
    await page.locator('#musicAIInstruction').fill(text);
    await page.getByRole('button',{name:'Preview（確認）',exact:true}).click();
  };
  try{
    const page=await launch();
    const snapshot=()=>page.evaluate(()=>MusicStudio.indexedDbRepository().list());
    for(const [index,stages] of cases.entries()){
      const id='sequence-'+index;
      await page.evaluate(async id=>{
        const app=MusicStudio,repo=app.indexedDbRepository();
        const note=(id,startTick)=>({id,pitch:64,velocity:78,startTick,durationTicks:480});
        const p=app.makeProject({projectId:id,projectName:id,midiData:{ppq:480,tempo:112,
          timeSignature:{numerator:4,denominator:4},totalTick:3840,editor:{measureCount:2},
          tracks:[{id:'melody',part:'melody',name:'Melody',notes:[note('a',0),note('b',1920)]},
            {id:'bass',part:'bass',name:'Bass',notes:[]}]}});
        await repo.put(p);
        await app.refresh();
      },id);
      async function assistant(){
        await open(page,id);
        await page.evaluate(()=>{
          const session=MusicStudio.state.midiEditor;
          MusicStudioEditor.selectTrackById(session,'melody');
          session.editRange={startMeasure:2,endMeasure:2};
        });
      }
      await assistant();
      const instruction='この範囲の制作工程：'+stages.join('→');
      const plan=page.getByRole('region',{name:'複数工程の計画'});
      const next=plan.getByRole('button',{name:'次の工程を開く'});
      const before=await snapshot();
      await preview(page,instruction);
      assert.match(await plan.locator('p').textContent(),new RegExp(id+' / melody / 2–2小節'));
      await plan.getByRole('button',{name:'工程計画を取消'}).click();
      await plan.waitFor({state:'detached'});
      await preview(page,instruction);
      await page.evaluate(()=>{MusicStudio.state.midiEditor.editRange={startMeasure:1,endMeasure:1};});
      await next.click();
      await plan.waitFor({state:'detached'});
      assert.deepEqual(await snapshot(),before);
      await assistant();
      await preview(page,instruction);
      for(const name of stages){
        await next.click();
        await page.waitForURL('**#music-studio/'+routes[name]+'/'+id);
        if(name==='歌詞を割り付ける'){
          const form=page.locator('#musicLyricsForm');
          assert.equal(await form.locator('[name=trackId]').inputValue(),'melody');
          assert.equal(await form.locator('[name=fromNote]').inputValue(),'2');
          assert.equal(await form.locator('[name=toNote]').inputValue(),'2');
        }
        assert.deepEqual(await snapshot(),before);
        await assistant();
      }
      assert.equal(await next.isDisabled(),true);
    }
    console.log(JSON.stringify({passed:cases.length,stages:cases.reduce((n,x)=>n+x.length,0),writes:0,changedScopeBlocked:true,cancelled:true}));
  }finally{
    await browser?.close();
    await new Promise(resolve=>server.close(resolve));
    await rm(profile,{recursive:true,force:true});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
