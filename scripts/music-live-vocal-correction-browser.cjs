const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {mkdtemp,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');

async function run(){
  const origin=new URL(process.env.NOVA_HARMONY_ORIGIN||'http://127.0.0.1:8790');
  assert.equal(origin.hostname,'127.0.0.1');
  const profile=await mkdtemp(join(tmpdir(),'nova-sections-'));
  const external=[];
  let browser;
  async function open(){
    browser=await chromium.launchPersistentContext(profile,{headless:true,args:['--autoplay-policy=no-user-gesture-required'],viewport:{width:1180,height:820},
      ...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{})});
    const page=browser.pages()[0];
    await page.route('**/*',route=>{
      const url=route.request().url();
      if(url.startsWith(origin.origin+'/')||/^(blob:|data:)/.test(url)){
        return route.continue();
      }
      external.push(url);
      return route.abort();
    });
    await page.goto(new URL('/music-studio.html',origin).href);
    await page.waitForFunction(()=>MusicStudio.state.loaded);
    return page;
  }
  try{
    let page=await open();
    const observed=await page.evaluate(async()=>{
      const a=MusicStudio,core=MusicStudioEditor,repo=a.indexedDbRepository(),id='regenerate-japanese-vocal';
      const ok=result=>{if(!result.ok)throw Error(result.error);return result};
      const hash=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');
      a.setRepository(repo);
      let p=a.makeProject({projectId:id,projectName:'Regenerate Japanese vocal',bpm:90,midiData:{ppq:480,tempo:90,timeSignature:{numerator:4,denominator:4},
        editor:{measureCount:4},tracks:[{id:'melody',part:'melody',notes:[{id:'a',pitch:60,startTick:0,durationTicks:480,velocity:80},
          {id:'b',pitch:62,startTick:1920,durationTicks:480,velocity:80},{id:'c',pitch:64,startTick:2400,durationTicks:480,velocity:80}]}]}});
      p=a.adoptLyricsAssignment(p,a.lyricsAssignmentPreview(p,{trackId:'melody',fromNote:1,toNote:3,text:'あい',reading:'ア イ ~'}));
      await repo.put(p);a.state.projects=[p];
      const original=ok(await a.generateLocalScoreVocal(id,p.syllableAssignments[0].id));
      const originalWav=await a.pcmLoadLongWav(id,original.assetId),originalHash=await hash(originalWav);
      await a.productionOpenAction('vocal',id);
      const originalRevision=(await repo.get(id)).revision;
      const choose=async()=>{
        ok(await a.vocalPlay(id,original.assetId));
        a.vocal.audio.currentTime=2.8;
        const chosen=ok(a.prepareLiveVocalCorrection(id,original.assetId));
        if(chosen.noteId!=='b')throw Error('audio position did not select the second note');
      };
      const edit={lyric:{value:'海'},reading:{value:'ウ'},pitch:{value:'65'},length:{value:'360'}};
      for(let step=0;step<2;step++){
        await choose();
        ok(a.previewLiveVocalCorrection({target:{elements:edit}}));
        if((await repo.get(id)).revision!==originalRevision)throw Error('preview altered stored score');
        if(step===0){
          a.cancelLiveVocalCorrection();
          if((await a.confirmLiveVocalCorrection()).ok||(await repo.get(id)).revision!==originalRevision)throw Error('cancel changed score');
        }
      }
      const regenerated=ok(await a.confirmLiveVocalCorrection());
      if(JSON.stringify(regenerated.project.midiData)!==JSON.stringify(p.midiData))throw Error('generation adopted the draft MIDI');
      const candidate=regenerated.project.longWavAssets.find(x=>x.id===regenerated.assetId);
      const score=candidate.vocalTake.scoreSource.scoreXML;
      if(!score.includes('<text>う</text>')||!score.includes('<step>F</step>'))
        throw Error('regenerated MusicXML must contain the edited Japanese text and melody');
      const preview=await a.vocalReplacementRender(id,original.assetId,regenerated.assetId),candidateHash=await hash(preview.blob);
      const [dry,wet]=await Promise.all([originalWav.arrayBuffer(),preview.blob.arrayBuffer()]).then(buffers=>buffers.map(b=>new Uint8Array(b)));
      const first=44+preview.first*preview.base.channels*2,end=44+preview.last*preview.base.channels*2;
      if(dry.length!==wet.length||!dry.slice(0,first).every((x,i)=>x===wet[i])||!dry.slice(end).every((x,i)=>x===wet[end+i])||
         dry.slice(first,end).every((x,i)=>x===wet[first+i]))throw Error('regeneration replaces only the targeted samples');
      const form=document.createElement('form');
      for(const [name,value] of [['candidate',regenerated.assetId],['fade','10'],['gain','0']]){
        const input=document.createElement('input');input.name=name;input.value=value;form.append(input);
      }
      for(const after of [false,true]){
        ok(await a.vocalReplacementListen({form},id,original.assetId,after));
        if(a.vocal.audio.paused)throw Error('replacement A/B did not play');
        a.vocalPlaybackStop();
      }
      const saved=ok(await a.vocalReplacementApply(id,original.assetId,regenerated.assetId));
      const edited=saved.project;
      const n=edited.midiData.tracks[0].notes.find(n=>n.id==='b');
      const assignment=edited.syllableAssignments[0].assignments.find(n=>n.noteId==='b');
      if(n.pitch!==65||n.durationTicks!==360||assignment.lyric!=='海'||assignment.token!=='う')throw Error('live note adjustment was not stored');
      if(JSON.stringify(edited.midiData.tracks[0].notes.filter(n=>n.id!=='b'))!==JSON.stringify(p.midiData.tracks[0].notes.filter(n=>n.id!=='b')))throw Error('unselected note changed');
      const undone=ok(await a.vocalReplacementUndo(id,-1));
      if(JSON.stringify(undone.project.midiData)!==JSON.stringify(p.midiData))throw Error('Undo did not restore score');
      const redone=ok(await a.vocalReplacementUndo(id,1));
      if(JSON.stringify(redone.project.midiData)!==JSON.stringify(saved.project.midiData))throw Error('Redo did not restore corrected score');
      return {id,originalId:original.assetId,candidateId:regenerated.assetId,newId:saved.assetId,originalHash,candidateHash,first,end};
    });
    await browser.close();
    page=await open();
    const checked=await page.evaluate(async expected=>{
      const a=MusicStudio,hash=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');
      if(await hash(await a.pcmLoadLongWav(expected.id,expected.originalId))!==expected.originalHash||
         await hash(await a.pcmLoadLongWav(expected.id,expected.newId))!==expected.candidateHash)return false;
      const repository=a.indexedDbRepository(),before=await repository.get(expected.id);
      const retry=await a.vocalReplacementApply(expected.id,expected.originalId,expected.candidateId);
      if(!retry.ok||!retry.alreadySaved||retry.assetId!==expected.newId||
         JSON.stringify(await repository.get(expected.id))!==JSON.stringify(before))throw Error('corrected take retry: '+retry.error);
      const restored=await a.restoreLongWavArchive(await a.createLongWavArchive(),{settings:false});
      const project=restored.projects?.find(p=>p.vocalReplacement?.entries.length);
      const asset=project?.longWavAssets.find(x=>x.replacementSource);
      return !!asset&&await hash(await a.pcmLoadLongWav(project.projectId,asset.id))===expected.candidateHash;
    },observed);
    assert.equal(checked,true,'edited Japanese vocal and untouched original survive Chromium restart and Archive restore');
    assert.deepEqual(external,[]);
    console.log(JSON.stringify({...observed,restart:true,archive:true,external:0}));
  }finally{
    await browser?.close();
    await rm(profile,{recursive:true,force:true});
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
