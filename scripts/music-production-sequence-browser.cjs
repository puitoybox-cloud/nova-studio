'use strict';
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdtemp,readFile,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {extname,join,resolve,sep}=require('node:path');
const {chromium}=require('playwright');

const root=resolve(__dirname,'..');
const routes={
  'MIDIを編集する':'midi-editor',
  '歌詞を割り付ける':'lyrics-notes','歌唱を録音・編集する':'vocal',
  'Mixを調整する':'mixing-workspace','Masteringで仕上げる':'mixing-master',
  '完成WAVを書き出す':'mixing-export'
};
const cases=[
  ['歌詞を割り付ける','Mixを調整する','Masteringで仕上げる'],
  ['Mixを調整する','歌詞を割り付ける','完成WAVを書き出す'],
  ['歌唱を録音・編集する','Mixを調整する','Masteringで仕上げる'],
  ['Masteringで仕上げる','完成WAVを書き出す','歌詞を割り付ける'],
  ['歌詞を割り付ける','歌唱を録音・編集する','Mixを調整する','完成WAVを書き出す'],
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
    assert.equal(await page.evaluate(id=>MusicStudio.openWorkAction('assistant',id),id),true,'could not open '+id);
    await page.waitForFunction(id=>MusicStudio.state.midiEditor?.projectId===id,id);
    await page.locator('.music-ai-focus').waitFor();
  };
  const preview=async(page,text)=>{
    await page.locator('#musicAIInstruction').fill(text);
    await page.getByRole('button',{name:'Preview（確認）',exact:true}).click();
  };
  try{
    let page=await launch();
    const snapshot=()=>page.evaluate(()=>MusicStudio.indexedDbRepository().list());
    for(const [index,destinations] of cases.entries()){
      const stages=['MIDIを編集する',...destinations];
      const id='sequence-'+index;
      await page.evaluate(async id=>{
        const app=MusicStudio,repo=app.indexedDbRepository();
        const note=(id,startTick)=>({id,pitch:64,velocity:78,startTick,durationTicks:480});
        let p=app.makeProject({projectId:id,projectName:id,midiData:{ppq:480,tempo:112,
          timeSignature:{numerator:4,denominator:4},totalTick:3840,editor:{measureCount:2},
          tracks:[{id:'melody',part:'melody',name:'Melody',notes:[note('a',0),note('b',1920)]},
            {id:'bass',part:'bass',name:'Bass',notes:[]}]}});
        p=app.pcmImport(p,{sampleRate:48000,channels:[Array.from({length:24000},(_,i)=>.12*Math.sin(i*.1))]},'Source.wav');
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
      let before=await snapshot();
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
        if(name==='MIDIを編集する'){
          await page.getByRole('button',{name:'AI（AI作曲）',exact:true}).click();
          const original=await snapshot();
          const edit='「Melody」の2小節目の音を半音上げる\n同じ範囲の音の強さを5上げる';
          const apply=page.getByRole('button',{name:'Apply（採用）',exact:true});
          const confirm=page.getByRole('button',{name:'承認して実行',exact:true});
          await preview(page,edit);
          await apply.click();
          await page.getByRole('button',{name:'拒否',exact:true}).click();
          assert.deepEqual(await snapshot(),original);
          await preview(page,edit);
          await apply.click();
          await page.getByRole('button',{name:'取消',exact:true}).click();
          assert.deepEqual(await snapshot(),original);
          await apply.click();
          await page.locator('#musicAIInstruction').fill(edit.replace('5','7'));
          await confirm.click();
          assert.deepEqual(await snapshot(),original);
          const notes=()=>page.evaluate(()=>MusicStudio.state.midiEditor.midiData.tracks[0].notes.map(n=>[n.pitch,n.velocity]));
          assert.deepEqual(await notes(),[[64,78],[64,78]]);
          await preview(page,edit);
          await apply.click();
          await confirm.click();
          assert.deepEqual(await notes(),[[64,78],[65,83]]);
          assert.equal((await page.evaluate(()=>MusicStudio.saveMidiEditor({silent:true}))).ok,true);
          before=await snapshot();
        }
        if(name==='Mixを調整する'||name==='Masteringで仕上げる'){
          if(name==='Mixを調整する'){
            await page.locator("#musicPcmForm select").selectOption(before.find(p=>p.projectId===id).pcmMix.assets[0].id);
            await page.locator('#musicPcmForm [name=gainDb]').fill('-3');
            await page.locator("#musicPcmForm [name=gainDb]").blur();
            await page.getByRole('button',{name:'Preview（実音声処理を確認）',exact:true}).click();
            assert.deepEqual(await snapshot(),before);
            await page.getByRole('button',{name:'Apply / Save（確定・保存）',exact:true}).click();
          }else{
            await page.locator('.music-master-compare button').click();
            await page.locator('.music-master-choices button').nth(1).click();
            assert.deepEqual(await snapshot(),before);
            await page.getByRole('button',{name:'Apply / Save（候補を採用・保存）',exact:true}).click();
          }
          const revision=before.find(p=>p.projectId===id).revision;
          await page.waitForFunction(({id,revision})=>MusicStudio.state.projects.find(p=>p.projectId===id).revision>revision,{id,revision});
          const after=await snapshot();
          const changed=after.find(p=>p.projectId===id),prior=before.find(p=>p.projectId===id);
          assert.deepEqual(after.filter(p=>p.projectId!==id),before.filter(p=>p.projectId!==id));
          assert.deepEqual(changed.midiData,prior.midiData);
          assert.deepEqual(changed.pcmMix.assets[0].original,prior.pcmMix.assets[0].original);
          before=after;
        }
        if(name==='歌詞を割り付ける'){
          const form=page.locator('#musicLyricsForm');
          assert.equal(await form.locator('[name=trackId]').inputValue(),'melody');
          assert.equal(await form.locator('[name=fromNote]').inputValue(),'2');
          assert.equal(await form.locator('[name=toNote]').inputValue(),'2');
          assert.deepEqual(await snapshot(),before);
          await form.locator('[name=text]').fill('ひ');
          await form.locator('[name=reading]').fill('ひ');
          await page.getByRole('button',{name:'Preview（割付を確認）'}).click();
          assert.deepEqual(await snapshot(),before);
          await page.getByRole('button',{name:'Apply / Save（採用・保存）'}).click();
          await page.getByRole('status').filter({hasText:'歌詞の音符割付を保存しました'}).waitFor();
          const after=await snapshot();
          const changed=after.find(p=>p.projectId===id),prior=before.find(p=>p.projectId===id);
          assert.deepEqual(after.filter(p=>p.projectId!==id),before.filter(p=>p.projectId!==id));
          assert.deepEqual(changed.midiData,prior.midiData);
          assert.deepEqual(changed.syllableAssignments[0].assignments.map(a=>a.noteId),['b']);
          before=after;
        }
        assert.deepEqual(await snapshot(),before);
        await assistant();
      }
      assert.equal(await next.isDisabled(),true);
    }
    const saved=await snapshot();
    await browser.close();browser=null;
    page=await launch();
    assert.deepEqual(await snapshot(),saved);
    const restored=await page.evaluate(async()=>{
      const app=MusicStudio;
      const result=await app.restoreLongWavArchive(await app.createLongWavArchive(),{settings:false});
      if(!result.ok)throw Error(result.error);
      return result.projects;
    });
    for(const original of saved){
      const copy=restored.find(p=>p.productionHistory.at(-1)?.sourceProjectId===original.projectId);
      assert.deepEqual(copy.midiData,original.midiData);
      assert.deepEqual(copy.syllableAssignments,original.syllableAssignments);
      assert.deepEqual(copy.pcmMix,original.pcmMix);
      assert.deepEqual(copy.masteringNotes,original.masteringNotes);
    }
    console.log(JSON.stringify({passed:cases.length,stages:cases.reduce((n,x)=>n+x.length+1,0),
      unapprovedWrites:0,changedScopeBlocked:true,cancelled:true,rejected:true,archived:restored.length}));
  }finally{
    await browser?.close();
    await new Promise(resolve=>server.close(resolve));
    await rm(profile,{recursive:true,force:true});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
