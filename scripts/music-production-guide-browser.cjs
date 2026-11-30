'use strict';
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {createServer}=require('node:http');
const {mkdtemp,readFile,rm,writeFile}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {extname,join,resolve,sep}=require('node:path');
const {chromium}=require('playwright');

const root=resolve(__dirname,'..');
const source='scripts/music-production-guide-browser.cjs';
const accepted='Japanese follow-up guidance retains only the approved project, track and measure scope across complete browser restart';
const cases=[
  {id:'fern',title:'シダの庭',track:'alt',trackName:'木管',measure:2,edit:'「木管」の2小節目の音を半音上げる'},
  {id:'river',title:'遠い川',track:'lead',trackName:'歌メロ',measure:1,edit:'「歌メロ」の1小節目の音の強さを5上げる'}
];
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const digest=async path=>createHash('sha256').update(await readFile(join(root,path))).digest('hex');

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
  const snapshot=page=>page.evaluate(async()=>{
    const repo=MusicStudio.indexedDbRepository();
    return {
      projects:await repo.list(),
      midi:MusicStudio.state.midiEditor.midiData
    };
  });
  async function verifyGuide(page,fixture){
    const before=await snapshot(page);
    await preview(page,'同じ範囲で次の工程？');
    const target=page.locator('[data-ai-guide-target]');
    assert.equal(await target.textContent(),`${fixture.title} / ${fixture.trackName}（${fixture.track}） / ${fixture.measure}–${fixture.measure}小節`);
    assert.deepEqual(await snapshot(page),before);
    assert.equal(await page.locator('#musicAIInstruction').evaluate(input=>input.value===input.defaultValue),true);
  }
  try{
    let page=await launch();
    await page.evaluate(async fixtures=>{
      const app=MusicStudio,repo=app.indexedDbRepository();
      for(const fixture of fixtures){
        const tracks=[['lead','歌メロ','melody'],['alt','木管','bass']].map(([id,name,part])=>({
          id,name,part,notes:[{id:id+'1',pitch:60,velocity:72,startTick:0,durationTicks:240},{id:id+'2',pitch:64,velocity:76,startTick:1920,durationTicks:360}]
        }));
        const project=app.makeProject({projectId:fixture.id,projectName:fixture.title,songTitle:fixture.title,
          midiData:{ppq:480,tempo:112,timeSignature:{numerator:4,denominator:4},totalTick:3840,editor:{measureCount:2},tracks}});
        await repo.put(project);
      }
      app.state.projects=await repo.list();
    },cases);
    for(const fixture of cases){
      await open(page,fixture.id);
      const before=await snapshot(page);
      await preview(page,'同じ範囲で次の工程');
      assert.match(await page.locator('.music-ai-production-guide [role=status]').textContent(),/対象範囲を確認できません/);
      await preview(page,fixture.edit);
      await page.waitForFunction(()=>!document.querySelector('.music-ai-actions button:nth-child(2)')?.disabled,undefined,{timeout:3000}).catch(async error=>{throw Error(await page.locator('.music-ai-status').first().textContent(),{cause:error});});
      await page.getByRole('button',{name:'Apply（採用）',exact:true}).click();
      await page.getByRole('button',{name:'拒否',exact:true}).click();
      assert.deepEqual(await snapshot(page),before);
      await preview(page,'同じ範囲で次の工程');
      assert.equal(await page.locator('[data-ai-guide-target]').count(),0);

      await preview(page,fixture.edit);
      await page.waitForFunction(()=>!document.querySelector('.music-ai-actions button:nth-child(2)')?.disabled,undefined,{timeout:3000}).catch(async error=>{throw Error(await page.locator('.music-ai-status').first().textContent(),{cause:error});});
      await page.getByRole('button',{name:'Apply（採用）',exact:true}).click();
      await page.getByRole('button',{name:'取消',exact:true}).click();
      assert.deepEqual(await snapshot(page),before);
      await page.getByRole('button',{name:'Apply（採用）',exact:true}).click();
      await page.getByRole('button',{name:'承認して実行',exact:true}).click();
      const after=await snapshot(page);
      for(const track of before.midi.tracks){
        const actual=after.midi.tracks.find(row=>row.id===track.id);
        const expected=structuredClone(track.notes);
        if(track.id===fixture.track){
          const note=expected.find(row=>row.id===fixture.track+fixture.measure);
          if(fixture.id==='fern')note.pitch++;
          else note.velocity+=5;
        }
        assert.deepEqual(actual.notes,expected);
      }
      assert.equal((await page.evaluate(()=>MusicStudio.saveMidiEditor({silent:true}))).ok,true);
      await verifyGuide(page,fixture);
    }
    await browser.close();browser=null;
    page=await launch();
    for(const fixture of [...cases].reverse()){
      await open(page,fixture.id);
      await verifyGuide(page,fixture);
    }
    const original=await snapshot(page);
    await page.getByRole('button',{name:'日本語歌詞を割り付ける',exact:true}).click();
    await page.locator('#musicLyricsForm').waitFor();
    assert.match(new URL(page.url()).hash,/lyrics-notes\/fern$/);
    assert.equal(await page.locator('[name=trackId]').inputValue(),'alt');
    assert.equal(await page.locator('[name=fromNote]').inputValue(),'2');
    assert.equal(await page.locator('[name=toNote]').inputValue(),'2');
    assert.deepEqual(await page.evaluate(()=>MusicStudio.indexedDbRepository().list()),original.projects);
    const runtime=['music-studio.html','music-studio.js','music-studio-ai-assistant-panel.js','music-studio-ai-workflow.js'];
    const report={date:'2026-11-30 JST',passed:cases.length,failed:0,acceptedCases:[accepted],
      sourceHashes:{[source]:await digest(source)},
      runtimeHashes:Object.fromEntries(await Promise.all(runtime.map(async path=>[path,await digest(path)]))),
      observed:cases.map(item=>({projectId:item.id,trackId:item.track,measure:item.measure,refusedUnapproved:true,restoredAfterCompleteRestart:true})),
      guideOpenedPublicLyricsEntry:true,guideWroteProject:false};
    if(process.env.NOVA_GUIDE_EVIDENCE)await writeFile(process.env.NOVA_GUIDE_EVIDENCE,JSON.stringify(report,null,2)+'\n');
    console.log(JSON.stringify(report,null,2));
  } finally {
    await browser?.close();
    await rm(profile,{recursive:true,force:true});
    await new Promise(resolve=>server.close(resolve));
  }
}

main().catch(error=>{console.error(error);process.exitCode=1;});
