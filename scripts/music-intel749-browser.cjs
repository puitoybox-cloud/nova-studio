// Offline production panel and DSP regressions for the #749 Intel report.
const { chromium } = require('playwright');
const { readFile } = require('node:fs/promises');
const { resolve, sep } = require('node:path');
const assert = require('node:assert/strict');
const base = 'http://127.0.0.1:8816', root = resolve(__dirname, '..');

(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE});
 try {
  const page=await browser.newPage();
  await page.route('**/*',async route=>{
   const {origin,pathname}=new URL(route.request().url());
   const file=resolve(root,'.'+pathname);
   if(origin!==base||!file.startsWith(root+sep))return route.abort();
   if(pathname==='/music-studio.js'){
    // Expose private functions only inside the test page. Keep the production algorithm intact.
    const js=await readFile(file,'utf8');
    return route.fulfill({contentType:'text/javascript',body:js.replace('function vocalFollowPlan(',
      'window.debugVoice={vocalFollowPlan,vocalFollowWav};function vocalFollowPlan(')});
   }
   try{await route.fulfill({path:file})}catch{await route.abort()}
  });
  await page.goto(base+'/music-studio.html');
  await page.waitForFunction(()=>MusicStudio.state.loaded);
  const edits=await page.evaluate(async()=>{
  const a=MusicStudio,panel=MusicStudioAIAssistantPanel,repo=a.indexedDbRepository();
  a.setRepository(repo);
  const ai=MusicStudioAIWorkflow,core=MusicStudioEditor,id='edit-test';
  const plan=ai.suggestNewSong({bars:32,preserveBars:true,bpm:170,key:'C',numerator:4,denominator:4},'BPM170 Cメジャー Bメロ16小節＋サビ16小節','');
  const {projectInput,midiData}=ai.confirmNewSongPlan(plan);
  for(const t of midiData.tracks)t.notes=Array.from({length:32},(_,j)=>({id:t.id+j,pitch:t.id==='drums'?36:60,startTick:1920*j,durationTicks:480,velocity:88}));
  midiData.sectionChords=Array(32).fill('C');
  const source=a.makeProject({...projectInput,projectId:id,projectName:'Source',midiData});
  await repo.put(source);a.state.projects=[source];a.openWorkAction('assistant',id);
  for(let n=0;n<300&&!document.querySelector('.music-ai-panel');n++)await new Promise(r=>setTimeout(r,20));
  await new Promise(r=>setTimeout(r,500));
  panel.setTab(id,'assistant');
  const s=a.state.midiEditor;
  const info=[];
  const snap=()=>({bars:s.midiData.editor.measureCount,parts:s.midiData.tracks.map(t=>({id:t.id,notes:structuredClone(t.notes)}))});
  for(const text of ['サビだけを盛り上がる旋律に変更する','既存の32小節を維持して33〜40小節に間奏を追加する']){
   const before=snap();
   document.querySelector('#musicAIInstruction').value=text;
   await panel.previewEdit(id);
   panel.requestEditApproval(id);
   await panel.confirmApprovedChange(id);
   const after=snap();
   core.undo(s);const undo=snap();
   core.redo(s);info.push({before,after,undo,redo:snap()});
  }
  return info;
  });
  for(const [i,{before,after,undo,redo}] of edits.entries()){
   assert.deepEqual(undo,before);
   assert.deepEqual(redo,after);
   assert.equal(after.bars,i?40:32);
   for(const t of before.parts){
    const next=after.parts.find(x=>x.id===t.id).notes;
    const limit=i||t.id!=='melody'?32:16;
    assert.deepEqual(next.filter(n=>n.startTick<1920*limit),t.notes.filter(n=>n.startTick<1920*limit));
    if(!i&&t.id==='melody')assert.notDeepEqual(next,t.notes);
   }
  }
  const tone=await page.evaluate(async()=>{
  const rate=48000,frames=rate*3,samples=Int16Array.from({length:frames},(_,i)=>Math.round(12000*Math.sin(2*Math.PI*440*i/rate)));
  const song=(songPitch,tempo)=>({midiData:{tempo,songPitch,ppq:480}});
  const source=song(0,170),asset={sampleRate:rate,channels:1,vocalTake:{songReference:{pitch:0,clock:[[0,170]]}}},edit={first:0,end:frames,startTick:0,latencyMs:0};
  const blob=new Blob([new Uint8Array(44),samples]);
  const results=[];
  for(const [pitch,bpm] of [[2,170],[0,170],[0,150],[2,150]]){
   const plan=debugVoice.vocalFollowPlan(source,asset,edit,song(pitch,bpm));
   const b=await debugVoice.vocalFollowWav(blob,asset,plan,()=>{});
   const pcm=new Int16Array(await b.slice(44).arrayBuffer());
   let crossings=0;
   for(let i=4800;i<pcm.length-4800;i++)if(pcm[i-1]<=0&&pcm[i]>0)crossings++;
   results.push([pitch,bpm,pcm.length/rate,crossings*rate/(pcm.length-9600),b===blob]);
  }
  return results;
  });
  for(const [pitch,bpm,seconds,hz,original] of tone){
   assert.ok(Math.abs(seconds-3*170/bpm)<1/48000);
   assert.ok(Math.abs(hz-440*2**(pitch/12))<1);
   assert.equal(original,bpm===170&&pitch===0);
  }
  await page.goto(base+'/music-studio.html');
  await page.waitForFunction(()=>MusicStudio.state.loaded);
  await page.evaluate(async()=>{
    const a=MusicStudio,repo=a.indexedDbRepository();a.setRepository(repo);
    const notes=[0,1,2,3].map(i=>({id:'n'+i,pitch:60+i,velocity:100,startTick:i*480,durationTicks:456}));
    const p=a.makeProject({projectId:'live-test',projectName:'Live Test',midiData:{ppq:480,tempo:120,tracks:[{id:'melody',part:'melody',notes},{id:'bass',part:'bass',notes:notes.map(n=>({...n,id:'b'+n.id,pitch:n.pitch-12}))}]}});
    await repo.put(p);await a.refresh();
  });
  await page.goto(base+'/music-studio.html#music-studio/mixing-workspace/live-test');
  await page.waitForSelector('[data-console="mix"]',{timeout:1500,state:'attached'});
  await page.waitForTimeout(600);
  const mix=await page.evaluate(async()=>{
   const panel=document.querySelector('[data-console="mix"]');
   const result=await MusicStudio.consolePlay(panel);
   MusicStudio.vocalPlaybackStop();
   return result;
  });
  assert.deepEqual(mix.keys,['midi:melody','midi:bass']);
  const download=page.waitForEvent('download',{timeout:90000});
  const saved=await page.evaluate(async()=>{
   window.showSaveFilePicker=undefined;
   const r=await MusicStudio.quickWav('live-test','master');
   return {ok:r.ok,error:r.error};
  });
  assert.ok(saved.ok,saved.error);
  const file=await download;
  assert.match(file.suggestedFilename(),/Live-Test_Master\.wav$/);
  const bytes=await readFile(await file.path());
  assert.equal(bytes.toString('ascii',0,4),'RIFF');
  assert.equal(bytes.toString('ascii',8,12),'WAVE');
  assert.ok(bytes.subarray(44).some(v=>v));
  await page.goto(base+'/music-studio.html#music-studio/mixing-master/live-test');
  await page.waitForSelector('[data-saved-wave]',{state:'attached'});
  assert.equal(await page.locator('[data-saved-wave] option').count(),2);
  assert.equal(await page.locator('.music-saved-waves .music-form-actions button[onclick*="finalListen"]').count(),2);
  const ids=await page.selectOption('[data-saved-wave]',{index:1});
  await page.waitForFunction(id=>document.querySelector('[data-saved-wave]')?.value===id,ids[0]);
  console.log(JSON.stringify({bars:edits.map(x=>x.after.bars),tone}));
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
