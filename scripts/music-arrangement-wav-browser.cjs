const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {mkdtemp,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');

async function run(){
  const origin=new URL(process.env.NOVA_HARMONY_ORIGIN||'http://127.0.0.1:8776');
  assert.equal(origin.hostname,'127.0.0.1');
  const profile=await mkdtemp(join(tmpdir(),'nova-sections-'));
  const external=[],sections=process.argv.includes('--sections'),multiple=sections||process.argv.includes('--multiple');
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
    const arrangement=await page.evaluate(async ({multiple,sections})=>{
      const app=MusicStudio,core=MusicStudioEditor,panel=MusicStudioAIAssistantPanel,id='voicing-and-locks';
      const repo=app.indexedDbRepository();app.setRepository(repo);
      const note=(id,pitch,startTick)=>({id,pitch,startTick,durationTicks:120,velocity:80});
      const p=app.makeProject({projectId:id,projectName:'Voicing and locks',key:'C',bpm:96,midiData:{ppq:480,tempo:96,
        editor:{measureCount:4,editRange:{startMeasure:2,endMeasure:3}},
        tracks:[{id:'melody',part:'melody',notes:[note('lead',65,1920),note('lead2',72,3840)]},
          {id:'bass',part:'bass',notes:[note('bassout',36,0),note('bassold',38,3840),note('bassend',36,5760)]},
          {id:'piano',name:'Piano',trackType:'midi-melodic',channel:4,notes:[note('pianoout',59,0),note('locked',61,3700),note('old',57,3840),note('end',60,5760)]}]}});
      await repo.put(p);app.state.projects=[p];
      const original=await app.midiRenderForMix(id,multiple?['bass','piano']:'piano');
      if(!original.ok)throw Error(original.error);
      app.openWorkAction('assistant',id);
      const deadline=Date.now()+10000;
      while(app.state.midiEditor?.projectId!==id&&Date.now()<deadline)await new Promise(r=>setTimeout(r,20));
      const session=app.state.midiEditor,locks=MusicStudioMeasureLocks,targets=multiple?['piano','bass']:['piano'];
      for(const [trackId,startTick,endTick] of [['melody',1920,5760],['piano',3700,3820]]){
        if(!locks.addRangeLock(session,core,{trackId,startTick,endTick}).changed)throw Error('arrangement lock failed');
      }
      panel.setTab(id,'candidates');
      const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b),voicings=[];
      let after;
      if(sections){
        for(const [from,to,name] of [[1,2,'verse'],[3,4,'chorus']]){
          core.setEditRange(session,{startMeasure:from,endMeasure:to});
          app.repaintEditor();
          panel.setTab(id,'candidates');
          document.querySelector('#aiSectionName').value=name;
          for(const role of ['piano','bass','strings','drums'])document.querySelector('#aiSection'+role).checked=targets.includes(role);
          for(const role of targets)document.querySelector('#aiSectionTarget'+role).value=role;
          panel.saveSectionArrangement(id);panel.confirmApprovedChange(id);
        }
        after=structuredClone(session.midiData);
        panel.generateWholeSong(id);
        await panel.confirmApprovedChange(id);
        const record=panel._states.get(id),set=record.state.workspace.candidateSets.at(-1);
        if(set?.candidates.length!==3||new Set(set.candidates[0].value.ensemble.wholeSong.parts.map(part=>part.ensemble.section.name)).size!==2)
          throw Error(record.message);
      }else{
        document.querySelector('#aiSectionName').value='chorus';
        for(const role of ['piano','bass','strings','drums'])document.querySelector('#aiSection'+role).checked=targets.includes(role);
        for(const role of targets)document.querySelector('#aiSectionTarget'+role).value=role;
        panel.saveSectionArrangement(id);panel.confirmApprovedChange(id);
        document.querySelector('#aiRemakeMode').value='ensemble';
        document.querySelector('#aiModelChords').value='Cadd9/E G7/B';
        const before=structuredClone(session.midiData);
        await panel.generateLocalModel(id);
        const record=panel._states.get(id),set=record.state.workspace.candidateSets.at(-1);
        if(set?.candidates.length!==3||set.candidates.some(c=>c.value.ensemble?.chords!=='Cadd9/E G7/B'||!c.value.modelGeneration))throw Error(record.message);
        for(const variant of ['A','B']){
          panel.previewCandidate(id,variant);
          const notes=record.candidatePreview?.result.changes.adds||[];
          const first=notes.filter(n=>n.startTick>=1920&&n.startTick<2400);
          if(first.length<4||first[0].pitch%12!==4||![0,2,4,7].every(pc=>first.some(n=>n.pitch%12===pc)))throw Error('extended chord or slash bass lost');
          voicings.push(first.map(n=>[n.pitch,n.startTick]));
          await panel.auditionCandidate(id,variant);
          if(!record.message.includes('試聴中'))throw Error(record.message);
          app.editorStopCandidateAudition();
        }
        if(JSON.stringify(voicings[0].map(n=>n[0]))===JSON.stringify(voicings[1].map(n=>n[0])))throw Error('voicings must differ');
        panel.previewCandidate(id,'B');panel.applyCandidatePreview(id,'B');
        if(record.approval?.kind!=='candidate'||!same(before,session.midiData))throw Error('preapproval voicing boundary');
        panel.confirmApprovedChange(id);
        after=structuredClone(session.midiData);
        const originalPiano=before.tracks.find(t=>t.id==='piano');
        const piano=after.tracks.find(t=>t.id==='piano');
        if(same(originalPiano,piano)||!same(before.tracks.filter(t=>!targets.includes(t.id)),after.tracks.filter(t=>!targets.includes(t.id)))||
           !same(before.editor.measureLocks,after.editor.measureLocks))throw Error('melody and range locks both survive arrangement');
        for(const note of originalPiano.notes.filter(n=>n.id==='locked'||n.id==='pianoout')){
          if(!same(note,piano.notes.find(n=>n.id===note.id)))throw Error('protected piano note changed');
        }
        core.undo(session);if(!same(before,session.midiData))throw Error('voicing Undo');
        core.redo(session);if(!same(after,session.midiData))throw Error('voicing Redo');
        if(!(await app.saveMidiEditor({silent:true})).ok)throw Error('voicing save');
        await panel.generateLocalModel(id);
      }
      if(!(await app.saveMidiEditor({silent:true})).ok)throw Error('save candidates');
      const hash=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())));
      function selectWav(variant){
        if(sections){
          document.querySelector('#aiFrom'+variant).value='2';
          document.querySelector('#aiTo'+variant).value='3';
        }
        panel.previewCandidate(id,variant);
      }
      const previews=[];
      const NativeAudio=window.Audio;
      window.Audio=function(url){
        const audio=new NativeAudio(url);
        previews.push(audio);
        return audio;
      };
      const previewHashes=[];
      try{
        for(const variant of ['A','B']){
          selectWav(variant);
          await panel.listenArrangementWav(id,variant);
          const audio=previews.at(-1);
          if(!audio||audio.paused)throw Error('WAV audition did not play: '+panel._states.get(id).message);
          previewHashes.push(await hash(await (await fetch(audio.src)).blob()));
          panel.stopWavPreview(id);
          if(!audio.paused)throw Error('WAV audition did not stop');
        }
        if(same(previewHashes[0],previewHashes[1]))throw Error('candidates sound from identical PCM');
      }finally{window.Audio=NativeAudio;}
      const pick=async base=>{
        panel.chooseArrangementWavBase(id,base);
        selectWav('B');
        const count=(await repo.get(id)).longWavAssets.length;
        panel.approveArrangementWav(id,'B');
        if(panel._states.get(id).approval?.kind!=='arrangementWav'||(await repo.get(id)).longWavAssets.length!==count)
          throw Error(panel._states.get(id).message);
        panel.cancelApproval(id);
        await panel.confirmApprovedChange(id);
        if((await repo.get(id)).longWavAssets.length!==count)throw Error('cancel saved WAV');
        panel.approveArrangementWav(id,'B');
        const committed=await panel.confirmApprovedChange(id);
        if(!committed?.ok)throw Error(committed?.error||panel._states.get(id).message);
        const saved=committed.project.longWavAssets.find(asset=>asset.id===committed.assetId);
        if(!same([...saved.arrangementSource.trackIds].sort(),[...targets].sort()))throw Error('WAV track selection changed');
        return committed.assetId;
      };
      const added=await pick('');
      const replacement=await pick(original.assetId);
      for(const [direction,hidden,visible] of [[-1,[replacement],[added]],[-1,[replacement,added],[]],[1,[replacement],[added]],[1,[],[added,replacement]],[-1,[replacement],[added]]]){
        panel.approveWavHistory(id,direction);
        if(!(await panel.confirmApprovedChange(id))?.ok)throw Error(panel._states.get(id).message);
        const stored=await repo.get(id),active=app.activeLongWavAssets(stored).map(asset=>asset.id);
        if(hidden.some(key=>active.includes(key))||[original.assetId,...visible].some(key=>!active.includes(key))||
           !same(stored.midiData,after))throw Error('WAV history changed unrelated sources or MIDI');
      }
      const ids=[original.assetId,added,replacement],hashes=[];
      for(const assetId of ids)hashes.push(await hash(await app.pcmLoadLongWav(id,assetId)));
      const originalWav=await app.pcmLoadLongWav(id,ids[0]),newWav=await app.pcmLoadLongWav(id,ids[2]);
      const a=new Uint8Array(await originalWav.arrayBuffer()),b=new Uint8Array(await newWav.arrayBuffer());
      const at=tick=>44+Math.round(tick/480*60/96*48000)*4;
      for(const [first,last] of [[0,at(1920)],[at(3700),at(3820)],[at(5760),a.length]]){
        if(!a.subarray(first,last).every((value,i)=>b[first+i]===value))throw Error('protected WAV byte changed');
      }
      if(JSON.stringify(hashes[0])===JSON.stringify(hashes[2]))throw Error('replacement unchanged');
      if(sections)for(const [first,last] of [[at(1920),at(3700)],[at(3840),at(5760)]]){
        if(a.subarray(first,last).every((value,i)=>b[first+i]===value))throw Error('section PCM did not change');
      }
      return {id,after,voicings,ids,hashes};
    },{multiple,sections});
    await browser.close();
    page=await open();
    const saved=await page.evaluate(id=>MusicStudio.indexedDbRepository().get(id),arrangement.id);
    assert.deepEqual(saved.midiData,arrangement.after,'voicings and both lock types survive Chromium restart');
    const savedCandidate=saved.aiWorkspace.candidateSets.at(-1).candidates[1];
    if(sections)assert.equal(savedCandidate.value.ensemble.wholeSong.parts.length,4);
    else assert.equal(savedCandidate.value.ensemble.chords,'Cadd9/E G7/B');
    const restored=await page.evaluate(async ({id,ids,hashes})=>{
      const app=MusicStudio;
      const archive=await app.createLongWavArchive();
      async function check(projectId,assetIds){
        for(let i=0;i<ids.length;i++){
          const blob=await app.pcmLoadLongWav(projectId,assetIds[i]);
          const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())));
          if(JSON.stringify(hash)!==JSON.stringify(hashes[i]))return false;
        }
        return true;
      }
      const saved=await app.indexedDbRepository().get(id);
      if(app.arrangementWavHistory(saved).redo?.id!==ids[2]||!await check(id,ids))return false;
      const restore=await app.restoreLongWavArchive(archive,{settings:false});
      const restoredProject=restore.projects?.find(p=>p.longWavAssets?.some(a=>a.arrangementSource?.mode==='replace'));
            if(!restoredProject||!app.arrangementWavHistory(restoredProject).redo)return false;
      if(!await check(restoredProject.projectId,restoredProject.longWavAssets.map(asset=>asset.id)))return false;
      const redo=app.arrangementWavHistory(restoredProject).redo;
      const redone=await app.stepArrangementWav(restoredProject.projectId,1,redo.id);
      return redone.ok&&app.activeLongWavAssets(redone.project).some(asset=>asset.id===redo.id);
    },arrangement);
    assert.equal(restored,true);
    assert.deepEqual(external,[]);
    console.log(JSON.stringify({voicings:arrangement.voicings,external:0,restart:true,archive:true,wavAdd:true,wavReplace:true,compare:true,cancel:true,undoRedo:true,multiple,sections:sections?2:0}));
  }finally{
    await browser?.close();
    await rm(profile,{recursive:true,force:true});
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
